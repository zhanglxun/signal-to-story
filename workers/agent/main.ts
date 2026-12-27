/**
 * Agent worker entry: `npm run worker:agent` (repo root).
 * Independent process; reads its own environment only (see README). Two entries share one process:
 *  - queue (entry/queue.ts): outbound only, claims agent_jobs (never chat_turn); needs SENSE_LLM_*
 *  - HTTP/SSE (entry/http.ts): chat turns; enabled only when SENSE_HTTP_PORT is set
 * The node reports its runtime catalog on startup and every 5 minutes.
 */
import path from "node:path"

import { createClient } from "@supabase/supabase-js"

import { createSupabaseCoverUploader, createSupabaseUserDataFactory, createSupabaseUserVerifier, NodeChatBackend } from "./backends/chat-db"
import { NodeBackend, NodeVideoStoryboardStore, supabaseRpc } from "./backends/node-backend"
import { readHttpConfig, readWorkerConfig, resolveQueueLlmClient } from "./config"
import { createAcpRuntime } from "./drivers/acp-config"
import { DashScopeImageGenerator, readImageConfig } from "./drivers/dashscope-image"
import { createCliJsonlRuntime } from "./drivers/cli-jsonl-driver"
import { NodeQiniuUploader } from "./drivers/node-qiniu-uploader"
import { createPiRpcRuntime } from "./drivers/pi-rpc-driver"
import { LocalPortraitCliExecutor } from "./drivers/portrait-cli-runner"
import { startCapabilityReporting } from "./entry/capabilities"
import { createChatHttpServer, listen } from "./entry/http"
import { consoleLogger, runWorkerLoop } from "./entry/queue"
import { acpCatalogEntries, cliJsonlCatalogEntries, NodeRuntimeResolver, piRpcCatalogEntries } from "./entry/runtimes"
import { createPortraitGenerateHandler, createPortraitPlanHandler, NodePortraitStore } from "./handlers/portrait-cli"
import { loadNodeRuntimeConfig } from "./runtime-config"
import { NodeCapabilityReporter, RuntimeRegistry } from "./runtime-registry"
import { sourceFetcherFromEnv } from "./fetch-source"
import { createVideoStoryboardHandler } from "./video-storyboard"

async function main() {
  const config = readWorkerConfig()
  const http = readHttpConfig()
  const runtimeConfig = loadNodeRuntimeConfig()
  const registry = new RuntimeRegistry(runtimeConfig.profiles)
  const generatorResolved = resolveQueueLlmClient("SENSE_LLM", {
    registry,
    defaultProfile: runtimeConfig.defaults.generator,
  })
  const generator = generatorResolved.client
  if (!generator && !http) {
    throw new Error("缺少 SENSE_LLM_* 生成模型配置（或配置 runtimes.local.json defaults.generator / 设置 SENSE_HTTP_PORT 只运行 Chat 入口）")
  }
  consoleLogger.info("runtime config loaded", {
    config_file: runtimeConfig.sources.configFile ? path.basename(runtimeConfig.sources.configFile) : null,
    profiles: runtimeConfig.profiles.map((p) => p.profile),
    disabled_count: runtimeConfig.disabledCount,
    generator_source: generatorResolved.source,
  })

  // Publishable key + node token only: the database resolves the node and scopes it to its organization.
  const client = createClient(config.supabaseUrl, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const rpc = supabaseRpc(client)
  const controller = new AbortController()
  const stop = (signal: string) => {
    consoleLogger.info("shutdown requested", { signal })
    controller.abort()
  }
  process.once("SIGINT", () => stop("SIGINT"))
  process.once("SIGTERM", () => stop("SIGTERM"))

  const nodeChat = new NodeChatBackend(rpc, config.nodeToken)
  const acp = http && runtimeConfig.acpClis.length ? createAcpRuntime({ nodeId: http.nodeId, clis: runtimeConfig.acpClis }) : null
  const piRpc = http && runtimeConfig.piRpcClis.length ? createPiRpcRuntime({ nodeId: http.nodeId, clis: runtimeConfig.piRpcClis }) : null
  const cliJsonl = http && runtimeConfig.cliJsonlClis.length ? createCliJsonlRuntime({ nodeId: http.nodeId, clis: runtimeConfig.cliJsonlClis }) : null
  const localCatalogEntries = http
    ? [
        ...acpCatalogEntries(runtimeConfig.acpClis, { checkExecutable: true }),
        ...piRpcCatalogEntries(runtimeConfig.piRpcClis, { checkExecutable: true }),
        ...cliJsonlCatalogEntries(runtimeConfig.cliJsonlClis, { checkExecutable: true }),
      ]
    : []
  const localStatuses = new Map(localCatalogEntries.map((entry) => [entry.id, entry.status]))

  await startCapabilityReporting({
    registry,
    reporter: new NodeCapabilityReporter((caps) => nodeChat.reportCapabilities(caps)),
    catalog: { supportsHttpSse: Boolean(http), httpEndpointHint: http?.publicUrl ?? "", extraRuntimes: localCatalogEntries },
    signal: controller.signal,
    logger: consoleLogger,
  })

  const tasks: Promise<unknown>[] = []
  if (http) {
    const imageConfig = readImageConfig()
    const nodeJobs = new NodeBackend(rpc, config.nodeToken)
    const entry = createChatHttpServer({
      covers: imageConfig
        ? {
            images: new DashScopeImageGenerator(imageConfig),
            upload: createSupabaseCoverUploader(config.supabaseUrl, config.publishableKey),
            complete: (jobId, leaseEpoch, status, result, error) => nodeJobs.complete(jobId, leaseEpoch, status, result, error, error ? "cover_failed" : null),
          }
        : undefined,
      nodeId: http.nodeId,
      node: nodeChat,
      verifyUser: createSupabaseUserVerifier(config.supabaseUrl, config.publishableKey),
      userData: createSupabaseUserDataFactory(config.supabaseUrl, config.publishableKey),
      runtimes: new NodeRuntimeResolver({ registry, acp, piRpc, cliJsonl, localStatuses }),
      readerRuntimeIds: http.readerRuntimeId
        ? [http.readerRuntimeId]
        : registry.buildCatalog().runtimes.filter((r) => r.kind === "api").map((r) => r.id),
      allowedOrigins: http.allowedOrigins,
      leaseSeconds: config.leaseSeconds,
      maxConcurrentTurnsPerUser: http.maxConcurrentTurnsPerUser,
      turnsPerMinute: http.turnsPerMinute,
      turnLimits: { budgetCents: http.budgetCents, maxRounds: http.maxRounds },
      shutdownSignal: controller.signal,
      logger: consoleLogger,
    })
    const port = await listen(entry.server, http.port, http.host)
    consoleLogger.info("http entry listening", { host: http.host, port, node_id: http.nodeId, public_url: http.publicUrl, image_model: imageConfig?.model ?? null })
    tasks.push(
      new Promise<void>((resolve) => {
        controller.signal.addEventListener("abort", () => {
          entry.server.close()
          // Running turns see the abort, persist as cancelled, then the server finishes closing.
          void entry.idle().then(async () => {
            await Promise.all([acp?.registry.shutdownAll(), piRpc?.registry.shutdownAll(), cliJsonl?.registry.shutdownAll()])
            resolve()
          })
        }, { once: true })
      }),
    )
  }
  const portraitDeps = {
    store: new NodePortraitStore(rpc, config.nodeToken),
    cli: new LocalPortraitCliExecutor(),
    uploader: new NodeQiniuUploader({
      supabaseUrl: config.supabaseUrl,
      publishableKey: config.publishableKey,
      nodeToken: config.nodeToken,
    }),
  }
  const portraitHandlers = {
    portrait_plan: createPortraitPlanHandler(portraitDeps),
    portrait_generate: createPortraitGenerateHandler(portraitDeps),
  }

  if (generator) {
    const evalResolved = resolveQueueLlmClient("SENSE_EVAL_LLM", {
      registry,
      defaultProfile: runtimeConfig.defaults.evaluator,
      allowUnavailableDefault: true,
    })
    if (evalResolved.warning) consoleLogger.warn(evalResolved.warning)
    const evaluator = evalResolved.client ?? generator
    if (!evalResolved.client || evalResolved.source === generatorResolved.source) {
      consoleLogger.warn("evaluator uses the generator model; configure SENSE_EVAL_LLM_* or defaults.evaluator for an independent evaluator")
    }
    tasks.push(
      runWorkerLoop({
        backend: new NodeBackend(rpc, config.nodeToken),
        workerId: config.workerId,
        jobTypes: config.jobTypes,
        leaseSeconds: config.leaseSeconds,
        pollIntervalMs: config.pollIntervalMs,
        generator,
        evaluator,
        signal: controller.signal,
        fetchSource: sourceFetcherFromEnv(),
        jobHandlers: {
          video_storyboard: createVideoStoryboardHandler(new NodeVideoStoryboardStore(rpc, config.nodeToken)),
          ...portraitHandlers,
        },
      }),
    )
  } else {
    const portraitOnlyTypes = config.jobTypes.filter((t) => t === "portrait_plan" || t === "portrait_generate")
    if (portraitOnlyTypes.length > 0) {
      const dummyLlm = {
        driver: "local-cli-only",
        model: "none",
        async complete(): Promise<never> {
          throw new Error("未配置云端 SENSE_LLM_*，当前节点仅处理本地 CLI 写真任务")
        },
      }
      tasks.push(
        runWorkerLoop({
          backend: new NodeBackend(rpc, config.nodeToken),
          workerId: config.workerId,
          jobTypes: portraitOnlyTypes,
          leaseSeconds: config.leaseSeconds,
          pollIntervalMs: config.pollIntervalMs,
          generator: dummyLlm,
          evaluator: dummyLlm,
          signal: controller.signal,
          jobHandlers: portraitHandlers,
        }),
      )
      consoleLogger.info("portrait-only queue enabled without SENSE_LLM_*", { job_types: portraitOnlyTypes })
    } else {
      consoleLogger.warn("SENSE_LLM_* not set: queue entry disabled, serving chat over HTTP only")
    }
  }
  await Promise.all(tasks)
}

main().catch((error) => {
  consoleLogger.error("worker crashed", { error: error instanceof Error ? error.message : String(error) })
  process.exitCode = 1
})

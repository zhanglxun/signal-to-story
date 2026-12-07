/**
 * Node diagnostics CLI (`npm run node:doctor` / `npm run node:doctor -- --probe` / `--json`).
 * Zero-cost offline checks by default; `--probe` pings `/v1/health` and `GET <baseUrl>/models`.
 * Secrets (API keys, node tokens, service_role, URL userinfo) are strictly redacted from output.
 */
import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable, Writable } from "node:stream"
import { fileURLToPath } from "node:url"

import { client, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk"

import { type HttpEntryConfig, readHttpConfig, resolveQueueLlmClient } from "./config"
import { readAcpCliSpecs } from "./drivers/acp-config"
import { type AcpCliSpec, buildAcpEnv } from "./drivers/acp-registry"
import { type CliJsonlSpec, readCliJsonlSpecs } from "./drivers/cli-jsonl-driver"
import { isExecutableOnPath } from "./drivers/executable"
import { piCompatFor } from "./drivers/pi-cloud"
import { type PiRpcCliSpec, readPiRpcSpecs } from "./drivers/pi-rpc-driver"

export { isExecutableOnPath }
import { acpCatalogEntries, cliJsonlCatalogEntries, piRpcCatalogEntries } from "./entry/runtimes"
import { type LoadedNodeRuntimeConfig, loadNodeRuntimeConfig } from "./runtime-config"
import { assertCatalogSafe, RuntimeRegistry, sanitizeEndpointHint } from "./runtime-registry"

export type DoctorCheckStatus = "ok" | "warn" | "fail"

export interface DoctorCheck {
  name: string
  status: DoctorCheckStatus
  detail: string
}

export interface DoctorRuntimeSummary {
  profile: string
  id: string
  provider: string
  model: string
  endpointHost: string
  reasoning: boolean
  thinkingFormat: string
  priced: boolean
  status: string
  source: "env" | "file"
}

export interface DoctorReport {
  ok: boolean
  configFile: string | null
  disabledCount: number
  checks: DoctorCheck[]
  runtimes: DoctorRuntimeSummary[]
}

export type LocalCliProbeTarget =
  | { kind: "acp"; spec: AcpCliSpec }
  | { kind: "pi-rpc"; spec: PiRpcCliSpec }
  | { kind: "cli-jsonl"; spec: CliJsonlSpec }

export interface LocalCliProbeResult {
  status: DoctorCheckStatus
  detail: string
}

export interface RunNodeDoctorOptions {
  env?: NodeJS.ProcessEnv
  probe?: boolean
  configPath?: string
  defaultConfigPath?: string
  readFile?: (filePath: string) => string
  exists?: (filePath: string) => boolean
  fetchImpl?: typeof fetch
  commandExists?: (command: string, pathEnv?: string) => boolean
  probeLocalCli?: (target: LocalCliProbeTarget, env: NodeJS.ProcessEnv) => Promise<LocalCliProbeResult>
}

const SECRET_LIKE = /\b(sk-[A-Za-z0-9_-]{6,}|stn_[a-f0-9]{12,}|xai-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._-]{6,})/gi

function redactSecrets(text: string, knownSecrets: readonly string[]): string {
  let out = text.replace(SECRET_LIKE, "[REDACTED]")
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6 && out.includes(secret)) {
      out = out.split(secret).join("[REDACTED]")
    }
  }
  return out
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname
  } catch {
    return "(invalid-url)"
  }
}

export async function runNodeDoctor(options: RunNodeDoctorOptions = {}): Promise<DoctorReport> {
  const env = options.env ?? process.env
  const checks: DoctorCheck[] = []
  const knownSecrets: string[] = [
    env.SENSE_NODE_TOKEN ?? "",
    env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    env.SENSE_LLM_API_KEY ?? "",
    env.SENSE_EVAL_LLM_API_KEY ?? "",
  ].filter(Boolean)

  // 1. Core Env
  const supabaseUrl = env.SUPABASE_URL?.trim()
  if (!supabaseUrl) {
    checks.push({ name: "core.supabase_url", status: "fail", detail: "缺少 SUPABASE_URL" })
  } else {
    try {
      const parsed = new URL(supabaseUrl)
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        checks.push({ name: "core.supabase_url", status: "fail", detail: "SUPABASE_URL 仅支持 http(s)" })
      } else {
        checks.push({ name: "core.supabase_url", status: "ok", detail: `host=${parsed.hostname}` })
      }
    } catch {
      checks.push({ name: "core.supabase_url", status: "fail", detail: "SUPABASE_URL 不是合法 URL" })
    }
  }

  if (env.SUPABASE_PUBLISHABLE_KEY?.trim()) {
    checks.push({ name: "core.publishable_key", status: "ok", detail: "已配置 SUPABASE_PUBLISHABLE_KEY" })
  } else {
    checks.push({ name: "core.publishable_key", status: "fail", detail: "缺少 SUPABASE_PUBLISHABLE_KEY" })
  }

  const nodeToken = env.SENSE_NODE_TOKEN?.trim()
  if (!nodeToken) {
    checks.push({ name: "core.node_token", status: "fail", detail: "缺少 SENSE_NODE_TOKEN" })
  } else if (!/^stn_[a-f0-9]{64}$/.test(nodeToken)) {
    checks.push({ name: "core.node_token", status: "fail", detail: "SENSE_NODE_TOKEN 格式无效（应为 stn_ + 64 位十六进制）" })
  } else {
    checks.push({ name: "core.node_token", status: "ok", detail: "格式有效（已脱敏）" })
  }

  if (env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    checks.push({
      name: "core.service_role_guard",
      status: "warn",
      detail: "检测到 SUPABASE_SERVICE_ROLE_KEY：Agent Worker 只需 Publishable Key + 节点令牌，建议从 worker 环境中移除",
    })
  }

  // 2. Chat HTTP Entry
  let httpConfig: HttpEntryConfig | null = null
  if (!env.SENSE_HTTP_PORT?.trim()) {
    checks.push({ name: "http.entry", status: "ok", detail: "未开启（仅队列模式；如需 Chat 请配置 SENSE_HTTP_PORT 与 SENSE_NODE_ID）" })
  } else {
    try {
      httpConfig = readHttpConfig(env)
      if (httpConfig) {
        const hint = sanitizeEndpointHint(httpConfig.publicUrl) || `http://localhost:${httpConfig.port}`
        const origins = httpConfig.allowedOrigins.length ? httpConfig.allowedOrigins.join(",") : "(仅 localhost)"
        checks.push({
          name: "http.entry",
          status: "ok",
          detail: `host=${httpConfig.host} port=${httpConfig.port} node_id=${httpConfig.nodeId} public=${hint} origins=${origins}`,
        })
      }
    } catch (error) {
      checks.push({
        name: "http.entry",
        status: "fail",
        detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
      })
    }
  }

  // 3. Runtime Config & Catalog
  let loaded: LoadedNodeRuntimeConfig | null = null
  let registry = new RuntimeRegistry([])
  const runtimes: DoctorRuntimeSummary[] = []
  try {
    loaded = loadNodeRuntimeConfig({
      env,
      configPath: options.configPath,
      defaultConfigPath: options.defaultConfigPath,
      readFile: options.readFile,
      exists: options.exists,
    })
    for (const p of loaded.profiles) {
      if (p.apiKey) knownSecrets.push(p.apiKey)
      const compat = piCompatFor({ provider: p.provider, baseUrl: p.baseUrl, model: p.model, compat: p.compat })
      runtimes.push({
        profile: p.profile,
        id: p.runtimeId,
        provider: p.provider,
        model: p.model,
        endpointHost: hostOf(p.baseUrl),
        reasoning: p.reasoning,
        thinkingFormat: compat?.thinkingFormat ?? "default",
        priced: p.pricing !== null,
        status: p.status,
        source: p.source ?? "env",
      })
    }
    registry = new RuntimeRegistry(loaded.profiles)
    const readyCount = loaded.profiles.filter((p) => p.status === "ready").length
    const unavailableProfiles = loaded.profiles.filter((p) => p.status !== "ready").map((p) => p.profile)
    const sourceDesc = loaded.sources.configFile ? `配置文件 ${path.basename(loaded.sources.configFile)}` : "纯环境变量"
    if (loaded.profiles.length === 0) {
      checks.push({
        name: "runtimes.catalog",
        status: "warn",
        detail: `${sourceDesc}：未配置任何云端模型运行时（disabled=${loaded.disabledCount}）`,
      })
    } else if (unavailableProfiles.length > 0) {
      checks.push({
        name: "runtimes.catalog",
        status: "warn",
        detail: `${sourceDesc}：${readyCount}/${loaded.profiles.length} 个就绪，缺少 API Key：${unavailableProfiles.join(", ")}（已禁用 ${loaded.disabledCount}）`,
      })
    } else {
      checks.push({
        name: "runtimes.catalog",
        status: "ok",
        detail: `${sourceDesc}：${readyCount} 个就绪（已禁用 ${loaded.disabledCount}）`,
      })
    }
  } catch (error) {
    checks.push({
      name: "runtimes.config",
      status: "fail",
      detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
    })
  }

  // 4. Local CLIs (ACP + Pi RPC + native JSONL CLIs)
  const cmdCheck = options.commandExists ?? isExecutableOnPath
  let acpSpecs: AcpCliSpec[] = []
  let piRpcSpecs: PiRpcCliSpec[] = []
  let cliJsonlSpecs: CliJsonlSpec[] = []
  let localCliLoadFailed = false

  if (loaded) {
    acpSpecs = loaded.acpClis
    piRpcSpecs = loaded.piRpcClis
    cliJsonlSpecs = loaded.cliJsonlClis
  } else {
    try {
      acpSpecs = readAcpCliSpecs(env)
      piRpcSpecs = readPiRpcSpecs(env)
      cliJsonlSpecs = readCliJsonlSpecs(env)
    } catch (error) {
      localCliLoadFailed = true
      checks.push({
        name: "local_clis",
        status: "fail",
        detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
      })
    }
  }

  const readyLocalTargets: LocalCliProbeTarget[] = []
  if (!localCliLoadFailed) {
    if (acpSpecs.length === 0 && piRpcSpecs.length === 0 && cliJsonlSpecs.length === 0) {
      checks.push({ name: "local_clis", status: "ok", detail: "未配置本地 CLI（可选：runtimes.local.json localClis 或 SENSE_ACP_CLIS / SENSE_PI_RPC_ENABLED）" })
    } else {
      const readyList: string[] = []
      const unverifiedList: string[] = []
      const missingList: string[] = []
      for (const spec of acpSpecs) {
        const tag = `acp:${spec.cliKey}(${spec.command})`
        if (!cmdCheck(spec.command, env.PATH)) missingList.push(tag)
        else if (!spec.verified) unverifiedList.push(tag)
        else {
          readyList.push(tag)
          readyLocalTargets.push({ kind: "acp", spec })
        }
      }
      for (const spec of piRpcSpecs) {
        const tag = `exec:${spec.cliKey}(${spec.command})`
        if (!cmdCheck(spec.command, env.PATH)) missingList.push(tag)
        else if (!spec.verified) unverifiedList.push(tag)
        else {
          readyList.push(tag)
          readyLocalTargets.push({ kind: "pi-rpc", spec })
        }
      }
      for (const spec of cliJsonlSpecs) {
        const tag = `exec:${spec.cliKey}(${spec.command})`
        if (!cmdCheck(spec.command, env.PATH)) missingList.push(tag)
        else if (!spec.verified) unverifiedList.push(tag)
        else {
          readyList.push(tag)
          readyLocalTargets.push({ kind: "cli-jsonl", spec })
        }
      }
      if (missingList.length > 0 || unverifiedList.length > 0) {
        const parts: string[] = []
        if (readyList.length) parts.push(`就绪：${readyList.join(", ")}`)
        if (unverifiedList.length) parts.push(`待验证参数：${unverifiedList.join(", ")}`)
        if (missingList.length) parts.push(`未在 PATH 找到：${missingList.join(", ")}`)
        checks.push({ name: "local_clis", status: "warn", detail: parts.join("；") })
      } else {
        checks.push({ name: "local_clis", status: "ok", detail: `命令就绪：${readyList.join(", ")}` })
      }
    }
  }

  // Verify sanitized catalog builds cleanly with zero secret leaks
  if (loaded) {
    try {
      const localCatalog = [
        ...acpCatalogEntries(acpSpecs, { commandExists: (c) => cmdCheck(c, env.PATH) }),
        ...piRpcCatalogEntries(piRpcSpecs, { commandExists: (c) => cmdCheck(c, env.PATH) }),
        ...cliJsonlCatalogEntries(cliJsonlSpecs, { commandExists: (c) => cmdCheck(c, env.PATH) }),
      ]
      const catalog = registry.buildCatalog({
        supportsHttpSse: Boolean(httpConfig),
        httpEndpointHint: httpConfig?.publicUrl ?? "",
        extraRuntimes: localCatalog,
      })
      assertCatalogSafe(catalog, knownSecrets)
      checks.push({
        name: "runtimes.safety",
        status: "ok",
        detail: `能力目录脱敏校验通过（${catalog.runtimes.length} 项）`,
      })
    } catch (error) {
      checks.push({
        name: "runtimes.safety",
        status: "fail",
        detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
      })
    }
  }

  // 5. Queue Generator & Evaluator
  try {
    const gen = resolveQueueLlmClient("SENSE_LLM", {
      env,
      registry,
      defaultProfile: loaded?.defaults.generator,
    })
    if (!gen.client) {
      if (httpConfig) {
        checks.push({ name: "queue.generator", status: "ok", detail: "未配置队列生成模型，将仅运行 Chat HTTP 入口" })
      } else {
        checks.push({
          name: "queue.generator",
          status: "fail",
          detail: "未配置生成模型（SENSE_LLM_RUNTIME / SENSE_LLM_* / defaults.generator）且未开启 HTTP 入口",
        })
      }
    } else {
      checks.push({ name: "queue.generator", status: "ok", detail: gen.source ?? "ready" })
      try {
        const evalRes = resolveQueueLlmClient("SENSE_EVAL_LLM", {
          env,
          registry,
          defaultProfile: loaded?.defaults.evaluator,
          allowUnavailableDefault: true,
        })
        if (evalRes.warning) {
          checks.push({ name: "queue.evaluator", status: "warn", detail: redactSecrets(evalRes.warning, knownSecrets) })
        } else if (!evalRes.client || evalRes.source === gen.source) {
          checks.push({
            name: "queue.evaluator",
            status: "warn",
            detail: "未配置独立评估模型，将回退复用生成模型（建议配置 SENSE_EVAL_LLM_RUNTIME / SENSE_EVAL_LLM_* 或 defaults.evaluator）",
          })
        } else {
          checks.push({ name: "queue.evaluator", status: "ok", detail: evalRes.source ?? "ready" })
        }
      } catch (error) {
        checks.push({
          name: "queue.evaluator",
          status: "fail",
          detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
        })
      }
    }
  } catch (error) {
    checks.push({
      name: "queue.generator",
      status: "fail",
      detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
    })
  }

  // 6. Live Probes (--probe)
  if (options.probe) {
    const fetchImpl = options.fetchImpl ?? fetch
    if (httpConfig) {
      const healthUrl = `http://127.0.0.1:${httpConfig.port}/v1/health`
      try {
        const res = await fetchImpl(healthUrl, { method: "GET", signal: AbortSignal.timeout(3_000) })
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as { protocol_version?: number; node_id?: string } | null
          checks.push({
            name: "probe.http_health",
            status: "ok",
            detail: `本地 HTTP 入口在线 (127.0.0.1:${httpConfig.port}, node_id=${json?.node_id ?? httpConfig.nodeId})`,
          })
        } else {
          checks.push({
            name: "probe.http_health",
            status: "warn",
            detail: `本地 HTTP 入口返回 ${res.status}（127.0.0.1:${httpConfig.port}/v1/health）`,
          })
        }
      } catch (error) {
        checks.push({
          name: "probe.http_health",
          status: "warn",
          detail: `未检测到运行中的本地 HTTP 服务 (127.0.0.1:${httpConfig.port}：${redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets)})`,
        })
      }
    }

    const readyProfiles = (loaded?.profiles ?? []).filter((p) => p.status === "ready")
    const seenEndpoints = new Map<string, { label: string; provider: string; baseUrl: string; apiKey: string; profiles: string[] }>()
    for (const p of readyProfiles) {
      const dedupKey = `${p.baseUrl}::${p.apiKey}`
      const existing = seenEndpoints.get(dedupKey)
      if (existing) existing.profiles.push(p.profile)
      else seenEndpoints.set(dedupKey, { label: `${p.provider} (${hostOf(p.baseUrl)})`, provider: p.provider, baseUrl: p.baseUrl, apiKey: p.apiKey, profiles: [p.profile] })
    }

    for (const target of seenEndpoints.values()) {
      const modelsUrl = `${target.baseUrl.replace(/\/+$/, "")}/models`
      const prefix = `${target.label} [${target.profiles.join(",")}]`
      try {
        const res = await fetchImpl(modelsUrl, {
          method: "GET",
          headers: { Authorization: `Bearer ${target.apiKey}` },
          signal: AbortSignal.timeout(5_000),
        })
        if (res.ok) {
          checks.push({ name: `probe.api.${target.profiles[0]}`, status: "ok", detail: `${prefix}: /models 连通正常 (${res.status})` })
        } else if (res.status === 401 || res.status === 403) {
          checks.push({ name: `probe.api.${target.profiles[0]}`, status: "fail", detail: `${prefix}: 鉴权失败 (${res.status})，请检查 API Key` })
        } else if (res.status === 404 || res.status === 405) {
          checks.push({
            name: `probe.api.${target.profiles[0]}`,
            status: "warn",
            detail: `${prefix}: 端点可达 (${res.status})，但服务未提供 /models，需通过真实对话验证`,
          })
        } else {
          checks.push({ name: `probe.api.${target.profiles[0]}`, status: "fail", detail: `${prefix}: 返回异常状态 (${res.status})` })
        }
      } catch (error) {
        checks.push({
          name: `probe.api.${target.profiles[0]}`,
          status: "fail",
          detail: `${prefix}: 连接失败或超时 (${redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets)})`,
        })
      }
    }

    const cliProber = options.probeLocalCli ?? defaultProbeLocalCli
    for (const target of readyLocalTargets) {
      const runtimeKey = target.kind === "acp" ? `acp.${target.spec.cliKey}` : `exec.${target.spec.cliKey}`
      try {
        const res = await cliProber(target, env)
        checks.push({
          name: `probe.cli.${runtimeKey}`,
          status: res.status,
          detail: redactSecrets(res.detail, knownSecrets),
        })
      } catch (error) {
        checks.push({
          name: `probe.cli.${runtimeKey}`,
          status: "fail",
          detail: `${runtimeKey}: 握手探活失败 (${redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets)})`,
        })
      }
    }
  }

  return {
    ok: !checks.some((c) => c.status === "fail"),
    configFile: loaded?.sources.configFile ?? null,
    disabledCount: loaded?.disabledCount ?? 0,
    checks,
    runtimes,
  }
}

async function stopChildGroup(child: ReturnType<typeof spawn>, exited: Promise<void>): Promise<void> {
  const sendSig = (sig: NodeJS.Signals) => {
    try {
      if (process.platform !== "win32" && child.pid) process.kill(-child.pid, sig)
      else child.kill(sig)
    } catch {
      try {
        child.kill(sig)
      } catch {
        // already exited
      }
    }
  }
  sendSig("SIGTERM")
  const timer = setTimeout(() => sendSig("SIGKILL"), 400)
  timer.unref?.()
  await Promise.race([exited, new Promise<void>((r) => setTimeout(r, 800))])
  clearTimeout(timer)
}

export async function defaultProbeLocalCli(target: LocalCliProbeTarget, env: NodeJS.ProcessEnv): Promise<LocalCliProbeResult> {
  const childEnv = buildAcpEnv(env, target.spec.extraEnv, target.spec.defaultEnv)
  if (target.kind === "acp") {
    const child = spawn(target.spec.command, target.spec.args, {
      cwd: tmpdir(),
      env: childEnv,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    })
    let stderr = ""
    child.stderr?.setEncoding("utf8")
    child.stderr?.on("data", (d: string) => {
      stderr = (stderr + d).slice(-1024)
    })
    child.stdin?.on("error", () => {})
    const exited = new Promise<void>((resolve) => {
      child.once("exit", () => resolve())
      child.once("error", () => resolve())
    })
    const app = client({ name: "signal-to-story-doctor" })
    const conn = app.connect(
      ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>),
    )
    try {
      const res = await Promise.race([
        conn.agent.request("initialize", {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
          clientInfo: { name: "signal-to-story-doctor", version: "0.5.0" },
        }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("initialize 超时 (5s)")), 5_000)),
      ])
      if (res.protocolVersion !== PROTOCOL_VERSION) {
        return { status: "fail", detail: `acp:${target.spec.cliKey}: ACP 协议版本不兼容 (${res.protocolVersion})` }
      }
      const name = res.agentInfo?.name ? `${res.agentInfo.name}${res.agentInfo.version ? ` ${res.agentInfo.version}` : ""}` : target.spec.command
      const load = res.agentCapabilities?.loadSession === true ? "支持 loadSession" : "无 loadSession"
      return { status: "ok", detail: `acp:${target.spec.cliKey}: ACP v${res.protocolVersion} 握手成功 (${name}，${load})` }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      return { status: "fail", detail: `acp:${target.spec.cliKey}: ACP 握手失败 (${msg}${stderr ? `；stderr: ${stderr.trim()}` : ""})` }
    } finally {
      await stopChildGroup(child, exited)
    }
  }

  if (target.kind === "cli-jsonl") {
    const statusArgs = target.spec.protocol === "codex-jsonl" ? ["login", "status"] : ["auth", "status"]
    const child = spawn(target.spec.command, statusArgs, {
      cwd: tmpdir(),
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    })
    let stdout = ""
    let stderr = ""
    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (d: string) => {
      stdout = (stdout + d).slice(-2048)
    })
    child.stderr?.setEncoding("utf8")
    child.stderr?.on("data", (d: string) => {
      stderr = (stderr + d).slice(-2048)
    })
    const exited = new Promise<number | null>((resolve) => {
      child.once("close", (code) => resolve(code))
      child.once("error", () => resolve(null))
    })
    try {
      const code = await Promise.race([
        exited,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
      ])
      const combined = `${stdout}\n${stderr}`.trim()
      if (target.spec.protocol === "claude-jsonl") {
        try {
          const parsed = JSON.parse(stdout.trim()) as { loggedIn?: boolean; authMethod?: string }
          if (parsed.loggedIn === true) {
            return {
              status: "ok",
              detail: `exec:${target.spec.cliKey}: Claude Code CLI 已就绪 (${parsed.authMethod ?? "logged_in"})`,
            }
          }
          if (parsed.loggedIn === false) {
            return {
              status: "warn",
              detail: `exec:${target.spec.cliKey}: Claude Code CLI 已安装，但当前未登录（请在终端运行 \`claude auth login\`）`,
            }
          }
        } catch {
          // fall through to exit-code check
        }
      } else {
        if (/not logged in|unauthenticated|logged out/i.test(combined)) {
          return {
            status: "warn",
            detail: `exec:${target.spec.cliKey}: Codex CLI 已安装，但当前未登录（请在终端运行 \`codex login\`）`,
          }
        }
        if (code === 0) {
          const line = combined.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? "logged_in"
          return { status: "ok", detail: `exec:${target.spec.cliKey}: Codex CLI 已就绪 (${line})` }
        }
      }
      if (code === 0) {
        return { status: "ok", detail: `exec:${target.spec.cliKey}: 本机 CLI 状态正常` }
      }
      return {
        status: "warn",
        detail: `exec:${target.spec.cliKey}: 本机 CLI 已安装，登录状态检查返回 ${code ?? "timeout"}（${combined.slice(0, 120) || "无输出"}）`,
      }
    } finally {
      await stopChildGroup(child, exited.then(() => undefined))
    }
  }

  const args = [...target.spec.args]
  if (!args.includes("--no-session") && !args.includes("--session-dir")) args.push("--no-session")
  const child = spawn(target.spec.command, args, {
    cwd: tmpdir(),
    env: childEnv,
    stdio: ["pipe", "pipe", "pipe"],
    detached: process.platform !== "win32",
  })
  let stderr = ""
  let stdoutBuf = ""
  child.stderr?.setEncoding("utf8")
  child.stderr?.on("data", (d: string) => {
    stderr = (stderr + d).slice(-1024)
  })
  child.stdin?.on("error", () => {})
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve())
    child.once("error", () => resolve())
  })
  try {
    const response = await new Promise<{ success?: boolean; data?: { model?: { id?: string } }; error?: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("get_state 超时 (5s)")), 5_000)
      timer.unref?.()
      child.once("exit", (code) => {
        clearTimeout(timer)
        reject(new Error(`进程提前退出 (${code ?? "null"})`))
      })
      child.once("error", (err) => {
        clearTimeout(timer)
        reject(err)
      })
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        stdoutBuf += chunk
        for (;;) {
          const idx = stdoutBuf.indexOf("\n")
          if (idx === -1) break
          const line = stdoutBuf.slice(0, idx).trim()
          stdoutBuf = stdoutBuf.slice(idx + 1)
          if (!line) continue
          try {
            const msg = JSON.parse(line) as { type?: string; id?: string; success?: boolean; data?: { model?: { id?: string } }; error?: string }
            if (msg.type === "response" && msg.id === "doctor-1") {
              clearTimeout(timer)
              resolve(msg)
              return
            }
          } catch {
            // ignore non-json noise
          }
        }
      })
      child.stdin?.write(`${JSON.stringify({ id: "doctor-1", type: "get_state" })}\n`)
    })
    if (!response.success) {
      return { status: "fail", detail: `exec:${target.spec.cliKey}: RPC get_state 返回失败 (${response.error ?? "unknown"})` }
    }
    const model = response.data?.model?.id ? `model=${response.data.model.id}` : "ready"
    return { status: "ok", detail: `exec:${target.spec.cliKey}: Pi RPC 握手成功 (${model})` }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { status: "fail", detail: `exec:${target.spec.cliKey}: Pi RPC 握手失败 (${msg}${stderr ? `；stderr: ${stderr.trim()}` : ""})` }
  } finally {
    await stopChildGroup(child, exited)
  }
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = ["Signal to Story · Agent Node Doctor", ""]
  for (const check of report.checks) {
    const tag = check.status === "ok" ? "[OK]  " : check.status === "warn" ? "[WARN]" : "[FAIL]"
    lines.push(`${tag} ${check.name}: ${check.detail}`)
  }
  if (report.runtimes.length > 0) {
    lines.push("", "Configured Cloud Runtimes:")
    for (const rt of report.runtimes) {
      lines.push(
        `  - ${rt.profile} -> ${rt.id} | host=${rt.endpointHost} | compat=${rt.thinkingFormat} | reasoning=${rt.reasoning} | priced=${rt.priced} | source=${rt.source} | status=${rt.status}`,
      )
    }
  }
  lines.push("", report.ok ? "Summary: ALL CHECKS PASSED" : "Summary: FAILED CHECKS FOUND")
  return lines.join("\n")
}

async function main() {
  const args = new Set(process.argv.slice(2))
  const report = await runNodeDoctor({
    probe: args.has("--probe"),
  })
  if (args.has("--json")) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(formatDoctorReport(report))
  }
  if (!report.ok) process.exitCode = 1
}

const isEntrypoint = Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
if (isEntrypoint) {
  main().catch((error) => {
    console.error("node:doctor crashed:", error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}

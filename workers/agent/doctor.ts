/**
 * Node diagnostics CLI (`npm run node:doctor` / `npm run node:doctor -- --probe` / `--json`).
 * Zero-cost offline checks by default; `--probe` pings `/v1/health` and `GET <baseUrl>/models`.
 * Secrets (API keys, node tokens, service_role, URL userinfo) are strictly redacted from output.
 */
import { accessSync, constants, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { type HttpEntryConfig, readHttpConfig, resolveQueueLlmClient } from "./config"
import { readAcpCliSpecs } from "./drivers/acp-config"
import { piCompatFor } from "./drivers/pi-cloud"
import { acpCatalogEntries } from "./entry/runtimes"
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

export interface RunNodeDoctorOptions {
  env?: NodeJS.ProcessEnv
  probe?: boolean
  configPath?: string
  defaultConfigPath?: string
  readFile?: (filePath: string) => string
  exists?: (filePath: string) => boolean
  fetchImpl?: typeof fetch
  commandExists?: (command: string, pathEnv?: string) => boolean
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

export function isExecutableOnPath(command: string, pathEnv: string | undefined = process.env.PATH): boolean {
  const checkFile = (target: string): boolean => {
    try {
      if (!statSync(target).isFile()) return false
      accessSync(target, constants.X_OK)
      return true
    } catch {
      return false
    }
  }
  if (command.includes("/") || command.includes("\\")) {
    return checkFile(command)
  }
  const dirs = (pathEnv ?? "").split(path.delimiter).filter(Boolean)
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean) : [""]
  for (const dir of dirs) {
    for (const ext of exts) {
      if (checkFile(path.join(dir, `${command}${ext}`))) return true
    }
  }
  return false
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

  // 4. Local ACP CLIs
  let acpSpecs: ReturnType<typeof readAcpCliSpecs> = []
  if (!env.SENSE_ACP_CLIS?.trim()) {
    checks.push({ name: "acp.clis", status: "ok", detail: "未配置 SENSE_ACP_CLIS（可选）" })
  } else {
    try {
      acpSpecs = readAcpCliSpecs(env)
      const cmdCheck = options.commandExists ?? isExecutableOnPath
      const found: string[] = []
      const missing: string[] = []
      for (const spec of acpSpecs) {
        if (cmdCheck(spec.command, env.PATH)) found.push(`${spec.cliKey}(${spec.command})`)
        else missing.push(`${spec.cliKey}(${spec.command})`)
      }
      if (missing.length > 0) {
        checks.push({
          name: "acp.clis",
          status: "warn",
          detail: `可用：${found.length ? found.join(", ") : "无"}；未在 PATH 中找到：${missing.join(", ")}`,
        })
      } else {
        checks.push({ name: "acp.clis", status: "ok", detail: `命令可执行：${found.join(", ")}` })
      }
    } catch (error) {
      checks.push({
        name: "acp.clis",
        status: "fail",
        detail: redactSecrets(error instanceof Error ? error.message : String(error), knownSecrets),
      })
    }
  }

  // Verify sanitized catalog builds cleanly with zero secret leaks
  if (loaded) {
    try {
      const catalog = registry.buildCatalog({
        supportsHttpSse: Boolean(httpConfig),
        httpEndpointHint: httpConfig?.publicUrl ?? "",
        extraRuntimes: acpCatalogEntries(acpSpecs),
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
  }

  return {
    ok: !checks.some((c) => c.status === "fail"),
    configFile: loaded?.sources.configFile ?? null,
    disabledCount: loaded?.disabledCount ?? 0,
    checks,
    runtimes,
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

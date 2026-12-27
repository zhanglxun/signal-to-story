/**
 * Declarative runtime configuration loader (`workers/agent/runtimes.local.json`, or `SENSE_RUNTIMES_FILE`),
 * merged with `SENSE_API_RUNTIMES` env profiles (env > file).
 *
 * Security invariants:
 * - API keys MUST NOT be written as plaintext in JSON: only `${ENV_VAR}` placeholders or `apiKeyEnv`
 *   names are allowed, resolved from process.env at load time.
 * - `RuntimeRegistry.fromEnv()` stays purely env-driven so existing unit tests are unaffected by local files.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { z } from "zod"

import type { PiCompatOverride, PiModelPricing } from "./drivers/pi-cloud"
import { KNOWN_ACP_CLIS, readAcpCliSpecs } from "./drivers/acp-config"
import type { AcpCliSpec } from "./drivers/acp-registry"
import { type CliJsonlSpec, KNOWN_JSONL_CLIS, readCliJsonlSpecs } from "./drivers/cli-jsonl-driver"
import { type PiRpcCliSpec, readPiRpcSpecs } from "./drivers/pi-rpc-driver"
import { DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS } from "./loop/chat/context"
import type { CloudModelProviderKey } from "./loop/contracts/agent-harness"
import { CLOUD_MODEL_PROVIDERS } from "./loop/providers"
import {
  apiRuntimeId,
  type ApiRuntimeProfile,
  envKey,
  PROFILE_NAME,
  readApiRuntimeProfiles,
  validateHttpUrl,
} from "./runtime-registry"

export const DEFAULT_RUNTIMES_CONFIG_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "runtimes.local.json")

const CLOUD_PROVIDER_KEYS = [
  "qwen",
  "kimi",
  "deepseek",
  "zhipu",
  "minimax",
  "xai",
  "openai-compatible",
] as const satisfies readonly CloudModelProviderKey[]

const ENV_REF_PATTERN = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/
const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

const ApiKeyRefSchema = z
  .string()
  .refine(
    (v) => ENV_REF_PATTERN.test(v),
    "apiKey 严禁写入明文密钥，请改用 ${ENV_VAR} 占位符或 apiKeyEnv 字段，并将真实密钥放入 .env.local",
  )

const ApiKeyEnvSchema = z
  .string()
  .regex(ENV_NAME_PATTERN, "apiKeyEnv 应为合法的环境变量名（字母、数字和下划线，且不能以数字开头）")

const CompatSchema = z
  .object({
    thinkingFormat: z.enum(["qwen", "deepseek", "zai", "openai"]).optional(),
    maxTokensField: z.enum(["max_tokens", "max_completion_tokens"]).optional(),
    supportsDeveloperRole: z.boolean().optional(),
    supportsStore: z.boolean().optional(),
    supportsReasoningEffort: z.boolean().optional(),
    requiresReasoningContentOnAssistantMessages: z.boolean().optional(),
  })
  .strict()

const PricingSchema = z
  .object({
    inputCentsPer1k: z.number().finite().nonnegative().optional(),
    outputCentsPer1k: z.number().finite().nonnegative().optional(),
  })
  .strict()

const ProviderConfigSchema = z
  .object({
    apiKey: ApiKeyRefSchema.optional(),
    apiKeyEnv: ApiKeyEnvSchema.optional(),
    baseUrl: z.string().optional(),
    enabled: z.boolean().optional(),
  })
  .strict()

const RuntimeEntrySchema = z
  .object({
    profile: z.string().regex(PROFILE_NAME, "profile 名称只能包含 1–40 位字母、数字和下划线"),
    provider: z.enum(CLOUD_PROVIDER_KEYS),
    model: z.string().trim().min(1, "model 不能为空"),
    label: z.string().trim().min(1).optional(),
    apiKey: ApiKeyRefSchema.optional(),
    apiKeyEnv: ApiKeyEnvSchema.optional(),
    baseUrl: z.string().optional(),
    reasoning: z.boolean().optional(),
    contextWindow: z.number().int().positive("contextWindow 应为正整数").optional(),
    maxOutputTokens: z.number().int().positive("maxOutputTokens 应为正整数").optional(),
    pricing: PricingSchema.nullable().optional(),
    timeoutMs: z.number().int().positive("timeoutMs 应为正整数").optional(),
    compat: CompatSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .strict()

const LocalCliEntrySchema = z
  .object({
    key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "localClis.key 仅支持 1–40 位小写字母、数字、- 和 _"),
    protocol: z.enum(["acp", "pi-rpc", "codex-jsonl", "claude-jsonl", "gemini-jsonl"]).optional(),
    command: z.string().trim().min(1).optional(),
    args: z.array(z.string()).optional(),
    label: z.string().trim().min(1).optional(),
    extraEnv: z.array(z.string().regex(ENV_NAME_PATTERN, "extraEnv 元素应为合法环境变量名")).optional(),
    verified: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .strict()

const RuntimeConfigFileSchema = z
  .object({
    version: z.literal(1),
    defaults: z
      .object({
        generator: z.string().trim().min(1).optional(),
        evaluator: z.string().trim().min(1).optional(),
      })
      .strict()
      .optional(),
    providers: z.partialRecord(z.enum(CLOUD_PROVIDER_KEYS), ProviderConfigSchema).optional(),
    runtimes: z.array(RuntimeEntrySchema),
    localClis: z.array(LocalCliEntrySchema).optional(),
  })
  .strict()

export interface ParsedRuntimeConfigFile {
  profiles: ApiRuntimeProfile[]
  acpClis: AcpCliSpec[]
  piRpcClis: PiRpcCliSpec[]
  cliJsonlClis: CliJsonlSpec[]
  disabledCount: number
  defaults: { generator?: string; evaluator?: string }
}

export interface LoadedNodeRuntimeConfig extends ParsedRuntimeConfigFile {
  sources: {
    configFile: string | null
    envProfiles: string[]
    envLocalClis: string[]
  }
}

export interface LoadNodeRuntimeConfigOptions {
  env?: NodeJS.ProcessEnv
  configPath?: string
  defaultConfigPath?: string
  readFile?: (filePath: string) => string
  exists?: (filePath: string) => boolean
}

function resolveKeyFromRef(
  entry: { apiKey?: string; apiKeyEnv?: string } | undefined,
  env: NodeJS.ProcessEnv,
): string | undefined {
  if (!entry) return undefined
  if (entry.apiKey !== undefined) {
    const match = ENV_REF_PATTERN.exec(entry.apiKey)
    if (match) {
      const value = env[match[1]]?.trim()
      if (value) return value
    }
  }
  if (entry.apiKeyEnv !== undefined) {
    const value = env[entry.apiKeyEnv]?.trim()
    if (value) return value
  }
  return undefined
}

function resolveBaseUrlRef(raw: string | undefined, env: NodeJS.ProcessEnv, fieldName: string): string | undefined {
  if (raw === undefined) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const match = ENV_REF_PATTERN.exec(trimmed)
  if (match) {
    const value = env[match[1]]?.trim()
    return value ? validateHttpUrl(value, fieldName) : undefined
  }
  if (trimmed.includes("${")) {
    throw new Error(`${fieldName} 的环境变量占位符只支持整段 \${ENV_VAR} 形式`)
  }
  return validateHttpUrl(trimmed, fieldName)
}

function queueCredentialFor(
  providerKey: string,
  env: NodeJS.ProcessEnv,
): { apiKey: string; baseUrl?: string } | null {
  for (const prefix of ["SENSE_LLM", "SENSE_EVAL_LLM"] as const) {
    const driver = (env[`${prefix}_DRIVER`] ?? "cloud").trim().toLowerCase()
    if (driver === "cli") continue
    if (env[`${prefix}_PROVIDER`]?.trim() !== providerKey) continue
    const apiKey = env[`${prefix}_API_KEY`]?.trim()
    if (!apiKey) continue
    const rawUrl = env[`${prefix}_BASE_URL`]?.trim()
    const baseUrl = rawUrl ? validateHttpUrl(rawUrl, `${prefix}_BASE_URL`) : undefined
    return { apiKey, ...(baseUrl ? { baseUrl } : {}) }
  }
  return null
}

function normalizeCompat(compat: z.infer<typeof CompatSchema> | undefined): PiCompatOverride | undefined {
  if (!compat) return undefined
  const entries = Object.entries(compat).filter(([, v]) => v !== undefined)
  if (entries.length === 0) return undefined
  return Object.fromEntries(entries) as PiCompatOverride
}

export function parseRuntimeConfigJson(
  rawText: string,
  options: { env?: NodeJS.ProcessEnv; filePath?: string } = {},
): ParsedRuntimeConfigFile {
  const env = options.env ?? process.env
  const fileLabel = options.filePath ?? "runtimes.json"

  let rawJson: unknown
  try {
    rawJson = JSON.parse(rawText)
  } catch (error) {
    throw new Error(`${fileLabel} JSON 解析失败：${error instanceof Error ? error.message : String(error)}`)
  }

  const parsed = RuntimeConfigFileSchema.safeParse(rawJson)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.length ? issue.path.join(".") : "$"}: ${issue.message}`)
      .join("；")
    throw new Error(`${fileLabel} 配置格式无效：${details}`)
  }

  const data = parsed.data
  const providers = data.providers ?? {}

  for (const [providerKey, cfg] of Object.entries(providers)) {
    if (cfg?.baseUrl !== undefined) {
      resolveBaseUrlRef(cfg.baseUrl, env, `providers.${providerKey}.baseUrl`)
    }
  }

  const profiles: ApiRuntimeProfile[] = []
  const seenProfiles = new Set<string>()
  const seenRuntimeIds = new Set<string>()
  let disabledCount = 0

  for (const [index, item] of data.runtimes.entries()) {
    if (seenProfiles.has(item.profile)) {
      throw new Error(`${fileLabel} 存在重复的 profile 名称：${item.profile}`)
    }
    seenProfiles.add(item.profile)

    const providerDef = CLOUD_MODEL_PROVIDERS.find((p) => p.key === item.provider)
    if (!providerDef) {
      throw new Error(`${fileLabel} runtimes[${index}].provider 未注册：${item.provider}`)
    }

    const providerCfg = providers[item.provider]
    const itemBaseUrl = resolveBaseUrlRef(item.baseUrl, env, `runtimes[${index}].baseUrl`)
    const providerCfgBaseUrl = resolveBaseUrlRef(providerCfg?.baseUrl, env, `providers.${item.provider}.baseUrl`)

    const providerEnabled = providerCfg?.enabled ?? true
    const runtimeEnabled = item.enabled ?? true
    if (!providerEnabled || !runtimeEnabled) {
      disabledCount += 1
      continue
    }

    const runtimeId = apiRuntimeId(providerDef.key, item.model)
    if (seenRuntimeIds.has(runtimeId)) {
      throw new Error(`${fileLabel} 存在重复的运行时 ${runtimeId}（profile: ${item.profile}）`)
    }
    seenRuntimeIds.add(runtimeId)

    const providerPrefix = `SENSE_PROVIDER_${envKey(providerDef.key)}_`
    const explicitKey =
      resolveKeyFromRef(item, env) ??
      resolveKeyFromRef(providerCfg, env) ??
      (env[`${providerPrefix}API_KEY`]?.trim() || "")
    // A key already set for the draft queue (SENSE_LLM_* / SENSE_EVAL_LLM_*) with the same provider is reused,
    // so one provider key does not have to be written twice.
    const queueCredential = explicitKey ? null : queueCredentialFor(providerDef.key, env)
    const apiKey = explicitKey || queueCredential?.apiKey || ""

    const envBaseUrlRaw = env[`${providerPrefix}BASE_URL`]?.trim()
    const envBaseUrl = envBaseUrlRaw ? validateHttpUrl(envBaseUrlRaw, `${providerPrefix}BASE_URL`) : undefined
    const baseUrl = itemBaseUrl ?? providerCfgBaseUrl ?? envBaseUrl ?? queueCredential?.baseUrl ?? providerDef.defaultBaseUrl

    const pricing: PiModelPricing | null =
      !item.pricing || (item.pricing.inputCentsPer1k === undefined && item.pricing.outputCentsPer1k === undefined)
        ? null
        : {
            inputCentsPer1k: item.pricing.inputCentsPer1k ?? 0,
            outputCentsPer1k: item.pricing.outputCentsPer1k ?? 0,
          }

    const compat = normalizeCompat(item.compat)
    const label = (item.label ?? `${providerDef.name} · ${item.model}`).slice(0, 120)

    profiles.push({
      profile: item.profile,
      runtimeId,
      provider: providerDef.key,
      model: item.model,
      label,
      baseUrl,
      apiKey,
      reasoning: item.reasoning ?? false,
      contextWindow: item.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
      maxOutputTokens: item.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      pricing,
      ...(item.timeoutMs !== undefined ? { timeoutMs: item.timeoutMs } : {}),
      ...(compat ? { compat } : {}),
      status: apiKey ? "ready" : "unavailable",
      source: "file",
    })
  }

  const acpClis: AcpCliSpec[] = []
  const piRpcClis: PiRpcCliSpec[] = []
  const cliJsonlClis: CliJsonlSpec[] = []
  const seenLocalKeys = new Set<string>()
  for (const [index, cli] of (data.localClis ?? []).entries()) {
    const protocol =
      cli.protocol ??
      (cli.key === "pi"
        ? "pi-rpc"
        : cli.key === "codex"
          ? "codex-jsonl"
          : cli.key === "claude"
            ? "claude-jsonl"
            : cli.key === "gemini"
              ? "gemini-jsonl"
              : "acp")
    const dedupKey = `${protocol}:${cli.key}`
    if (seenLocalKeys.has(dedupKey)) {
      throw new Error(`${fileLabel} 存在重复的 localClis 配置：${dedupKey}`)
    }
    seenLocalKeys.add(dedupKey)

    if (protocol === "acp") {
      const known = KNOWN_ACP_CLIS[cli.key]
      const command = cli.command ?? known?.command
      if (!command) {
        throw new Error(`${fileLabel} localClis[${index}] (${cli.key}) 不是已知 ACP CLI，请填写 command`)
      }
      if (cli.enabled === false) {
        disabledCount += 1
        continue
      }
      const label = cli.label ?? known?.label
      const extraEnv = cli.extraEnv ?? known?.extraEnv
      acpClis.push({
        ...(known ?? { cliKey: cli.key }),
        cliKey: cli.key,
        command,
        args: cli.args ?? known?.args ?? [],
        ...(extraEnv ? { extraEnv } : {}),
        ...(label ? { label } : {}),
        verified: cli.verified ?? known?.verified ?? false,
      })
    } else if (protocol === "pi-rpc") {
      if (cli.enabled === false) {
        disabledCount += 1
        continue
      }
      const command = cli.command ?? "pi"
      piRpcClis.push({
        cliKey: cli.key,
        command,
        args: cli.args ?? ["--mode", "rpc", "--no-tools"],
        extraEnv: cli.extraEnv ?? ["PI_CODING_AGENT_DIR"],
        label: cli.label ?? (cli.key === "pi" ? "Pi CLI（本机 RPC）" : `${cli.key}（本机 RPC）`),
        verified: cli.verified ?? true,
      })
    } else {
      if (cli.enabled === false) {
        disabledCount += 1
        continue
      }
      const known = KNOWN_JSONL_CLIS[cli.key]
      const command =
        cli.command ??
        known?.command ??
        (protocol === "codex-jsonl" ? "codex" : protocol === "gemini-jsonl" ? "gemini" : "claude")
      const defaultExtraEnv =
        known?.extraEnv ??
        (protocol === "codex-jsonl"
          ? ["CODEX_HOME"]
          : protocol === "gemini-jsonl"
            ? ["GEMINI_DIR", "GOOGLE_CLOUD_PROJECT"]
            : ["CLAUDE_CONFIG_DIR"])
      const defaultLabel =
        known?.label ??
        (protocol === "codex-jsonl"
          ? `${cli.key}（本机原生 Codex）`
          : protocol === "gemini-jsonl"
            ? `${cli.key}（本机原生 Gemini）`
            : `${cli.key}（本机原生 Claude）`)
      cliJsonlClis.push({
        ...(known ?? {}),
        cliKey: cli.key,
        protocol,
        command,
        ...(cli.args ? { args: cli.args } : {}),
        extraEnv: cli.extraEnv ?? defaultExtraEnv,
        label: cli.label ?? defaultLabel,
        verified: cli.verified ?? true,
      })
    }
  }

  return {
    profiles,
    acpClis,
    piRpcClis,
    cliJsonlClis,
    disabledCount,
    defaults: {
      ...(data.defaults?.generator ? { generator: data.defaults.generator } : {}),
      ...(data.defaults?.evaluator ? { evaluator: data.defaults.evaluator } : {}),
    },
  }
}

/**
 * Loads declarative JSON runtimes (`configPath` / `SENSE_RUNTIMES_FILE` / `workers/agent/runtimes.local.json`)
 * and merges with `SENSE_API_RUNTIMES`, `SENSE_ACP_CLIS`, and `SENSE_PI_RPC_ENABLED` env overrides (env > file).
 */
export function loadNodeRuntimeConfig(options: LoadNodeRuntimeConfigOptions = {}): LoadedNodeRuntimeConfig {
  const env = options.env ?? process.env
  const exists = options.exists ?? existsSync
  const readFile = options.readFile ?? ((p: string) => readFileSync(p, "utf8"))

  const explicitPath = options.configPath?.trim() || env.SENSE_RUNTIMES_FILE?.trim() || undefined
  const defaultPath = options.defaultConfigPath ?? DEFAULT_RUNTIMES_CONFIG_PATH

  let configFile: string | null = null
  if (explicitPath) {
    const resolved = path.resolve(explicitPath)
    if (!exists(resolved)) {
      throw new Error(`找不到指定的运行时配置文件：${resolved}`)
    }
    configFile = resolved
  } else if (exists(defaultPath)) {
    configFile = defaultPath
  }

  const fileResult: ParsedRuntimeConfigFile = configFile
    ? parseRuntimeConfigJson(readFile(configFile), { env, filePath: configFile })
    : { profiles: [], acpClis: [], piRpcClis: [], cliJsonlClis: [], disabledCount: 0, defaults: {} }

  const envProfiles = readApiRuntimeProfiles(env)
  const envRuntimeIds = new Set(envProfiles.map((p) => p.runtimeId))
  const envProfileNames = new Set(envProfiles.map((p) => p.profile))
  const keptFileProfiles = fileResult.profiles.filter(
    (p) => !envRuntimeIds.has(p.runtimeId) && !envProfileNames.has(p.profile),
  )

  const envAcpClis = readAcpCliSpecs(env)
  const envAcpKeys = new Set(envAcpClis.map((c) => c.cliKey))
  const acpClis = [...fileResult.acpClis.filter((c) => !envAcpKeys.has(c.cliKey)), ...envAcpClis]

  const envPiRpcClis = readPiRpcSpecs(env)
  const envPiRpcKeys = new Set(envPiRpcClis.map((c) => c.cliKey))
  const piRpcClis = [...fileResult.piRpcClis.filter((c) => !envPiRpcKeys.has(c.cliKey)), ...envPiRpcClis]

  const envCliJsonlClis = readCliJsonlSpecs(env)
  const envCliJsonlKeys = new Set(envCliJsonlClis.map((c) => c.cliKey))
  const cliJsonlClis = [
    ...fileResult.cliJsonlClis.filter((c) => !envCliJsonlKeys.has(c.cliKey) && !envAcpKeys.has(c.cliKey)),
    ...envCliJsonlClis,
  ]

  return {
    profiles: [...keptFileProfiles, ...envProfiles],
    acpClis,
    piRpcClis,
    cliJsonlClis,
    disabledCount: fileResult.disabledCount,
    defaults: fileResult.defaults,
    sources: {
      configFile,
      envProfiles: envProfiles.map((p) => p.profile),
      envLocalClis: [
        ...envAcpClis.map((c) => `acp:${c.cliKey}`),
        ...envPiRpcClis.map((c) => `exec:${c.cliKey}`),
        ...envCliJsonlClis.map((c) => `exec:${c.cliKey}`),
      ],
    },
  }
}

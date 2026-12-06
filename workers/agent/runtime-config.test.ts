import { describe, expect, it } from "vitest"

import { resolveQueueLlmClient } from "./config"
import { CliLlmClient } from "./drivers/cli-driver"
import { CloudLlmClient } from "./drivers/cloud-llm"
import { PiCloudDriver } from "./drivers/pi-cloud"
import { loadNodeRuntimeConfig, parseRuntimeConfigJson } from "./runtime-config"
import { RuntimeRegistry } from "./runtime-registry"

const FAKE_QWEN_KEY = "sk-fake-qwen-0000000000000000"
const FAKE_DS_KEY = "sk-fake-deepseek-11111111111111"
const FAKE_XAI_KEY = "xai-fake-grok-2222222222222222"

const SAMPLE_JSON = JSON.stringify({
  version: 1,
  defaults: {
    generator: "qwen_flash",
    evaluator: "deepseek_chat",
  },
  providers: {
    qwen: {
      apiKey: "${QWEN_KEY}",
      baseUrl: "${QWEN_BASE_URL}",
    },
    deepseek: {
      apiKeyEnv: "DS_KEY",
    },
    minimax: {
      apiKey: "${MINIMAX_KEY}",
      enabled: false,
    },
  },
  runtimes: [
    {
      profile: "qwen_flash",
      provider: "qwen",
      model: "qwen3.8-flash",
      label: "通义千问 3.8 Flash",
      reasoning: true,
      contextWindow: 131072,
      maxOutputTokens: 8192,
      compat: { supportsReasoningEffort: true },
    },
    {
      profile: "deepseek_chat",
      provider: "deepseek",
      model: "deepseek-chat",
      pricing: { inputCentsPer1k: 0.2, outputCentsPer1k: 0.8 },
    },
    {
      profile: "grok_4",
      provider: "xai",
      model: "grok-4",
      apiKey: "${XAI_KEY}",
      reasoning: true,
    },
    {
      profile: "glm4_plus",
      provider: "zhipu",
      model: "glm-4-plus",
    },
    {
      profile: "minimax_disabled_by_provider",
      provider: "minimax",
      model: "MiniMax-Text-01",
    },
    {
      profile: "kimi_disabled",
      provider: "kimi",
      model: "kimi-k2",
      enabled: false,
    },
  ],
})

describe("parseRuntimeConfigJson", () => {
  it("resolves ${ENV_VAR}, apiKeyEnv, provider fallback, baseUrl fallback, pricing, compat and disabled entries", () => {
    const parsed = parseRuntimeConfigJson(SAMPLE_JSON, {
      env: {
        QWEN_KEY: FAKE_QWEN_KEY,
        DS_KEY: FAKE_DS_KEY,
        SENSE_PROVIDER_ZHIPU_API_KEY: "sk-fake-zhipu-333333333333",
      },
      filePath: "runtimes.local.json",
    })

    expect(parsed.disabledCount).toBe(2)
    expect(parsed.defaults).toEqual({ generator: "qwen_flash", evaluator: "deepseek_chat" })
    expect(parsed.profiles.map((p) => p.profile)).toEqual(["qwen_flash", "deepseek_chat", "grok_4", "glm4_plus"])

    const [qwen, ds, grok, zhipu] = parsed.profiles
    expect(qwen).toMatchObject({
      runtimeId: "api:qwen:qwen3.8-flash",
      provider: "qwen",
      apiKey: FAKE_QWEN_KEY,
      // QWEN_BASE_URL is unset so it falls back to provider defaultBaseUrl.
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      reasoning: true,
      contextWindow: 131_072,
      maxOutputTokens: 8192,
      compat: { supportsReasoningEffort: true },
      status: "ready",
      source: "file",
    })
    expect(ds).toMatchObject({
      apiKey: FAKE_DS_KEY,
      pricing: { inputCentsPer1k: 0.2, outputCentsPer1k: 0.8 },
      status: "ready",
    })
    expect(grok).toMatchObject({
      runtimeId: "api:xai:grok-4",
      baseUrl: "https://api.x.ai/v1",
      apiKey: "",
      status: "unavailable",
    })
    expect(zhipu).toMatchObject({
      runtimeId: "api:zhipu:glm-4-plus",
      apiKey: "sk-fake-zhipu-333333333333",
      status: "ready",
    })

    // RuntimeRegistry exposes findProfile and forwards compat to PiCloudDriver; catalog omits compat/source/keys.
    const registry = new RuntimeRegistry(parsed.profiles)
    expect(registry.findProfile("qwen_flash")?.runtimeId).toBe("api:qwen:qwen3.8-flash")
    expect(registry.findProfile("api:deepseek:deepseek-chat")?.profile).toBe("deepseek_chat")
    const driver = registry.createDriver("api:qwen:qwen3.8-flash") as PiCloudDriver
    expect(driver.model.compat).toMatchObject({ thinkingFormat: "qwen", supportsReasoningEffort: true })
    const catalog = registry.buildCatalog()
    expect(JSON.stringify(catalog)).not.toContain(FAKE_QWEN_KEY)
    expect(catalog.runtimes.find((r) => r.id === "api:xai:grok-4")?.status).toBe("unavailable")
  })

  it("rejects plaintext apiKey values, invalid baseUrl credentials, partial placeholders and duplicates", () => {
    const base = { version: 1, runtimes: [{ profile: "a", provider: "qwen", model: "qwen-plus" }] }

    expect(() =>
      parseRuntimeConfigJson(JSON.stringify({ ...base, runtimes: [{ ...base.runtimes[0], apiKey: "sk-plaintext-secret" }] })),
    ).toThrow(/明文密钥/)

    expect(() =>
      parseRuntimeConfigJson(JSON.stringify({ ...base, providers: { qwen: { apiKey: "" } } })),
    ).toThrow(/明文密钥/)

    expect(() =>
      parseRuntimeConfigJson(JSON.stringify({ ...base, runtimes: [{ ...base.runtimes[0], baseUrl: "https://u:p@example.com/v1" }] })),
    ).toThrow(/账号密码/)

    expect(() =>
      parseRuntimeConfigJson(JSON.stringify({ ...base, runtimes: [{ ...base.runtimes[0], baseUrl: "https://${HOST}/v1" }] })),
    ).toThrow(/ENV_VAR/)

    expect(() =>
      parseRuntimeConfigJson(
        JSON.stringify({
          version: 1,
          runtimes: [
            { profile: "dup", provider: "qwen", model: "m1" },
            { profile: "dup", provider: "qwen", model: "m2" },
          ],
        }),
      ),
    ).toThrow(/重复的 profile/)

    expect(() =>
      parseRuntimeConfigJson(
        JSON.stringify({
          version: 1,
          runtimes: [
            { profile: "p1", provider: "qwen", model: "qwen-max" },
            { profile: "p2", provider: "qwen", model: "Qwen-Max" },
          ],
        }),
      ),
    ).toThrow(/重复的运行时/)
  })
})

describe("loadNodeRuntimeConfig", () => {
  it("fails fast when SENSE_RUNTIMES_FILE points to a missing file and falls back to env when default is absent", () => {
    expect(() =>
      loadNodeRuntimeConfig({
        env: { SENSE_RUNTIMES_FILE: "/nonexistent/runtimes.json" },
        exists: () => false,
      }),
    ).toThrow(/找不到指定的运行时配置文件/)

    const envOnly = loadNodeRuntimeConfig({
      env: {
        SENSE_API_RUNTIMES: "ds",
        SENSE_RUNTIME_DS_PROVIDER: "deepseek",
        SENSE_RUNTIME_DS_MODEL: "deepseek-chat",
        SENSE_RUNTIME_DS_API_KEY: FAKE_DS_KEY,
      },
      exists: () => false,
    })
    expect(envOnly.sources.configFile).toBeNull()
    expect(envOnly.profiles).toHaveLength(1)
    expect(envOnly.profiles[0]).toMatchObject({ profile: "ds", source: "env" })
  })

  it("lets SENSE_API_RUNTIMES env profiles override file profiles with the same runtimeId or profile", () => {
    const files = new Map<string, string>([
      [
        "/cfg/runtimes.local.json",
        JSON.stringify({
          version: 1,
          defaults: { generator: "qwen_flash", evaluator: "deepseek_chat" },
          runtimes: [
            { profile: "qwen_flash", provider: "qwen", model: "qwen3.8-flash", apiKey: "${QWEN_KEY}" },
            { profile: "deepseek_chat", provider: "deepseek", model: "deepseek-chat", apiKey: "${DS_KEY}" },
          ],
        }),
      ],
    ])
    const loaded = loadNodeRuntimeConfig({
      env: {
        QWEN_KEY: FAKE_QWEN_KEY,
        DS_KEY: FAKE_DS_KEY,
        SENSE_API_RUNTIMES: "qwen_override,grok_env",
        SENSE_RUNTIME_QWEN_OVERRIDE_PROVIDER: "qwen",
        SENSE_RUNTIME_QWEN_OVERRIDE_MODEL: "qwen3.8-flash",
        SENSE_RUNTIME_QWEN_OVERRIDE_API_KEY: FAKE_QWEN_KEY,
        SENSE_RUNTIME_QWEN_OVERRIDE_LABEL: "Env Override Qwen",
        SENSE_RUNTIME_GROK_ENV_PROVIDER: "xai",
        SENSE_RUNTIME_GROK_ENV_MODEL: "grok-4",
        SENSE_RUNTIME_GROK_ENV_API_KEY: FAKE_XAI_KEY,
      },
      defaultConfigPath: "/cfg/runtimes.local.json",
      exists: (p) => files.has(p),
      readFile: (p) => files.get(p) ?? "",
    })

    expect(loaded.sources.configFile).toBe("/cfg/runtimes.local.json")
    expect(loaded.sources.envProfiles).toEqual(["qwen_override", "grok_env"])
    expect(loaded.profiles.map((p) => ({ profile: p.profile, label: p.label, source: p.source }))).toEqual([
      { profile: "deepseek_chat", label: "DeepSeek (深度求索) · deepseek-chat", source: "file" },
      { profile: "qwen_override", label: "Env Override Qwen", source: "env" },
      { profile: "grok_env", label: "xAI (Grok) · grok-4", source: "env" },
    ])
  })
})

describe("resolveQueueLlmClient", () => {
  const profiles = parseRuntimeConfigJson(SAMPLE_JSON, {
    env: { QWEN_KEY: FAKE_QWEN_KEY, DS_KEY: FAKE_DS_KEY },
  }).profiles
  const registry = new RuntimeRegistry(profiles)

  it("follows precedence: <PREFIX>_RUNTIME > legacy <PREFIX>_* env > defaults > null", () => {
    // 1. <PREFIX>_RUNTIME wins over both legacy env and defaults
    const byRuntime = resolveQueueLlmClient("SENSE_LLM", {
      env: {
        SENSE_LLM_RUNTIME: "deepseek_chat",
        SENSE_LLM_PROVIDER: "qwen",
        SENSE_LLM_API_KEY: FAKE_QWEN_KEY,
      },
      registry,
      defaultProfile: "qwen_flash",
    })
    expect(byRuntime.client).toBeInstanceOf(CloudLlmClient)
    expect(byRuntime.client?.model).toBe("deepseek-chat")
    expect(byRuntime.source).toContain("runtime:deepseek_chat")

    // 2. Legacy env wins over defaults (and supports cli driver)
    const byLegacyCli = resolveQueueLlmClient("SENSE_LLM", {
      env: { SENSE_LLM_DRIVER: "cli", SENSE_LLM_CLI: "codex-cli" },
      registry,
      defaultProfile: "qwen_flash",
    })
    expect(byLegacyCli.client).toBeInstanceOf(CliLlmClient)
    expect(byLegacyCli.source).toContain("env:SENSE_LLM")

    // 3. Falls back to JSON defaults when legacy env is empty/absent
    const byDefault = resolveQueueLlmClient("SENSE_LLM", {
      env: { SENSE_LLM_INPUT_CENTS_PER_1K: "" },
      registry,
      defaultProfile: "qwen_flash",
    })
    expect(byDefault.client?.model).toBe("qwen3.8-flash")
    expect(byDefault.source).toContain("default:qwen_flash")

    // 4. Returns null when nothing is set
    expect(resolveQueueLlmClient("SENSE_LLM", { env: {}, registry })).toEqual({ client: null, source: null })
  })

  it("warns and falls back when evaluator default lacks key, and fails fast on unknown or unavailable generator", () => {
    const evalWarn = resolveQueueLlmClient("SENSE_EVAL_LLM", {
      env: {},
      registry,
      defaultProfile: "grok_4",
      allowUnavailableDefault: true,
    })
    expect(evalWarn.client).toBeNull()
    expect(evalWarn.warning).toContain("缺少 API Key")

    expect(() =>
      resolveQueueLlmClient("SENSE_LLM", { env: {}, registry, defaultProfile: "grok_4" }),
    ).toThrow(/缺少 API Key/)

    expect(() =>
      resolveQueueLlmClient("SENSE_LLM", { env: {}, registry, defaultProfile: "typo_profile" }),
    ).toThrow(/未在运行时目录中找到/)

    expect(() =>
      resolveQueueLlmClient("SENSE_LLM", { env: { SENSE_LLM_RUNTIME: "grok_4" }, registry }),
    ).toThrow(/缺少 API Key/)
  })
})

describe("localClis configuration and env override", () => {
  it("parses localClis for ACP and Pi RPC and merges with SENSE_ACP_CLIS / SENSE_PI_RPC_ENABLED", () => {
    const files = new Map<string, string>([
      [
        "/cfg/runtimes.local.json",
        JSON.stringify({
          version: 1,
          runtimes: [],
          localClis: [
            { key: "agy", protocol: "acp", enabled: true },
            { key: "opencode", protocol: "acp", enabled: false },
            { key: "pi", protocol: "pi-rpc", args: ["--mode", "rpc", "--no-tools"], enabled: true },
          ],
        }),
      ],
    ])

    const loaded = loadNodeRuntimeConfig({
      env: {
        SENSE_ACP_CLIS: "grok",
      },
      defaultConfigPath: "/cfg/runtimes.local.json",
      exists: (p) => files.has(p),
      readFile: (p) => files.get(p) ?? "",
    })

    expect(loaded.disabledCount).toBe(1)
    expect(loaded.acpClis.map((c) => ({ key: c.cliKey, cmd: c.command, verified: c.verified }))).toEqual([
      { key: "agy", cmd: "agy", verified: true },
      { key: "grok", cmd: "grok", verified: true },
    ])
    expect(loaded.piRpcClis).toMatchObject([
      { cliKey: "pi", command: "pi", args: ["--mode", "rpc", "--no-tools"], verified: true },
    ])
    expect(loaded.sources.envLocalClis).toEqual(["acp:grok"])
  })

  it("reuses SENSE_LLM_* / SENSE_EVAL_LLM_* API key and baseUrl when provider key matches", () => {
    const parsed = parseRuntimeConfigJson(
      JSON.stringify({
        version: 1,
        providers: {
          deepseek: { apiKey: "${SENSE_PROVIDER_DEEPSEEK_API_KEY}" },
        },
        runtimes: [
          { profile: "deepseek_chat", provider: "deepseek", model: "deepseek-chat" },
          { profile: "deepseek_reasoner", provider: "deepseek", model: "deepseek-reasoner", reasoning: true },
        ],
      }),
      {
        env: {
          SENSE_EVAL_LLM_DRIVER: "cloud",
          SENSE_EVAL_LLM_PROVIDER: "deepseek",
          SENSE_EVAL_LLM_API_KEY: FAKE_DS_KEY,
          SENSE_EVAL_LLM_BASE_URL: "https://api.deepseek.com",
        },
      },
    )

    expect(parsed.profiles).toHaveLength(2)
    expect(parsed.profiles[0]).toMatchObject({
      profile: "deepseek_chat",
      apiKey: FAKE_DS_KEY,
      baseUrl: "https://api.deepseek.com",
      status: "ready",
    })
    expect(parsed.profiles[1]).toMatchObject({
      profile: "deepseek_reasoner",
      apiKey: FAKE_DS_KEY,
      status: "ready",
    })
  })
})

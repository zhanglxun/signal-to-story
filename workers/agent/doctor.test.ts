import { describe, expect, it } from "vitest"

import { formatDoctorReport, runNodeDoctor } from "./doctor"

const FAKE_TOKEN = "stn_" + "a1b2c3d4".repeat(8)
const FAKE_QWEN_KEY = "sk-fake-qwen-secret-99999999"
const FAKE_DS_KEY = "sk-fake-deepseek-secret-88888888"
const FAKE_SERVICE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake-service-role-secret"
const FAKE_UUID = "15693bf4-5380-4497-80b9-bc4eda1d9b21"

const SAMPLE_CONFIG = JSON.stringify({
  version: 1,
  defaults: { generator: "qwen_flash", evaluator: "deepseek_chat" },
  runtimes: [
    { profile: "qwen_flash", provider: "qwen", model: "qwen3.8-flash", apiKey: "${QWEN_KEY}", reasoning: true },
    { profile: "deepseek_chat", provider: "deepseek", model: "deepseek-chat", apiKey: "${DS_KEY}" },
    { profile: "grok_disabled", provider: "xai", model: "grok-4", enabled: false },
  ],
})

const baseEnv = (): NodeJS.ProcessEnv => ({
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fake",
  SENSE_NODE_TOKEN: FAKE_TOKEN,
  SENSE_HTTP_PORT: "8787",
  SENSE_NODE_ID: FAKE_UUID,
  SENSE_HTTP_ALLOWED_ORIGINS: "https://story.susense.cn",
  QWEN_KEY: FAKE_QWEN_KEY,
  DS_KEY: FAKE_DS_KEY,
})

describe("runNodeDoctor", () => {
  it("passes with JSON + env config, emits zero secrets, and warns on service_role", async () => {
    const report = await runNodeDoctor({
      env: { ...baseEnv(), SUPABASE_SERVICE_ROLE_KEY: FAKE_SERVICE_KEY },
      defaultConfigPath: "/virtual/runtimes.local.json",
      exists: (p) => p === "/virtual/runtimes.local.json",
      readFile: () => SAMPLE_CONFIG,
    })

    expect(report.ok).toBe(true)
    expect(report.disabledCount).toBe(1)
    expect(report.runtimes.map((r) => ({ profile: r.profile, compat: r.thinkingFormat, status: r.status }))).toEqual([
      { profile: "qwen_flash", compat: "qwen", status: "ready" },
      { profile: "deepseek_chat", compat: "deepseek", status: "ready" },
    ])
    expect(report.checks.find((c) => c.name === "core.service_role_guard")?.status).toBe("warn")
    expect(report.checks.find((c) => c.name === "queue.generator")).toMatchObject({ status: "ok", detail: expect.stringContaining("qwen_flash") })
    expect(report.checks.find((c) => c.name === "queue.evaluator")).toMatchObject({ status: "ok", detail: expect.stringContaining("deepseek_chat") })

    const serialized = JSON.stringify(report) + "\n" + formatDoctorReport(report)
    for (const secret of [FAKE_TOKEN, FAKE_QWEN_KEY, FAKE_DS_KEY, FAKE_SERVICE_KEY, "sk-fake", "stn_a1b2"]) {
      expect(serialized).not.toContain(secret)
    }
  })

  it("reports missing keys as unavailable/warn and fails on plaintext apiKey in JSON", async () => {
    const missingKeyReport = await runNodeDoctor({
      env: {
        ...baseEnv(),
        DS_KEY: "",
      },
      defaultConfigPath: "/virtual/runtimes.local.json",
      exists: (p) => p === "/virtual/runtimes.local.json",
      readFile: () => SAMPLE_CONFIG,
    })
    expect(missingKeyReport.ok).toBe(true)
    expect(missingKeyReport.checks.find((c) => c.name === "runtimes.catalog")?.status).toBe("warn")
    expect(missingKeyReport.checks.find((c) => c.name === "queue.evaluator")?.status).toBe("warn")

    const badJsonReport = await runNodeDoctor({
      env: baseEnv(),
      defaultConfigPath: "/virtual/runtimes.local.json",
      exists: (p) => p === "/virtual/runtimes.local.json",
      readFile: () =>
        JSON.stringify({
          version: 1,
          runtimes: [{ profile: "bad", provider: "qwen", model: "qwen3.8-flash", apiKey: "sk-plaintext-leak-123456" }],
        }),
    })
    expect(badJsonReport.ok).toBe(false)
    expect(badJsonReport.checks.find((c) => c.name === "runtimes.config")?.status).toBe("fail")
    expect(JSON.stringify(badJsonReport)).not.toContain("sk-plaintext-leak-123456")
  })

  it("runs --probe against /v1/health and deduplicated /models endpoints", async () => {
    const calls: string[] = []
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input)
      calls.push(url)
      if (url === "http://127.0.0.1:8787/v1/health") {
        return new Response(JSON.stringify({ protocol_version: 1, node_id: FAKE_UUID }), { status: 200 })
      }
      if (url === "https://dashscope.aliyuncs.com/compatible-mode/v1/models") {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      if (url === "https://api.deepseek.com/v1/models") {
        return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })
      }
      throw new Error(`unexpected url ${url}`)
    }

    const report = await runNodeDoctor({
      env: baseEnv(),
      probe: true,
      fetchImpl: fakeFetch,
      defaultConfigPath: "/virtual/runtimes.local.json",
      exists: (p) => p === "/virtual/runtimes.local.json",
      readFile: () =>
        JSON.stringify({
          version: 1,
          defaults: { generator: "qwen_flash", evaluator: "deepseek_chat" },
          runtimes: [
            { profile: "qwen_flash", provider: "qwen", model: "qwen3.8-flash", apiKey: "${QWEN_KEY}" },
            // Second qwen model shares same baseUrl + apiKey and should be deduplicated
            { profile: "qwen_max", provider: "qwen", model: "qwen3.7-max", apiKey: "${QWEN_KEY}" },
            { profile: "deepseek_chat", provider: "deepseek", model: "deepseek-chat", apiKey: "${DS_KEY}" },
          ],
        }),
    })

    expect(calls).toEqual([
      "http://127.0.0.1:8787/v1/health",
      "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
      "https://api.deepseek.com/v1/models",
    ])
    expect(report.ok).toBe(false)
    expect(report.checks.find((c) => c.name === "probe.http_health")?.status).toBe("ok")
    expect(report.checks.find((c) => c.name === "probe.api.qwen_flash")?.status).toBe("ok")
    expect(report.checks.find((c) => c.name === "probe.api.deepseek_chat")?.status).toBe("fail")

    // Verify 404 on /models produces warn (not fail), and network error produces fail.
    const warnProbe = await runNodeDoctor({
      env: baseEnv(),
      probe: true,
      defaultConfigPath: "/virtual/runtimes.local.json",
      exists: (p) => p === "/virtual/runtimes.local.json",
      readFile: () =>
        JSON.stringify({
          version: 1,
          defaults: { generator: "qwen_flash", evaluator: "qwen_flash" },
          runtimes: [{ profile: "qwen_flash", provider: "qwen", model: "qwen3.8-flash", apiKey: "${QWEN_KEY}" }],
        }),
      fetchImpl: async (input) => {
        if (String(input).endsWith("/v1/health")) throw new Error("ECONNREFUSED")
        return new Response("Not Found", { status: 404 })
      },
    })
    expect(warnProbe.ok).toBe(true)
    expect(warnProbe.checks.find((c) => c.name === "probe.http_health")?.status).toBe("warn")
    expect(warnProbe.checks.find((c) => c.name === "probe.api.qwen_flash")?.status).toBe("warn")
  })

  it("checks localClis executables and runs local CLI handshake probes under --probe", async () => {
    const probed: string[] = []
    const report = await runNodeDoctor({
      env: baseEnv(),
      probe: true,
      defaultConfigPath: "/virtual/runtimes.local.json",
      exists: (p) => p === "/virtual/runtimes.local.json",
      readFile: () =>
        JSON.stringify({
          version: 1,
          defaults: { generator: "qwen_flash", evaluator: "deepseek_chat" },
          runtimes: [
            { profile: "qwen_flash", provider: "qwen", model: "qwen3.8-flash", apiKey: "${QWEN_KEY}" },
            { profile: "deepseek_chat", provider: "deepseek", model: "deepseek-chat", apiKey: "${DS_KEY}" },
          ],
          localClis: [
            { key: "agy", protocol: "acp", enabled: true },
            { key: "pi", protocol: "pi-rpc", enabled: true },
          ],
        }),
      fetchImpl: async () => new Response(JSON.stringify({ protocol_version: 1, node_id: FAKE_UUID }), { status: 200 }),
      commandExists: (cmd) => cmd === "agy" || cmd === "pi",
      probeLocalCli: async (target) => {
        probed.push(`${target.kind}:${target.spec.cliKey}`)
        return { status: "ok", detail: `${target.kind}:${target.spec.cliKey} handshake ok` }
      },
    })

    expect(report.ok).toBe(true)
    expect(probed).toEqual(["acp:agy", "pi-rpc:pi"])
    expect(report.checks.find((c) => c.name === "local_clis")?.status).toBe("ok")
    expect(report.checks.find((c) => c.name === "probe.cli.acp.agy")?.status).toBe("ok")
    expect(report.checks.find((c) => c.name === "probe.cli.exec.pi")?.status).toBe("ok")
  })
})

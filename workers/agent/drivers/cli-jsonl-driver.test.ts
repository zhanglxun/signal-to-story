import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"

import type { TurnHost, TurnInput } from "../loop/chat/driver"
import type { DriverEvent } from "../loop/chat/events"
import {
  CLI_JSONL_ERROR_CODES,
  CliJsonlRegistry,
  CliJsonlSessionDriver,
  type CliJsonlSpec,
} from "./cli-jsonl-driver"

const FAKE_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "testing/fake-cli-jsonl.js")

const tempRoots: string[] = []
function makeTempRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "cli-jsonl-test-"))
  tempRoots.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempRoots.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeHost() {
  const events: DriverEvent[] = []
  const host: TurnHost = {
    emit: (e) => events.push(e),
    beforeModelCall: () => ({ ok: true }),
    executeTool: async () => ({ ok: true, output: "", outputSummary: "" }),
    requestPermission: async () => "deny",
  }
  return { events, host }
}

function makeTurnInput(overrides: Partial<TurnInput> = {}): TurnInput {
  return {
    sessionId: "sess-1",
    runtimeId: "exec:codex",
    messages: [
      { role: "system", content: "系统说明" },
      { role: "user", content: "你好 Codex" },
    ],
    turn: { userText: "第二轮问题", references: [] },
    tools: [],
    thinkingEffort: "medium",
    maxOutputTokens: 2048,
    execSession: null,
    ...overrides,
  }
}

describe("CliJsonlSessionDriver", () => {
  it("streams codex-jsonl incremental deltas without duplication, isolates secrets, and resumes thread_id", async () => {
    const spec: CliJsonlSpec = {
      cliKey: "codex",
      protocol: "codex-jsonl",
      command: process.execPath,
      args: [FAKE_SCRIPT],
      extraEnv: ["FAKE_CLI_MODE"],
      defaultEnv: { FAKE_CLI_MODE: "codex" },
      verified: true,
    }
    const registry = new CliJsonlRegistry({
      nodeId: "node-1",
      clis: [spec],
      baseEnv: {
        ...process.env,
        SENSE_NODE_TOKEN: "stn_0000000000000000000000000000000000000000000000000000000000000000",
        SUPABASE_SERVICE_ROLE_KEY: "secret-service-role",
      },
      tempRoot: makeTempRoot(),
    })
    const driver = new CliJsonlSessionDriver({ registry, cliKey: "codex" })

    // Turn 1 (fresh)
    const h1 = makeHost()
    const out1 = await driver.runTurn(makeTurnInput(), h1.host, new AbortController().signal)
    expect(out1.status).toBe("completed")
    expect(out1.execSession).toEqual({
      driver: "cli-jsonl",
      protocol: "codex-jsonl",
      node_id: "node-1",
      cli_key: "codex",
      session_id: "0199a213-81c0-7800-8aa1-bbab2a035a53",
    })
    const reasoning1 = h1.events
      .filter((e) => e.type === "reasoning_delta")
      .map((e) => (e as { delta: string }).delta)
      .join("")
    const text1 = h1.events
      .filter((e) => e.type === "text_delta")
      .map((e) => (e as { delta: string }).delta)
      .join("")
    expect(reasoning1).toBe("先分析问题")
    expect(text1).not.toContain("LEAK")
    expect(text1.startsWith("首轮：")).toBe(true)
    expect(h1.events.some((e) => e.type === "usage")).toBe(true)

    // Turn 2 (resumed with default codex args shape check via parseCliJsonlExecSession)
    const specResume: CliJsonlSpec = {
      ...spec,
      args: [FAKE_SCRIPT, "exec", "resume", "0199a213-81c0-7800-8aa1-bbab2a035a53", "-"],
    }
    const reg2 = new CliJsonlRegistry({ nodeId: "node-1", clis: [specResume], tempRoot: makeTempRoot() })
    const driver2 = new CliJsonlSessionDriver({ registry: reg2, cliKey: "codex" })
    const h2 = makeHost()
    const out2 = await driver2.runTurn(
      makeTurnInput({ execSession: out1.execSession ?? null }),
      h2.host,
      new AbortController().signal,
    )
    expect(out2.status).toBe("completed")
    const text2 = h2.events
      .filter((e) => e.type === "text_delta")
      .map((e) => (e as { delta: string }).delta)
      .join("")
    expect(text2).toBe("续接：第二轮问题")
  })

  it("streams claude-jsonl partial deltas, resumes --resume <session_id>, and surfaces auth_required cleanly", async () => {
    const claudeSpec: CliJsonlSpec = {
      cliKey: "claude",
      protocol: "claude-jsonl",
      command: process.execPath,
      args: [FAKE_SCRIPT],
      extraEnv: ["FAKE_CLI_MODE"],
      defaultEnv: { FAKE_CLI_MODE: "claude" },
      verified: true,
    }
    const registry = new CliJsonlRegistry({
      nodeId: "node-1",
      clis: [claudeSpec],
      baseEnv: process.env,
      tempRoot: makeTempRoot(),
    })
    const driver = new CliJsonlSessionDriver({ registry, cliKey: "claude" })

    const h1 = makeHost()
    const out1 = await driver.runTurn(makeTurnInput(), h1.host, new AbortController().signal)
    expect(out1.status).toBe("completed")
    expect(out1.execSession).toMatchObject({
      driver: "cli-jsonl",
      protocol: "claude-jsonl",
      session_id: "cc-session-001",
    })
    const text1 = h1.events
      .filter((e) => e.type === "text_delta")
      .map((e) => (e as { delta: string }).delta)
      .join("")
    expect(text1.startsWith("Claude首：")).toBe(true)

    // Resumed turn appends `--resume cc-session-001`
    const h2 = makeHost()
    const out2 = await driver.runTurn(
      makeTurnInput({ execSession: out1.execSession ?? null }),
      h2.host,
      new AbortController().signal,
    )
    expect(out2.status).toBe("completed")
    const text2 = h2.events
      .filter((e) => e.type === "text_delta")
      .map((e) => (e as { delta: string }).delta)
      .join("")
    expect(text2).toBe("Claude续：第二轮问题")

    // Auth error hint
    const unauthSpec: CliJsonlSpec = {
      ...claudeSpec,
      defaultEnv: { FAKE_CLI_MODE: "auth_error" },
    }
    const regAuth = new CliJsonlRegistry({ nodeId: "node-1", clis: [unauthSpec], tempRoot: makeTempRoot() })
    const driverAuth = new CliJsonlSessionDriver({ registry: regAuth, cliKey: "claude" })
    const outAuth = await driverAuth.runTurn(makeTurnInput(), makeHost().host, new AbortController().signal)
    expect(outAuth).toMatchObject({
      status: "error",
      error: {
        code: CLI_JSONL_ERROR_CODES.authRequired,
        retryable: false,
      },
    })
    expect(outAuth.error?.message).toContain("claude auth login")
  })

  it("cancels cleanly when AbortSignal fires mid-turn", async () => {
    const hangSpec: CliJsonlSpec = {
      cliKey: "codex",
      protocol: "codex-jsonl",
      command: process.execPath,
      args: [FAKE_SCRIPT],
      extraEnv: ["FAKE_CLI_MODE"],
      defaultEnv: { FAKE_CLI_MODE: "hang" },
      verified: true,
    }
    const registry = new CliJsonlRegistry({ nodeId: "node-1", clis: [hangSpec], tempRoot: makeTempRoot() })
    const driver = new CliJsonlSessionDriver({ registry, cliKey: "codex", cancelGraceMs: 200 })
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 80)

    const out = await driver.runTurn(makeTurnInput(), makeHost().host, controller.signal)
    expect(out.status).toBe("cancelled")
  })
})

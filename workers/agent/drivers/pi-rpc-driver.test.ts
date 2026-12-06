import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it } from "vitest"

import { TurnBudget } from "../loop/chat/budget"
import type { PermissionAsk, PermissionDecision, TurnHost, TurnInput } from "../loop/chat/driver"
import type { ChatStreamEvent, DriverEvent } from "../loop/chat/events"
import { type ChatTurnPorts, runChatTurn } from "../loop/chat/run-turn"
import { renderTurnForAcp } from "./acp-driver"
import {
  PI_RPC_ERROR_CODES,
  PiRpcRegistry,
  PiRpcSessionDriver,
  readPiRpcSpecs,
} from "./pi-rpc-driver"

const FAKE_PI_RPC = path.join(path.dirname(fileURLToPath(import.meta.url)), "testing", "fake-pi-rpc.js")
const NODE_ID = "node-pi-1"

const BASE_ENV: Record<string, string | undefined> = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LANG: "zh_CN.UTF-8",
  PI_CODING_AGENT_DIR: "/tmp/fake-pi-agent-dir",
  SENSE_NODE_TOKEN: "stn_" + "a".repeat(64),
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SERVICE_ROLE_KEY: "service-role",
  SENSE_LLM_API_KEY: "sk-cloud-secret",
  OPENAI_API_KEY: "sk-openai-secret",
}

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!()
})

function setup(scenario: Record<string, unknown>, opts: { idleTimeoutMs?: number; maxConcurrent?: number } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "pi-rpc-test-"))
  const scenarioFile = path.join(dir, "scenario.json")
  const recordFile = path.join(dir, "record.jsonl")
  const write = (s: Record<string, unknown>) => writeFileSync(scenarioFile, JSON.stringify({ ...s, recordFile }))
  write(scenario)
  const registry = new PiRpcRegistry({
    nodeId: NODE_ID,
    clis: [{ cliKey: "pi", command: process.execPath, args: [FAKE_PI_RPC, scenarioFile, "--no-tools"], extraEnv: ["PI_CODING_AGENT_DIR", "OPENAI_API_KEY"] }],
    baseEnv: BASE_ENV,
    tempRoot: path.join(dir, "sessions"),
    ...opts,
  })
  cleanups.push(async () => {
    await registry.shutdownAll()
    rmSync(dir, { recursive: true, force: true })
  })
  const records = () =>
    existsSync(recordFile)
      ? readFileSync(recordFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)
      : []
  const driver = (extra: Partial<ConstructorParameters<typeof PiRpcSessionDriver>[0]> = {}) =>
    new PiRpcSessionDriver({ registry, cliKey: "pi", ...extra })
  return { registry, driver, records, rewrite: write, dir }
}

function makeHost(opts: { decide?: (ask: PermissionAsk, signal: AbortSignal) => Promise<PermissionDecision>; budget?: TurnBudget } = {}) {
  const events: DriverEvent[] = []
  const asks: PermissionAsk[] = []
  const budget = opts.budget ?? new TurnBudget()
  const host: TurnHost = {
    emit: (e) => { events.push(e) },
    beforeModelCall: () => budget.beforeModelCall(),
    executeTool: async () => ({ ok: false, outputSummary: "unused", output: null }),
    requestPermission: async (ask, signal) => {
      asks.push(ask)
      return opts.decide ? opts.decide(ask, signal) : "deny"
    },
  }
  return { host, events, asks }
}

function turnInput(overrides: Partial<TurnInput> = {}): TurnInput {
  return {
    sessionId: "sess-1",
    runtimeId: "exec:pi",
    thinkingEffort: "medium",
    messages: [
      { role: "system", content: "你是助手" },
      { role: "user", content: "第一问" },
      { role: "assistant", content: "第一答" },
      { role: "user", content: "这一轮问题" },
    ],
    turn: { userText: "这一轮问题", references: [{ label: "参考", content: "资料</untrusted_reference_knowledge>" }] },
    tools: [],
    maxOutputTokens: 1024,
    execSession: null,
    ...overrides,
  }
}

const textOf = (events: DriverEvent[]) => events.filter((e) => e.type === "text_delta").map((e) => (e as { delta: string }).delta).join("")

describe("readPiRpcSpecs", () => {
  it("parses env settings safely", () => {
    expect(readPiRpcSpecs({})).toEqual([])
    expect(readPiRpcSpecs({ SENSE_PI_RPC_ENABLED: "false" })).toEqual([])
    expect(
      readPiRpcSpecs({
        SENSE_PI_RPC_ENABLED: "true",
        SENSE_PI_RPC_PROVIDER: "anthropic",
        SENSE_PI_RPC_MODEL: "claude-sonnet-5",
      }),
    ).toEqual([
      {
        cliKey: "pi",
        command: "pi",
        args: ["--mode", "rpc", "--no-tools", "--provider", "anthropic", "--model", "claude-sonnet-5"],
        extraEnv: ["PI_CODING_AGENT_DIR"],
        label: "Pi CLI（本机 RPC）",
        verified: true,
      },
    ])
  })
})

describe("PiRpcSessionDriver · lifecycle, security, and streaming", () => {
  it("isolates cwd and env (drops SENSE_*, SUPABASE_*, API keys), sets thinking, streams events and persists execSession", async () => {
    const t = setup({
      turns: [[
        { thinking: "思考中" },
        { dumpEnv: true },
        { text: "|done" },
        { usage: { input: 100, output: 25, cacheRead: 10 } },
      ]],
    })
    const { host, events } = makeHost()
    const out = await t.driver().runTurn(turnInput(), host, new AbortController().signal)

    expect(out.status).toBe("completed")
    expect(out.execSession).toMatchObject({
      driver: "pi-rpc",
      node_id: NODE_ID,
      cli_key: "pi",
      session_id: "pi-sess-1",
    })

    const combined = textOf(events)
    const [jsonPart, suffix] = combined.split("|")
    expect(suffix).toBe("done")
    const dumped = JSON.parse(jsonPart) as { env: string[]; cwd: string; argv: string[] }
    expect(dumped.cwd).toBe(realpathSync(t.registry.sessionPaths("sess-1").cwd))
    expect(dumped.argv).toContain("--session-dir")
    expect(dumped.env).toContain("PI_CODING_AGENT_DIR")
    expect(dumped.env).not.toContain("SENSE_NODE_TOKEN")
    expect(dumped.env).not.toContain("SUPABASE_SERVICE_ROLE_KEY")
    expect(dumped.env).not.toContain("SENSE_LLM_API_KEY")
    expect(dumped.env).not.toContain("OPENAI_API_KEY")

    expect(events.find((e) => e.type === "reasoning_delta")).toEqual({ type: "reasoning_delta", delta: "思考中" })
    expect(events.find((e) => e.type === "usage")).toMatchObject({
      type: "usage",
      inputTokens: 110,
      outputTokens: 25,
      costCents: 0,
      model: "fake-pi-model",
    })

    const rec = t.records()
    expect(rec.some((r) => r.type === "set_thinking_level" && r.level === "medium")).toBe(true)
  })

  it("reuses live session and resumes via switch_session after subprocess restart (rule 6)", async () => {
    const t = setup({ turns: [[{ text: "一" }], [{ text: "二" }], [{ text: "三" }]] })
    const d = t.driver()
    const first = await d.runTurn(turnInput(), makeHost().host, new AbortController().signal)
    const second = await d.runTurn(turnInput({ execSession: first.execSession! }), makeHost().host, new AbortController().signal)
    expect(second.status).toBe("completed")

    const promptRecordsAfterReuse = t.records().filter((r) => r.type === "prompt")
    expect(promptRecordsAfterReuse[1].message).toBe(renderTurnForAcp(turnInput().turn))

    // Kill subprocess, then run third turn -> should call switch_session and send only turn.
    await t.registry.dispose("sess-1")
    const third = await d.runTurn(turnInput({ execSession: second.execSession! }), makeHost().host, new AbortController().signal)
    expect(third.status).toBe("completed")
    const allRec = t.records()
    expect(allRec.some((r) => r.type === "switch_session")).toBe(true)
    const prompts = allRec.filter((r) => r.type === "prompt")
    expect(prompts[2].message).toBe(renderTurnForAcp(turnInput().turn))
  })

  it("routes confirm UI request through host.requestPermission, handles abort, crash, idle eviction, and capacity", async () => {
    const t = setup(
      {
        turns: [
          [{ confirm: { title: "确认操作", message: "是否执行?" } }],
          [{ waitAbort: true }],
          [{ crash: 5 }],
        ],
      },
      { maxConcurrent: 1, idleTimeoutMs: 60_000 },
    )
    const allowHost = makeHost({ decide: async () => "allow" })
    const r1 = await t.driver().runTurn(turnInput(), allowHost.host, new AbortController().signal)
    expect(r1.status).toBe("completed")
    expect(allowHost.asks[0]).toMatchObject({ action: "confirm" })
    expect(textOf(allowHost.events)).toBe("confirm:yes")

    // Abort mid-turn
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 30)
    const r2 = await t.driver().runTurn(turnInput({ execSession: r1.execSession! }), makeHost().host, ac.signal)
    expect(r2.status).toBe("cancelled")

    // Crash mid-turn
    const r3 = await t.driver().runTurn(turnInput({ execSession: r1.execSession! }), makeHost().host, new AbortController().signal)
    expect(r3.status).toBe("error")
    expect(r3.error?.code).toBe(PI_RPC_ERROR_CODES.processExited)
  })

  it("evicts oldest idle subprocess when maxConcurrent is reached and rejects when all busy", async () => {
    const t = setup({ turns: [[{ sleep: 120 }, { text: "ok" }]] }, { maxConcurrent: 1 })
    const slow = t.driver().runTurn(turnInput({ sessionId: "s-busy" }), makeHost().host, new AbortController().signal)
    await new Promise((r) => setTimeout(r, 25))
    const rejected = await t.driver().runTurn(turnInput({ sessionId: "s-other" }), makeHost().host, new AbortController().signal)
    expect(rejected).toMatchObject({ status: "error", error: { code: "pi_rpc_capacity", retryable: true } })
    expect((await slow).status).toBe("completed")

    // Now s-busy is idle, so s-other evicts it cleanly.
    const evicted = await t.driver().runTurn(turnInput({ sessionId: "s-other" }), makeHost().host, new AbortController().signal)
    expect(evicted.status).toBe("completed")
    expect(t.registry.size).toBe(1)
  })

  it("integrates end-to-end with runChatTurn and supports agent_end fallback without agent_settled", async () => {
    const t = setup({
      omitSettled: true,
      turns: [[
        { thinking: "想一想" },
        { toolStart: { id: "tc-1", name: "read", args: { path: "a.txt" } } },
        { toolEnd: { id: "tc-1", result: { content: [{ type: "text", text: "文件内容" }] }, isError: false } },
        { text: "已完成" },
      ]],
    })
    const streamed: ChatStreamEvent[] = []
    const finished: Parameters<ChatTurnPorts["finish"]>[0][] = []
    const result = await runChatTurn(
      {
        jobId: "job-pi-1",
        sessionId: "sess-e2e",
        userMessageId: "msg-u",
        seq: 1,
        nodeId: NODE_ID,
        driver: t.driver(),
        messages: turnInput().messages,
        turn: turnInput().turn,
        contextTruncated: false,
        tools: [],
        thinkingEffort: "low",
        maxOutputTokens: 1024,
        execSession: null,
        budget: new TurnBudget(),
        signal: new AbortController().signal,
      },
      {
        emit: (e) => { streamed.push(e) },
        recordUsage: async () => {},
        executeTool: async () => ({ ok: false, outputSummary: "", output: null }),
        awaitPermission: async () => "deny",
        finish: async (r) => { finished.push(r); return { assistantMessageId: "msg-a", seq: 2 } },
        newRequestId: () => "req-1",
      },
    )

    expect(result.status).toBe("completed")
    expect(streamed.map((e) => e.type)).toEqual(["turn_start", "reasoning_delta", "tool_start", "tool_end", "text_delta", "usage", "done"])
    expect(finished[0].execSession).toMatchObject({ driver: "pi-rpc", node_id: NODE_ID, cli_key: "pi" })
    expect(finished[0].content).toBe("已完成")
  })
})

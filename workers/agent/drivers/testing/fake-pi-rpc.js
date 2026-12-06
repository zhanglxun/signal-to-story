#!/usr/bin/env node
/**
 * Scriptable fake `pi --mode rpc` binary for PiRpcSessionDriver tests.
 * Speaks newline-delimited JSON on stdin/stdout matching `@earendil-works/pi-coding-agent` RPC mode.
 */
import { appendFileSync, readFileSync } from "node:fs"
import path from "node:path"

const scenario = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : {}
const record = (msg) => {
  if (scenario.recordFile) appendFileSync(scenario.recordFile, `${JSON.stringify(msg)}\n`)
}

let sessionCounter = 0
let sessionId = `${scenario.sessionPrefix ?? "pi-sess"}-${++sessionCounter}`
const sessionDirFlagIdx = process.argv.indexOf("--session-dir")
const sessionDir = sessionDirFlagIdx !== -1 ? process.argv[sessionDirFlagIdx + 1] : process.cwd()
let sessionFile = path.join(sessionDir || process.cwd(), `${sessionId}.jsonl`)
let thinkingLevel = "off"
let promptCount = 0
let aborted = false
let abortWaiter = null
let nextUiId = 1
const pendingUi = new Map()

const send = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function askUi(req) {
  return new Promise((resolve) => {
    const id = `ui-${nextUiId++}`
    pendingUi.set(id, resolve)
    send({ type: "extension_ui_request", id, ...req })
  })
}

async function runPrompt(cmd) {
  if (scenario.promptError) {
    send({ type: "response", id: cmd.id, command: "prompt", success: false, error: scenario.promptError })
    return
  }
  const disposition = scenario.promptDisposition ?? "started"
  send({ type: "response", id: cmd.id, command: "prompt", success: true, data: { disposition } })
  if (disposition === "handled") return

  const turns = scenario.turns ?? [[{ text: "ok" }]]
  const steps = turns[Math.min(promptCount, turns.length - 1)] ?? []
  promptCount += 1
  aborted = false

  let usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }
  let stopReason = "stop"
  let errorMessage

  for (const step of steps) {
    if (aborted) break
    if (step.thinking) {
      send({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: step.thinking } })
    } else if (step.text) {
      send({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: step.text } })
    } else if (step.toolStart) {
      send({
        type: "tool_execution_start",
        toolCallId: step.toolStart.id,
        toolName: step.toolStart.name,
        args: step.toolStart.args ?? {},
      })
    } else if (step.toolEnd) {
      send({
        type: "tool_execution_end",
        toolCallId: step.toolEnd.id,
        result: step.toolEnd.result ?? { content: [{ type: "text", text: "done" }] },
        isError: Boolean(step.toolEnd.isError),
      })
    } else if (step.confirm) {
      const res = await askUi({ method: "confirm", title: step.confirm.title, message: step.confirm.message })
      send({
        type: "message_update",
        assistantMessageEvent: { type: "text_delta", delta: `confirm:${res?.confirmed ? "yes" : "no"}` },
      })
    } else if (step.dumpEnv) {
      send({
        type: "message_update",
        assistantMessageEvent: {
          type: "text_delta",
          delta: JSON.stringify({ env: Object.keys(process.env).sort(), cwd: process.cwd(), argv: process.argv.slice(2) }),
        },
      })
    } else if (step.sleep) {
      await sleep(step.sleep)
    } else if (step.waitAbort) {
      if (!aborted) await new Promise((r) => { abortWaiter = r })
      stopReason = "aborted"
      break
    } else if (step.crash !== undefined) {
      process.exit(step.crash)
    } else if (step.usage || step.stopReason || step.errorMessage) {
      if (step.usage) usage = { ...usage, ...step.usage }
      if (step.stopReason) stopReason = step.stopReason
      if (step.errorMessage) errorMessage = step.errorMessage
    }
  }

  if (aborted) stopReason = "aborted"
  send({
    type: "message_end",
    message: {
      role: "assistant",
      model: "fake-pi-model",
      stopReason,
      ...(errorMessage ? { errorMessage } : {}),
      usage,
    },
  })
  send({ type: "agent_end", willRetry: false })
  if (!scenario.omitSettled) {
    send({ type: "agent_settled", aborted })
  }
}

async function handle(msg) {
  record(msg)
  if (msg.type === "extension_ui_response" && typeof msg.id === "string") {
    const resolve = pendingUi.get(msg.id)
    pendingUi.delete(msg.id)
    resolve?.(msg)
    return
  }
  switch (msg.type) {
    case "get_state":
      send({
        type: "response",
        id: msg.id,
        command: "get_state",
        success: true,
        data: { sessionId, sessionFile, thinkingLevel, model: { id: "fake-pi-model" } },
      })
      return
    case "set_thinking_level":
      thinkingLevel = msg.level ?? "off"
      send({ type: "response", id: msg.id, command: "set_thinking_level", success: true })
      return
    case "switch_session":
      if (scenario.switchFails) {
        send({ type: "response", id: msg.id, command: "switch_session", success: false, error: "Session file not found" })
        return
      }
      sessionFile = msg.sessionPath
      sessionId = path.basename(msg.sessionPath, ".jsonl")
      send({ type: "response", id: msg.id, command: "switch_session", success: true, data: { cancelled: false } })
      return
    case "prompt":
      void runPrompt(msg)
      return
    case "abort":
      aborted = true
      abortWaiter?.()
      abortWaiter = null
      send({ type: "response", id: msg.id, command: "abort", success: true })
      return
    default:
      send({ type: "response", id: msg.id, command: String(msg.type), success: false, error: `unknown command ${msg.type}` })
  }
}

let buf = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk) => {
  buf += chunk
  for (;;) {
    const idx = buf.indexOf("\n")
    if (idx === -1) break
    const line = buf.slice(0, idx).trim()
    buf = buf.slice(idx + 1)
    if (!line) continue
    void handle(JSON.parse(line))
  }
})

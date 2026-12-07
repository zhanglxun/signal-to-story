#!/usr/bin/env node
// Fake JSONL CLI for testing CliJsonlSessionDriver (`codex-jsonl` and `claude-jsonl`).
const mode = process.env.FAKE_CLI_MODE || "codex"
const argv = process.argv.slice(2)

let stdin = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk) => {
  stdin += chunk
})

process.stdin.on("end", () => {
  if (mode === "hang") {
    setInterval(() => {}, 1000)
    return
  }

  if (mode === "auth_error") {
    process.stdout.write(
      JSON.stringify({
        type: "result",
        is_error: true,
        result: "Not logged in · Please run /login",
      }) + "\n",
    )
    process.exit(1)
    return
  }

  const secretLeak = process.env.SENSE_NODE_TOKEN || process.env.SUPABASE_SERVICE_ROLE_KEY || ""

  if (mode === "codex") {
    const isResume = argv[0] === "exec" && argv[1] === "resume"
    const threadId = isResume ? argv[argv.length - 2] : "0199a213-81c0-7800-8aa1-bbab2a035a53"
    const lines = [
      { type: "thread.started", thread_id: threadId },
      { type: "item.updated", item: { id: "r1", type: "reasoning", text: "先分析" } },
      { type: "item.completed", item: { id: "r1", type: "reasoning", text: "先分析问题" } },
      { type: "item.updated", item: { id: "m1", type: "agent_message", text: isResume ? "续接：" : "首轮：" } },
      {
        type: "item.completed",
        item: {
          id: "m1",
          type: "agent_message",
          text: `${isResume ? "续接：" : "首轮："}${stdin.trim().slice(0, 20)}${secretLeak ? " LEAK" : ""}`,
        },
      },
      { type: "turn.completed", usage: { input_tokens: 42, output_tokens: 18 } },
    ]
    for (const obj of lines) process.stdout.write(`${JSON.stringify(obj)}\n`)
    process.exit(0)
    return
  }

  // claude mode
  const resumeIdx = argv.indexOf("--resume")
  const sessionId = resumeIdx >= 0 ? argv[resumeIdx + 1] : "cc-session-001"
  const lines = [
    { type: "system", subtype: "init", session_id: sessionId, model: "claude-sonnet-4-6" },
    {
      type: "stream_event",
      event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "思考中" } },
    },
    {
      type: "stream_event",
      event: {
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: `${resumeIdx >= 0 ? "Claude续：" : "Claude首："}${stdin.trim().slice(0, 16)}` },
      },
    },
    {
      type: "result",
      subtype: "success",
      is_error: false,
      session_id: sessionId,
      result: "ignored-since-streamed",
      usage: { input_tokens: 30, output_tokens: 12 },
    },
  ]
  for (const obj of lines) process.stdout.write(`${JSON.stringify(obj)}\n`)
  process.exit(0)
})

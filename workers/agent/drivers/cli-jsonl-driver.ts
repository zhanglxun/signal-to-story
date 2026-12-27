/**
 * CliJsonlSessionDriver — AgentSessionDriver for local CLIs that stream JSONL per turn over stdio:
 *   - `codex` (`codex exec --json` + `codex exec resume --json <thread_id> -`)
 *   - `claude` (`claude -p --output-format stream-json --verbose --include-partial-messages` + `--resume <session_id>`)
 *
 * Uses the official CLIs already installed on the host machine without third-party ACP wrappers.
 * Security invariants (docs/ACP-info.md §7):
 *   1. Prompt always travels over stdin, never argv.
 *   2. Child env is filtered through `buildAcpEnv` (never leaks SENSE_*, SUPABASE_*, *_API_KEY, *_TOKEN, *_SECRET).
 *   3. Each session runs in its own `0700` temporary working directory in read-only / restricted mode.
 */
import { type ChildProcess, spawn } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import type { AgentSessionDriver, TurnHost, TurnInput, TurnOutcome } from "../loop/chat/driver"
import type { ThinkingEffort } from "../loop/chat/events"
import { renderMessagesForAcp, renderTurnForAcp } from "./acp-driver"
import { buildAcpEnv } from "./acp-registry"

export type CliJsonlProtocol = "codex-jsonl" | "claude-jsonl" | "gemini-jsonl"

export const CLI_JSONL_MAX_CONCURRENT = 3
export const CLI_JSONL_CANCEL_GRACE_MS = 3_000
const STDERR_TAIL_BYTES = 4_096
const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,128}$/
const SESSION_KEY_RE = /^[A-Za-z0-9_-]{1,128}$/
const SECRET_LIKE = /\b(sk-[A-Za-z0-9_-]{8,}|stn_[a-f0-9]{16,}|xai-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,})/g

const redact = (text: string) => text.replace(SECRET_LIKE, "[REDACTED]")
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

export const CLI_JSONL_ERROR_CODES = {
  capacity: "cli_capacity",
  authRequired: "cli_auth_required",
  processFailed: "cli_process_failed",
} as const

export interface CliJsonlSpec {
  /** Short key ("codex" | "claude"). Runtime id becomes `exec:<cliKey>`. */
  cliKey: string
  protocol: CliJsonlProtocol
  command: string
  /** Optional base args override (when omitted, protocol defaults are used). */
  args?: string[]
  extraEnv?: string[]
  defaultEnv?: Record<string, string>
  label?: string
  verified?: boolean
}

export type CliJsonlExecSession = {
  driver: "cli-jsonl"
  protocol: CliJsonlProtocol
  node_id: string
  cli_key: string
  session_id: string
}

export const KNOWN_JSONL_CLIS: Record<string, CliJsonlSpec> = {
  codex: {
    cliKey: "codex",
    protocol: "codex-jsonl",
    command: "codex",
    extraEnv: ["CODEX_HOME"],
    label: "Codex CLI（本机原生）",
    verified: true,
  },
  claude: {
    cliKey: "claude",
    protocol: "claude-jsonl",
    command: "claude",
    extraEnv: ["CLAUDE_CONFIG_DIR"],
    label: "Claude Code CLI（本机原生）",
    verified: true,
  },
  gemini: {
    cliKey: "gemini",
    protocol: "gemini-jsonl",
    command: "gemini",
    extraEnv: ["GEMINI_DIR", "GOOGLE_CLOUD_PROJECT"],
    label: "Gemini CLI（本机原生）",
    verified: true,
  },
}

function parseBool(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined
  if (/^(1|true|yes|on)$/i.test(raw.trim())) return true
  if (/^(0|false|no|off)$/i.test(raw.trim())) return false
  throw new Error(`布尔环境变量值无效：${raw}`)
}

/** Optional env-only activation: `SENSE_CODEX_CLI_ENABLED=true` / `SENSE_CLAUDE_CLI_ENABLED=true` / `SENSE_GEMINI_CLI_ENABLED=true`. */
export function readCliJsonlSpecs(env: Record<string, string | undefined>): CliJsonlSpec[] {
  const out: CliJsonlSpec[] = []
  for (const key of ["codex", "claude", "gemini"] as const) {
    const upper = key.toUpperCase()
    const enabled = parseBool(env[`SENSE_${upper}_CLI_ENABLED`])
    if (!enabled) continue
    const known = KNOWN_JSONL_CLIS[key]
    const command = env[`SENSE_${upper}_CLI_COMMAND`]?.trim() || known.command
    const argsRaw = env[`SENSE_${upper}_CLI_ARGS`]
    const args = argsRaw !== undefined ? argsRaw.split(/\s+/).filter(Boolean) : known.args
    const label = env[`SENSE_${upper}_CLI_LABEL`]?.trim() || known.label
    const verified = parseBool(env[`SENSE_${upper}_CLI_VERIFIED`]) ?? true
    out.push({
      ...known,
      command,
      ...(args ? { args } : {}),
      ...(label ? { label } : {}),
      verified,
    })
  }
  return out
}

export function parseCliJsonlExecSession(
  value: Record<string, unknown> | null,
  nodeId: string,
  cliKey: string,
  protocol: CliJsonlProtocol,
): CliJsonlExecSession | null {
  if (!value || value.driver !== "cli-jsonl") return null
  if (value.node_id !== nodeId || value.cli_key !== cliKey || value.protocol !== protocol) return null
  if (typeof value.session_id !== "string" || !SESSION_ID_RE.test(value.session_id)) return null
  return {
    driver: "cli-jsonl",
    protocol,
    node_id: nodeId,
    cli_key: cliKey,
    session_id: value.session_id,
  }
}

export function buildCliJsonlArgs(
  spec: CliJsonlSpec,
  resumeSessionId: string | null,
  thinkingEffort: ThinkingEffort,
): string[] {
  if (spec.args && spec.args.length > 0) {
    if (spec.protocol === "claude-jsonl" && resumeSessionId) {
      return [...spec.args, "--resume", resumeSessionId]
    }
    return [...spec.args]
  }

  if (spec.protocol === "codex-jsonl") {
    const effortArgs =
      thinkingEffort === "low" || thinkingEffort === "medium" || thinkingEffort === "high"
        ? ["-c", `model_reasoning_effort="${thinkingEffort}"`]
        : []
    if (resumeSessionId) {
      return ["exec", "resume", "--json", "--skip-git-repo-check", ...effortArgs, resumeSessionId, "-"]
    }
    return [
      "exec",
      "--json",
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
      "--color",
      "never",
      ...effortArgs,
      "-",
    ]
  }

  if (spec.protocol === "gemini-jsonl") {
    const base = ["--output-format", "stream-json"]
    if (resumeSessionId) base.push("--resume", resumeSessionId)
    return base
  }

  // claude-jsonl
  const base = [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--permission-prompts",
    "none",
    "--restricted",
  ]
  if (resumeSessionId) base.push("--resume", resumeSessionId)
  return base
}

export interface CliJsonlRegistryOptions {
  nodeId: string
  clis: CliJsonlSpec[]
  baseEnv?: Record<string, string | undefined>
  tempRoot?: string
  maxConcurrent?: number
}

export class CliJsonlRegistry {
  readonly nodeId: string
  private readonly clisByKey: Map<string, CliJsonlSpec>
  private readonly baseEnv: Record<string, string | undefined>
  private readonly tempRoot: string
  private readonly maxConcurrent: number
  private readonly active = new Map<string, ChildProcess>()
  private readonly dirs = new Set<string>()
  private hooksInstalled = false

  constructor(options: CliJsonlRegistryOptions) {
    this.nodeId = options.nodeId
    this.clisByKey = new Map(options.clis.map((c) => [c.cliKey, c]))
    this.baseEnv = options.baseEnv ?? process.env
    this.tempRoot = options.tempRoot ?? tmpdir()
    this.maxConcurrent = options.maxConcurrent ?? CLI_JSONL_MAX_CONCURRENT
  }

  cli(cliKey: string): CliJsonlSpec | undefined {
    return this.clisByKey.get(cliKey)
  }

  envFor(spec: CliJsonlSpec): NodeJS.ProcessEnv {
    return buildAcpEnv(this.baseEnv, spec.extraEnv, spec.defaultEnv)
  }

  ensureSessionDir(sessionId: string, cliKey: string): string {
    const safeSession = SESSION_KEY_RE.test(sessionId) ? sessionId : "session"
    const dir = path.join(this.tempRoot, `sense-cli-${cliKey}-${safeSession}`)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.dirs.add(dir)
    return dir
  }

  canAcquire(): boolean {
    return this.active.size < this.maxConcurrent
  }

  track(runId: string, child: ChildProcess): () => void {
    this.active.set(runId, child)
    return () => {
      this.active.delete(runId)
    }
  }

  async dispose(sessionId: string): Promise<void> {
    for (const [key, child] of this.active.entries()) {
      if (key.startsWith(`${sessionId}:`)) {
        killProcessGroup(child, "SIGTERM")
        this.active.delete(key)
      }
    }
  }

  async disposeAll(): Promise<void> {
    for (const child of this.active.values()) {
      killProcessGroup(child, "SIGTERM")
    }
    this.active.clear()
    for (const dir of this.dirs) {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // best-effort cleanup
      }
    }
    this.dirs.clear()
  }

  async shutdownAll(): Promise<void> {
    await this.disposeAll()
  }

  installExitHooks(): void {
    if (this.hooksInstalled) return
    this.hooksInstalled = true
    process.once("exit", () => {
      for (const child of this.active.values()) {
        killProcessGroup(child, "SIGKILL")
      }
    })
  }
}

function killProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (process.platform !== "win32" && child.pid) process.kill(-child.pid, signal)
    else child.kill(signal)
  } catch {
    try {
      child.kill(signal)
    } catch {
      // already exited
    }
  }
}

function isAuthFailureText(text: string): boolean {
  return /not logged in|please run \/login|claude auth login|codex login|authentication required|unauthorized|401\b/i.test(
    text,
  )
}

function authHintFor(spec: CliJsonlSpec): string {
  if (spec.protocol === "claude-jsonl") {
    return "Claude Code CLI 当前未登录，请先在终端执行 `claude auth login` 完成登录"
  }
  if (spec.protocol === "gemini-jsonl") {
    return "Gemini CLI 当前未登录，请先在终端执行 `gemini` 完成 Google 账号登录"
  }
  return "Codex CLI 当前未登录，请先在终端执行 `codex login` 完成登录"
}

export interface CliJsonlSessionDriverOptions {
  registry: CliJsonlRegistry
  cliKey: string
  runtimeId?: string
  cancelGraceMs?: number
  now?: () => number
}

export class CliJsonlSessionDriver implements AgentSessionDriver {
  readonly kind = "exec" as const
  readonly runtimeId: string
  readonly cliKey: string
  private readonly registry: CliJsonlRegistry
  private readonly spec: CliJsonlSpec
  private readonly cancelGraceMs: number
  private readonly now: () => number

  constructor(options: CliJsonlSessionDriverOptions) {
    const spec = options.registry.cli(options.cliKey)
    if (!spec) throw new Error(`本节点未配置本地 CLI：${options.cliKey}`)
    this.registry = options.registry
    this.spec = spec
    this.cliKey = options.cliKey
    this.runtimeId = options.runtimeId ?? `exec:${options.cliKey}`
    this.cancelGraceMs = options.cancelGraceMs ?? CLI_JSONL_CANCEL_GRACE_MS
    this.now = options.now ?? Date.now
  }

  async runTurn(input: TurnInput, host: TurnHost, signal: AbortSignal): Promise<TurnOutcome> {
    if (signal.aborted) return { status: "cancelled" }
    const gate = host.beforeModelCall()
    if (!gate.ok) {
      return { status: "error", error: { code: gate.code, message: gate.message, retryable: false } }
    }
    if (!this.registry.canAcquire()) {
      return {
        status: "error",
        error: {
          code: CLI_JSONL_ERROR_CODES.capacity,
          message: `本节点本地 CLI 并发已满（最多 ${CLI_JSONL_MAX_CONCURRENT} 个），请稍后重试`,
          retryable: true,
        },
      }
    }

    const stored = parseCliJsonlExecSession(
      input.execSession,
      this.registry.nodeId,
      this.cliKey,
      this.spec.protocol,
    )
    const prompt = stored ? renderTurnForAcp(input.turn) : renderMessagesForAcp(input.messages)
    const args = buildCliJsonlArgs(this.spec, stored?.session_id ?? null, input.thinkingEffort)
    const cwd = this.registry.ensureSessionDir(input.sessionId, this.cliKey)
    const env = this.registry.envFor(this.spec)
    const startedAt = this.now()

    const child = spawn(this.spec.command, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    })
    const untrack = this.registry.track(`${input.sessionId}:${startedAt}`, child)

    let stderr = ""
    let stdoutBuf = ""
    let sessionId: string | null = stored?.session_id ?? null
    let modelName = this.cliKey
    let streamError = null as string | null
    let usageTokens = null as { input: number; output: number } | null

    // Codex per-item incremental tracking
    const itemLengths = new Map<string, number>()
    // Claude incremental vs final assistant fallback tracking
    let sawStreamText = false
    let sawStreamThinking = false

    const handleLine = (line: string) => {
      let evt: Record<string, unknown>
      try {
        evt = JSON.parse(line) as Record<string, unknown>
      } catch {
        return
      }
      if (this.spec.protocol === "codex-jsonl") {
        this.consumeCodexEvent(
          evt,
          host,
          itemLengths,
          (id) => {
            sessionId = id
          },
          (u) => {
            usageTokens = u
          },
          (err) => {
            streamError = err
          },
        )
      } else {
        this.consumeClaudeEvent(
          evt,
          host,
          {
            get sawText() {
              return sawStreamText
            },
            set sawText(v: boolean) {
              sawStreamText = v
            },
            get sawThinking() {
              return sawStreamThinking
            },
            set sawThinking(v: boolean) {
              sawStreamThinking = v
            },
          },
          (id) => {
            sessionId = id
          },
          (m) => {
            modelName = m
          },
          (u) => {
            usageTokens = u
          },
          (err) => {
            streamError = err
          },
        )
      }
    }

    let killTimer: ReturnType<typeof setTimeout> | null = null
    const onAbort = () => {
      killProcessGroup(child, "SIGTERM")
      killTimer = setTimeout(() => killProcessGroup(child, "SIGKILL"), this.cancelGraceMs)
      killTimer.unref?.()
    }
    signal.addEventListener("abort", onAbort, { once: true })

    child.stderr?.setEncoding("utf8")
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL_BYTES)
    })
    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      stdoutBuf += chunk
      for (;;) {
        const idx = stdoutBuf.indexOf("\n")
        if (idx === -1) break
        const line = stdoutBuf.slice(0, idx).trim()
        stdoutBuf = stdoutBuf.slice(idx + 1)
        if (line) handleLine(line)
      }
    })
    child.stdin?.on("error", () => {})
    child.stdin?.end(prompt, "utf8")

    try {
      const exit = await new Promise<{ code: number | null; spawnError?: Error }>((resolve) => {
        child.once("error", (err) => resolve({ code: null, spawnError: err }))
        child.once("close", (code) => resolve({ code }))
      })
      const trailing = stdoutBuf.trim()
      if (trailing) handleLine(trailing)

      if (signal.aborted) return { status: "cancelled" }

      if (exit.spawnError) {
        return {
          status: "error",
          error: {
            code: CLI_JSONL_ERROR_CODES.processFailed,
            message: `无法启动 ${this.spec.command}：${redact(exit.spawnError.message)}`,
            retryable: false,
          },
        }
      }

      const finalUsage = usageTokens as { input: number; output: number } | null
      if (finalUsage) {
        host.emit({
          type: "usage",
          inputTokens: finalUsage.input,
          outputTokens: finalUsage.output,
          costCents: 0,
          durationMs: Math.max(0, this.now() - startedAt),
          model: modelName,
        })
      }

      const combinedError = streamError || (exit.code !== 0 ? stderr.trim() || `进程退出码 ${exit.code}` : "")
      if (combinedError) {
        if (isAuthFailureText(combinedError) || isAuthFailureText(stderr)) {
          return {
            status: "error",
            error: {
              code: CLI_JSONL_ERROR_CODES.authRequired,
              message: authHintFor(this.spec),
              retryable: false,
            },
          }
        }
        // If resuming a stale session failed, clear execSession so the next turn starts fresh.
        const clearStale = Boolean(stored)
        return {
          status: "error",
          ...(clearStale ? { execSession: null } : {}),
          error: {
            code: CLI_JSONL_ERROR_CODES.processFailed,
            message: `${this.spec.label ?? this.spec.command} 调用失败：${clip(redact(combinedError), 300)}`,
            retryable: true,
          },
        }
      }

      const nextExecSession: CliJsonlExecSession | undefined =
        sessionId && SESSION_ID_RE.test(sessionId)
          ? {
              driver: "cli-jsonl",
              protocol: this.spec.protocol,
              node_id: this.registry.nodeId,
              cli_key: this.cliKey,
              session_id: sessionId,
            }
          : undefined

      return {
        status: "completed",
        ...(nextExecSession ? { execSession: nextExecSession } : {}),
      }
    } finally {
      signal.removeEventListener("abort", onAbort)
      if (killTimer) clearTimeout(killTimer)
      untrack()
    }
  }

  private consumeCodexEvent(
    evt: Record<string, unknown>,
    host: TurnHost,
    itemLengths: Map<string, number>,
    onSessionId: (id: string) => void,
    onUsage: (u: { input: number; output: number }) => void,
    onError: (msg: string) => void,
  ): void {
    const type = evt.type
    if (type === "thread.started" && typeof evt.thread_id === "string") {
      onSessionId(evt.thread_id)
      return
    }
    if ((type === "item.updated" || type === "item.completed") && evt.item && typeof evt.item === "object") {
      const item = evt.item as Record<string, unknown>
      const itemId = typeof item.id === "string" ? item.id : String(item.type ?? "item")
      const text = typeof item.text === "string" ? item.text : null
      if (text !== null && (item.type === "agent_message" || item.type === "reasoning")) {
        const prev = itemLengths.get(itemId) ?? 0
        const delta = text.slice(prev)
        if (delta) {
          itemLengths.set(itemId, text.length)
          host.emit({
            type: item.type === "reasoning" ? "reasoning_delta" : "text_delta",
            delta,
          })
        }
      }
      return
    }
    if (type === "turn.completed" && evt.usage && typeof evt.usage === "object") {
      const u = evt.usage as Record<string, unknown>
      const input = typeof u.input_tokens === "number" ? u.input_tokens : 0
      const output = typeof u.output_tokens === "number" ? u.output_tokens : 0
      onUsage({ input, output })
      return
    }
    if (type === "turn.failed") {
      const errObj = evt.error && typeof evt.error === "object" ? (evt.error as Record<string, unknown>) : null
      const msg = typeof errObj?.message === "string" ? errObj.message : "Codex 回合执行失败"
      onError(msg)
      return
    }
    if (type === "error" && typeof evt.message === "string") {
      onError(evt.message)
    }
  }

  private consumeClaudeEvent(
    evt: Record<string, unknown>,
    host: TurnHost,
    flags: { sawText: boolean; sawThinking: boolean },
    onSessionId: (id: string) => void,
    onModel: (model: string) => void,
    onUsage: (u: { input: number; output: number }) => void,
    onError: (msg: string) => void,
  ): void {
    const type = evt.type
    if (typeof evt.session_id === "string" && evt.session_id) {
      onSessionId(evt.session_id)
    }
    if (type === "system" && typeof evt.model === "string" && evt.model) {
      onModel(evt.model)
      return
    }
    if (type === "stream_event" && evt.event && typeof evt.event === "object") {
      const inner = evt.event as Record<string, unknown>
      if (inner.type === "message_start" && inner.message && typeof inner.message === "object") {
        const msg = inner.message as Record<string, unknown>
        if (typeof msg.model === "string" && msg.model) onModel(msg.model)
      }
      if (inner.type === "content_block_delta" && inner.delta && typeof inner.delta === "object") {
        const delta = inner.delta as Record<string, unknown>
        if (delta.type === "text_delta" && typeof delta.text === "string" && delta.text) {
          flags.sawText = true
          host.emit({ type: "text_delta", delta: delta.text })
        } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string" && delta.thinking) {
          flags.sawThinking = true
          host.emit({ type: "reasoning_delta", delta: delta.thinking })
        }
      }
      return
    }
    if (type === "assistant" && evt.message && typeof evt.message === "object") {
      const msg = evt.message as Record<string, unknown>
      if (typeof msg.model === "string" && msg.model) onModel(msg.model)
      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          const block = part as Record<string, unknown>
          if (block.type === "thinking" && typeof block.thinking === "string" && block.thinking && !flags.sawThinking) {
            flags.sawThinking = true
            host.emit({ type: "reasoning_delta", delta: block.thinking })
          } else if (block.type === "text" && typeof block.text === "string" && block.text && !flags.sawText) {
            flags.sawText = true
            host.emit({ type: "text_delta", delta: block.text })
          }
        }
      }
      return
    }
    if (type === "result") {
      if (evt.usage && typeof evt.usage === "object") {
        const u = evt.usage as Record<string, unknown>
        const input = typeof u.input_tokens === "number" ? u.input_tokens : 0
        const output = typeof u.output_tokens === "number" ? u.output_tokens : 0
        onUsage({ input, output })
      }
      if (evt.is_error === true) {
        const msg =
          typeof evt.result === "string" && evt.result
            ? evt.result
            : Array.isArray(evt.errors) && typeof evt.errors[0] === "string"
              ? evt.errors[0]
              : "Claude Code 回合返回错误"
        onError(msg)
      } else if (!flags.sawText && typeof evt.result === "string" && evt.result) {
        flags.sawText = true
        host.emit({ type: "text_delta", delta: evt.result })
      }
    }
  }
}

export function createCliJsonlRuntime(options: {
  nodeId: string
  clis: CliJsonlSpec[]
  env?: Record<string, string | undefined>
}) {
  const env = options.env ?? process.env
  const registry = new CliJsonlRegistry({
    nodeId: options.nodeId,
    clis: options.clis,
    baseEnv: env,
    tempRoot: env.SENSE_ACP_TMPDIR?.trim() || tmpdir(),
  })
  registry.installExitHooks()
  const drivers = options.clis.map((cli) => new CliJsonlSessionDriver({ registry, cliKey: cli.cliKey }))
  return { registry, drivers }
}

/**
 * PiRpcSessionDriver — AgentSessionDriver for local `pi` CLI via `--mode rpc` (NDJSON over stdio).
 * Contract: workers/agent/loop/chat/driver.ts rules 1–6; security: docs/ACP-info.md §7.
 *
 * Unlike `AcpSessionDriver` (which speaks JSON-RPC 2.0 ACP), `@earendil-works/pi-coding-agent`
 * exposes an official headless `--mode rpc` NDJSON protocol (`prompt`, `abort`, `switch_session`,
 * `get_state`, `set_thinking_level`, `extension_ui_response`). By default it runs with `--no-tools`
 * and an isolated per-session directory (`--session-dir`), using `buildAcpEnv` allowlisting so
 * platform/model credentials in the worker env never reach the child process.
 */
import { type ChildProcess, spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import type { AgentSessionDriver, PermissionAsk, TurnHost, TurnInput, TurnOutcome } from "../loop/chat/driver"
import { buildAcpEnv } from "./acp-registry"
import { renderMessagesForAcp, renderTurnForAcp } from "./acp-driver"

export const PI_RPC_IDLE_TIMEOUT_MS = 10 * 60_000
export const PI_RPC_MAX_CONCURRENT = 3
export const PI_RPC_PERMISSION_TIMEOUT_MS = 5 * 60_000
export const PI_RPC_CANCEL_GRACE_MS = 5_000
const KILL_GRACE_MS = 2_000
const STDERR_TAIL_BYTES = 4_096
const COMMAND_TIMEOUT_MS = 15_000

export const PI_RPC_ERROR_CODES = {
  processExited: "pi_rpc_process_exited",
  commandFailed: "pi_rpc_command_failed",
  promptFailed: "pi_rpc_prompt_failed",
} as const

export interface PiRpcCliSpec {
  /** Short key, default "pi". Runtime id becomes `exec:<cliKey>`. */
  cliKey: string
  command: string
  args: string[]
  /** Extra env names passed through on top of CLI_ENV_ALLOWLIST (default ["PI_CODING_AGENT_DIR"]). */
  extraEnv?: string[]
  defaultEnv?: Record<string, string>
  label?: string
  verified?: boolean
}

export interface PiRpcRegistryOptions {
  nodeId: string
  clis: PiRpcCliSpec[]
  baseEnv: Record<string, string | undefined>
  tempRoot: string
  idleTimeoutMs?: number
  maxConcurrent?: number
}

export class PiRpcRegistryError extends Error {
  readonly code: string
  readonly retryable: boolean
  constructor(code: string, message: string, retryable: boolean) {
    super(message)
    this.name = "PiRpcRegistryError"
    this.code = code
    this.retryable = retryable
  }
}

export type PiRpcExecSession = {
  driver: "pi-rpc"
  node_id: string
  cli_key: string
  session_id: string
  session_file: string | null
}

export interface PiRpcExitInfo {
  code: number | null
  signal: NodeJS.Signals | null
  stderrTail: string
}

export interface PiRpcTurnHooks {
  onEvent(event: Record<string, unknown>): void
}

interface PendingRpcRequest {
  command: string
  resolve: (response: RpcCommandResponse) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface RpcCommandResponse {
  id?: string
  type: "response"
  command: string
  success: boolean
  data?: Record<string, unknown>
  error?: string
}

const SESSION_KEY = /^[A-Za-z0-9_-]{1,128}$/
const SECRET_LIKE = /\b(sk-[A-Za-z0-9_-]{8,}|stn_[a-f0-9]{16,}|xai-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,})/g

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)
const redact = (text: string) => text.replace(SECRET_LIKE, "[REDACTED]")

function summarize(value: unknown, max = 300): string {
  if (value === undefined || value === null) return ""
  if (typeof value === "string") return clip(redact(value), max)
  try {
    return clip(redact(JSON.stringify(value)), max)
  } catch {
    return ""
  }
}

function parseBool(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined
  if (/^(1|true|yes|on)$/i.test(raw.trim())) return true
  if (/^(0|false|no|off)$/i.test(raw.trim())) return false
  throw new Error(`布尔环境变量值无效：${raw}`)
}

export function readPiRpcSpecs(env: Record<string, string | undefined>): PiRpcCliSpec[] {
  const enabled = parseBool(env.SENSE_PI_RPC_ENABLED)
  if (!enabled) return []
  const command = env.SENSE_PI_RPC_COMMAND?.trim() || "pi"
  const argsOverride = env.SENSE_PI_RPC_ARGS
  const args =
    argsOverride !== undefined
      ? argsOverride.split(/\s+/).filter(Boolean)
      : [
          "--mode",
          "rpc",
          "--no-tools",
          ...(env.SENSE_PI_RPC_PROVIDER?.trim() ? ["--provider", env.SENSE_PI_RPC_PROVIDER.trim()] : []),
          ...(env.SENSE_PI_RPC_MODEL?.trim() ? ["--model", env.SENSE_PI_RPC_MODEL.trim()] : []),
        ]
  const label = env.SENSE_PI_RPC_LABEL?.trim() || "Pi CLI（本机 RPC）"
  const verified = parseBool(env.SENSE_PI_RPC_VERIFIED) ?? true
  return [{ cliKey: "pi", command, args, extraEnv: ["PI_CODING_AGENT_DIR"], label, verified }]
}

export function parsePiRpcExecSession(value: Record<string, unknown> | null, nodeId: string, cliKey: string): PiRpcExecSession | null {
  if (!value || value.driver !== "pi-rpc") return null
  if (value.node_id !== nodeId || value.cli_key !== cliKey) return null
  if (typeof value.session_id !== "string" || !value.session_id) return null
  return {
    driver: "pi-rpc",
    node_id: nodeId,
    cli_key: cliKey,
    session_id: value.session_id,
    session_file: typeof value.session_file === "string" && value.session_file ? value.session_file : null,
  }
}

/** A live `pi --mode rpc` subprocess bound to one chat session. */
export class PiRpcProcess {
  readonly sessionKey: string
  readonly cli: PiRpcCliSpec
  readonly cwd: string
  readonly sessionDir: string
  readonly exited: Promise<PiRpcExitInfo>
  piSessionId: string | null = null
  piSessionFile: string | null = null
  busy = false
  turn: PiRpcTurnHooks | null = null
  exitInfo: PiRpcExitInfo | null = null
  lastUsed = Date.now()
  idleTimer: ReturnType<typeof setTimeout> | null = null

  private readonly child: ChildProcess
  private readonly pending = new Map<string, PendingRpcRequest>()
  private nextReqId = 0
  private stdoutBuf = ""
  private stderrTail = ""

  constructor(sessionKey: string, cli: PiRpcCliSpec, cwd: string, sessionDir: string, env: Record<string, string>) {
    this.sessionKey = sessionKey
    this.cli = cli
    this.cwd = cwd
    this.sessionDir = sessionDir

    const args = [...cli.args]
    if (!args.includes("--session-dir") && !args.includes("--no-session")) {
      args.push("--session-dir", sessionDir)
    }

    this.child = spawn(cli.command, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
    })

    const child = this.child
    this.exited = new Promise((resolve) => {
      let settled = false
      const finish = (code: number | null, signal: NodeJS.Signals | null, extra = "") => {
        if (settled) return
        settled = true
        this.exitInfo = { code, signal, stderrTail: (this.stderrTail + extra).slice(-STDERR_TAIL_BYTES) }
        const exitErr = new PiRpcRegistryError(
          PI_RPC_ERROR_CODES.processExited,
          `Pi RPC 子进程已退出（${signal ? `信号 ${signal}` : `退出码 ${code ?? "未知"}`}）`,
          true,
        )
        for (const req of this.pending.values()) {
          clearTimeout(req.timer)
          req.reject(exitErr)
        }
        this.pending.clear()
        resolve(this.exitInfo)
      }
      child.once("exit", (code, signal) => finish(code, signal))
      child.once("error", (error) => finish(null, null, `\n${error.message}`))
    })

    child.stdin?.on("error", () => {})
    child.stderr?.setEncoding("utf8")
    child.stderr?.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_TAIL_BYTES)
    })

    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => this.consumeStdout(chunk))
    child.stdout?.on("end", () => {
      if (this.stdoutBuf.trim()) {
        this.handleLine(this.stdoutBuf)
        this.stdoutBuf = ""
      }
    })
  }

  get pid(): number | undefined {
    return this.child.pid
  }

  get alive(): boolean {
    return this.exitInfo === null
  }

  writeRaw(payload: Record<string, unknown>): void {
    if (!this.alive || !this.child.stdin || this.child.stdin.destroyed) return
    this.child.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  sendCommand(payload: Record<string, unknown>, timeoutMs = COMMAND_TIMEOUT_MS): Promise<RpcCommandResponse> {
    if (!this.alive) {
      return Promise.reject(new PiRpcRegistryError(PI_RPC_ERROR_CODES.processExited, "Pi RPC 子进程已退出", true))
    }
    const id = `sts-${++this.nextReqId}`
    const command = String(payload.type ?? "unknown")
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new PiRpcRegistryError(PI_RPC_ERROR_CODES.commandFailed, `Pi RPC 命令 ${command} 超时`, true))
      }, timeoutMs)
      timer.unref?.()
      this.pending.set(id, { command, resolve, reject, timer })
      this.writeRaw({ ...payload, id })
    })
  }

  async kill(): Promise<void> {
    if (!this.alive) return
    this.signal("SIGTERM")
    const timer = setTimeout(() => this.signal("SIGKILL"), KILL_GRACE_MS)
    timer.unref?.()
    await this.exited
    clearTimeout(timer)
  }

  killSync(): void {
    if (this.alive) this.signal("SIGKILL")
  }

  private consumeStdout(chunk: string): void {
    this.stdoutBuf += chunk
    for (;;) {
      const idx = this.stdoutBuf.indexOf("\n")
      if (idx === -1) break
      const line = this.stdoutBuf.slice(0, idx).replace(/\r$/, "")
      this.stdoutBuf = this.stdoutBuf.slice(idx + 1)
      this.handleLine(line)
    }
  }

  private handleLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return
    const obj = parsed as Record<string, unknown>
    if (obj.type === "response" && typeof obj.id === "string") {
      const pending = this.pending.get(obj.id)
      if (pending) {
        this.pending.delete(obj.id)
        clearTimeout(pending.timer)
        pending.resolve(obj as unknown as RpcCommandResponse)
        return
      }
    }
    this.turn?.onEvent(obj)
  }

  private signal(sig: NodeJS.Signals): void {
    try {
      if (process.platform !== "win32" && this.child.pid) process.kill(-this.child.pid, sig)
      else this.child.kill(sig)
    } catch {
      try {
        this.child.kill(sig)
      } catch {
        // already gone
      }
    }
  }
}

export class PiRpcRegistry {
  readonly nodeId: string
  private readonly clis: Map<string, PiRpcCliSpec>
  private readonly baseEnv: Record<string, string | undefined>
  private readonly tempRoot: string
  private readonly idleTimeoutMs: number
  private readonly maxConcurrent: number
  private readonly processes = new Map<string, PiRpcProcess>()
  private exitHookInstalled = false

  constructor(options: PiRpcRegistryOptions) {
    if (!options.nodeId) throw new Error("PiRpcRegistry 需要 nodeId")
    this.nodeId = options.nodeId
    this.clis = new Map(options.clis.map((c) => [c.cliKey, c]))
    this.baseEnv = options.baseEnv
    this.tempRoot = path.resolve(options.tempRoot)
    this.idleTimeoutMs = options.idleTimeoutMs ?? PI_RPC_IDLE_TIMEOUT_MS
    this.maxConcurrent = options.maxConcurrent ?? PI_RPC_MAX_CONCURRENT
  }

  cli(cliKey: string): PiRpcCliSpec | undefined {
    return this.clis.get(cliKey)
  }

  get size(): number {
    return this.processes.size
  }

  sessionPaths(sessionKey: string): { cwd: string; sessionDir: string } {
    if (!SESSION_KEY.test(sessionKey)) throw new PiRpcRegistryError("pi_rpc_invalid_session", "会话 id 格式不合法", false)
    const cwd = path.join(this.tempRoot, `sts-pirpc-${sessionKey}`)
    const sessionDir = path.join(cwd, ".pi-sessions")
    mkdirSync(sessionDir, { recursive: true, mode: 0o700 })
    return { cwd, sessionDir }
  }

  async acquire(sessionKey: string, cliKey: string): Promise<PiRpcProcess> {
    const cli = this.clis.get(cliKey)
    if (!cli) throw new PiRpcRegistryError("pi_rpc_cli_not_configured", `本节点未配置 Pi RPC CLI：${cliKey}`, false)
    const existing = this.processes.get(sessionKey)
    if (existing) {
      if (existing.busy) throw new PiRpcRegistryError("pi_rpc_session_busy", "该会话已有进行中的回合", true)
      if (existing.alive && existing.cli.cliKey === cliKey) {
        this.markBusy(existing)
        return existing
      }
      await this.dispose(sessionKey)
    }
    if (this.processes.size >= this.maxConcurrent) {
      const idle = [...this.processes.values()].filter((p) => !p.busy).sort((a, b) => a.lastUsed - b.lastUsed)[0]
      if (!idle) {
        throw new PiRpcRegistryError("pi_rpc_capacity", `本节点同时运行的 Pi RPC 会话已达上限（${this.maxConcurrent} 个），请稍后再试`, true)
      }
      await this.dispose(idle.sessionKey)
    }
    const { cwd, sessionDir } = this.sessionPaths(sessionKey)
    const env = buildAcpEnv(this.baseEnv, cli.extraEnv ?? ["PI_CODING_AGENT_DIR"], cli.defaultEnv)
    const proc = new PiRpcProcess(sessionKey, cli, cwd, sessionDir, env)
    this.processes.set(sessionKey, proc)
    void proc.exited.then(() => {
      if (this.processes.get(sessionKey) === proc) {
        if (proc.idleTimer) clearTimeout(proc.idleTimer)
        this.processes.delete(sessionKey)
      }
    })
    this.markBusy(proc)
    return proc
  }

  release(proc: PiRpcProcess): void {
    proc.busy = false
    proc.turn = null
    proc.lastUsed = Date.now()
    if (!proc.alive || this.processes.get(proc.sessionKey) !== proc) return
    if (proc.idleTimer) clearTimeout(proc.idleTimer)
    proc.idleTimer = setTimeout(() => {
      if (!proc.busy) void this.dispose(proc.sessionKey)
    }, this.idleTimeoutMs)
    proc.idleTimer.unref?.()
  }

  async dispose(sessionKey: string): Promise<void> {
    const proc = this.processes.get(sessionKey)
    if (!proc) return
    this.processes.delete(sessionKey)
    if (proc.idleTimer) clearTimeout(proc.idleTimer)
    proc.turn = null
    await proc.kill()
  }

  async shutdownAll(): Promise<void> {
    await Promise.all([...this.processes.keys()].map((k) => this.dispose(k)))
  }

  killAllSync(): void {
    for (const proc of this.processes.values()) proc.killSync()
    this.processes.clear()
  }

  installExitHooks(): void {
    if (this.exitHookInstalled) return
    this.exitHookInstalled = true
    process.once("exit", () => this.killAllSync())
    for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.once(sig, () => {
        this.killAllSync()
        if (process.listenerCount(sig) === 0) process.kill(process.pid, sig)
      })
    }
  }

  private markBusy(proc: PiRpcProcess): void {
    if (proc.idleTimer) clearTimeout(proc.idleTimer)
    proc.idleTimer = null
    proc.busy = true
    proc.lastUsed = Date.now()
  }
}

export interface PiRpcSessionDriverOptions {
  registry: PiRpcRegistry
  cliKey: string
  runtimeId?: string
  permissionTimeoutMs?: number
  cancelGraceMs?: number
}

function toolResultSummary(result: unknown, max = 300): string {
  if (!result || typeof result !== "object") return summarize(result, max)
  const content = (result as { content?: unknown }).content
  if (Array.isArray(content)) {
    const texts = content
      .filter((c): c is { type: string; text: string } => Boolean(c && typeof c === "object" && (c as { type?: unknown }).type === "text" && typeof (c as { text?: unknown }).text === "string"))
      .map((c) => c.text)
    if (texts.length) return clip(redact(texts.join("\n")), max)
  }
  return summarize(result, max)
}

export class PiRpcSessionDriver implements AgentSessionDriver {
  readonly kind = "exec" as const
  readonly runtimeId: string
  readonly cliKey: string
  private readonly registry: PiRpcRegistry
  private readonly permissionTimeoutMs: number
  private readonly cancelGraceMs: number

  constructor(options: PiRpcSessionDriverOptions) {
    if (!options.registry.cli(options.cliKey)) throw new Error(`本节点未配置 Pi RPC CLI：${options.cliKey}`)
    this.registry = options.registry
    this.cliKey = options.cliKey
    this.runtimeId = options.runtimeId ?? `exec:${options.cliKey}`
    this.permissionTimeoutMs = options.permissionTimeoutMs ?? PI_RPC_PERMISSION_TIMEOUT_MS
    this.cancelGraceMs = options.cancelGraceMs ?? PI_RPC_CANCEL_GRACE_MS
  }

  async runTurn(input: TurnInput, host: TurnHost, signal: AbortSignal): Promise<TurnOutcome> {
    if (signal.aborted) return { status: "cancelled" }
    const gate = host.beforeModelCall()
    if (!gate.ok) return { status: "error", error: { code: gate.code, message: gate.message, retryable: false } }

    let proc: PiRpcProcess
    try {
      proc = await this.registry.acquire(input.sessionId, this.cliKey)
    } catch (error) {
      if (error instanceof PiRpcRegistryError) {
        return { status: "error", error: { code: error.code, message: error.message, retryable: error.retryable } }
      }
      return {
        status: "error",
        error: { code: PI_RPC_ERROR_CODES.processExited, message: `无法启动 Pi CLI：${String(error)}`, retryable: true },
      }
    }

    const state = { dispose: false }
    try {
      return await this.drive(proc, input, host, signal, state)
    } finally {
      if (state.dispose || !proc.alive) await this.registry.dispose(proc.sessionKey)
      else this.registry.release(proc)
    }
  }

  private async drive(
    proc: PiRpcProcess,
    input: TurnInput,
    host: TurnHost,
    signal: AbortSignal,
    state: { dispose: boolean },
  ): Promise<TurnOutcome> {
    const turnAbort = new AbortController()
    const onAbort = () => turnAbort.abort()
    signal.addEventListener("abort", onAbort, { once: true })

    const execSession = (): PiRpcExecSession | undefined =>
      proc.piSessionId
        ? {
            driver: "pi-rpc",
            node_id: this.registry.nodeId,
            cli_key: this.cliKey,
            session_id: proc.piSessionId,
            session_file: proc.piSessionFile,
          }
        : undefined

    const cancelled = (): TurnOutcome => {
      const es = execSession()
      return { status: "cancelled", ...(es ? { execSession: es } : {}) }
    }

    let phase: "setup" | "prompting" | "done" = "setup"
    let lastAssistant: { stopReason?: string; errorMessage?: string } | null = null
    let startedAt = Date.now()
    let settledResolve: (() => void) | null = null
    let settledReject: ((err: Error) => void) | null = null
    let settleFallbackTimer: ReturnType<typeof setTimeout> | null = null

    const finishSettled = () => {
      if (settleFallbackTimer) {
        clearTimeout(settleFallbackTimer)
        settleFallbackTimer = null
      }
      settledResolve?.()
      settledResolve = null
      settledReject = null
    }

    const handleUiRequest = async (req: Record<string, unknown>) => {
      const reqId = typeof req.id === "string" ? req.id : ""
      if (!reqId) return
      const method = req.method
      if (method === "confirm") {
        if (turnAbort.signal.aborted || phase !== "prompting") {
          proc.writeRaw({ type: "extension_ui_response", id: reqId, confirmed: false })
          return
        }
        const title = typeof req.title === "string" ? req.title : ""
        const message = typeof req.message === "string" ? req.message : ""
        const ask: PermissionAsk = {
          action: "confirm",
          summary: clip(redact([title, message].filter(Boolean).join("：") || "Pi CLI 请求确认操作"), 300),
          options: [
            { id: "allow", label: "允许", kind: "allow" },
            { id: "deny", label: "拒绝", kind: "deny" },
          ],
        }
        const timeout = new AbortController()
        const timer = setTimeout(() => timeout.abort(), this.permissionTimeoutMs)
        timer.unref?.()
        try {
          const decision = await Promise.race([
            host.requestPermission(ask, AbortSignal.any([turnAbort.signal, timeout.signal])),
            new Promise<"deny">((resolve) => timeout.signal.addEventListener("abort", () => resolve("deny"), { once: true })),
          ])
          proc.writeRaw({ type: "extension_ui_response", id: reqId, confirmed: !turnAbort.signal.aborted && decision === "allow" })
        } catch {
          proc.writeRaw({ type: "extension_ui_response", id: reqId, confirmed: false })
        } finally {
          clearTimeout(timer)
        }
        return
      }
      if (method === "select" || method === "input" || method === "editor") {
        proc.writeRaw({ type: "extension_ui_response", id: reqId, cancelled: true })
      }
    }

    proc.turn = {
      onEvent: (event) => {
        if (event.type === "extension_ui_request") {
          void handleUiRequest(event)
          return
        }
        if (phase !== "prompting") return
        switch (event.type) {
          case "message_update": {
            const inner = event.assistantMessageEvent as { type?: unknown; delta?: unknown } | undefined
            if (!inner || typeof inner.delta !== "string" || !inner.delta) return
            if (inner.type === "thinking_delta") host.emit({ type: "reasoning_delta", delta: inner.delta })
            else if (inner.type === "text_delta") host.emit({ type: "text_delta", delta: inner.delta })
            return
          }
          case "tool_execution_start": {
            const callId = typeof event.toolCallId === "string" ? event.toolCallId : `tool-${Date.now()}`
            const name = typeof event.toolName === "string" ? event.toolName : "tool"
            host.emit({ type: "tool_start", callId, name: clip(name, 120), inputSummary: summarize(event.args, 200) || clip(name, 200) })
            return
          }
          case "tool_execution_end": {
            const callId = typeof event.toolCallId === "string" ? event.toolCallId : `tool-${Date.now()}`
            const isError = event.isError === true
            const summary = toolResultSummary(event.result)
            host.emit(
              isError
                ? { type: "tool_end", callId, status: "failed", outputSummary: summary || "失败", error: summary || "工具执行失败" }
                : { type: "tool_end", callId, status: "succeeded", outputSummary: summary || "完成" },
            )
            return
          }
          case "message_end": {
            const msg = event.message as {
              role?: unknown
              stopReason?: unknown
              errorMessage?: unknown
              model?: unknown
              usage?: { input?: unknown; output?: unknown; cacheRead?: unknown; cacheWrite?: unknown }
            } | undefined
            if (!msg || msg.role !== "assistant") return
            lastAssistant = {
              stopReason: typeof msg.stopReason === "string" ? msg.stopReason : undefined,
              errorMessage: typeof msg.errorMessage === "string" ? msg.errorMessage : undefined,
            }
            const u = msg.usage
            if (u && typeof u.input === "number" && typeof u.output === "number") {
              const cacheRead = typeof u.cacheRead === "number" ? u.cacheRead : 0
              const cacheWrite = typeof u.cacheWrite === "number" ? u.cacheWrite : 0
              host.emit({
                type: "usage",
                inputTokens: u.input + cacheRead + cacheWrite,
                outputTokens: u.output,
                costCents: 0,
                durationMs: Math.max(0, Date.now() - startedAt),
                model: typeof msg.model === "string" && msg.model ? msg.model : this.runtimeId,
              })
            }
            return
          }
          case "agent_end": {
            if (event.willRetry === true) return
            if (!settleFallbackTimer) {
              settleFallbackTimer = setTimeout(() => finishSettled(), 50)
              settleFallbackTimer.unref?.()
            }
            return
          }
          case "agent_settled":
            finishSettled()
            return
          default:
            return
        }
      },
    }

    try {
      const previous = parsePiRpcExecSession(input.execSession, this.registry.nodeId, this.cliKey)
      let resumed = false

      if (previous && proc.piSessionId === previous.session_id) {
        resumed = true
      } else if (previous?.session_file) {
        try {
          const sw = await proc.sendCommand({ type: "switch_session", sessionPath: previous.session_file })
          if (sw.success && sw.data?.cancelled !== true) {
            resumed = true
          }
        } catch {
          if (!proc.alive) throw new PiRpcRegistryError(PI_RPC_ERROR_CODES.processExited, "Pi RPC 子进程意外退出", true)
        }
      }

      try {
        const stateRes = await proc.sendCommand({ type: "get_state" })
        if (stateRes.success && stateRes.data) {
          if (typeof stateRes.data.sessionId === "string" && stateRes.data.sessionId) {
            proc.piSessionId = stateRes.data.sessionId
          }
          if (typeof stateRes.data.sessionFile === "string" && stateRes.data.sessionFile) {
            proc.piSessionFile = stateRes.data.sessionFile
          }
        }
      } catch {
        if (!proc.alive) throw new PiRpcRegistryError(PI_RPC_ERROR_CODES.processExited, "Pi RPC 子进程意外退出", true)
      }
      if (!proc.piSessionId) proc.piSessionId = input.sessionId

      if (signal.aborted) return cancelled()

      if (input.thinkingEffort === "off" || input.thinkingEffort === "low" || input.thinkingEffort === "medium" || input.thinkingEffort === "high") {
        await proc.sendCommand({ type: "set_thinking_level", level: input.thinkingEffort }).catch(() => {})
      }

      phase = "prompting"
      startedAt = Date.now()
      const text = resumed ? renderTurnForAcp(input.turn) : renderMessagesForAcp(input.messages)

      const settledPromise = new Promise<void>((resolve, reject) => {
        settledResolve = resolve
        settledReject = reject
      })
      void proc.exited.then((info) => {
        settledReject?.(
          new PiRpcRegistryError(
            PI_RPC_ERROR_CODES.processExited,
            `Pi CLI 进程意外退出（${info.signal ? `信号 ${info.signal}` : `退出码 ${info.code ?? "未知"}`}）`,
            true,
          ),
        )
      })

      const onCancel = () => {
        proc.writeRaw({ type: "abort" })
        const graceTimer = setTimeout(() => {
          settledReject?.(new Error("cancel_grace_expired"))
        }, this.cancelGraceMs)
        graceTimer.unref?.()
        void settledPromise.finally(() => clearTimeout(graceTimer)).catch(() => {})
      }

      if (signal.aborted) onCancel()
      else signal.addEventListener("abort", onCancel, { once: true })

      try {
        const promptRes = await proc.sendCommand({ type: "prompt", message: text })
        if (!promptRes.success) {
          finishSettled()
          return {
            status: "error",
            error: {
              code: PI_RPC_ERROR_CODES.promptFailed,
              message: `Pi CLI 返回错误：${redact(promptRes.error ?? "prompt 执行失败")}`,
              retryable: true,
            },
          }
        }
        if (promptRes.data?.disposition === "handled") {
          finishSettled()
        } else {
          await settledPromise
        }
      } finally {
        signal.removeEventListener("abort", onCancel)
        if (settleFallbackTimer) {
          clearTimeout(settleFallbackTimer)
          settleFallbackTimer = null
        }
      }

      phase = "done"

      const final = lastAssistant as { stopReason?: string; errorMessage?: string } | null
      if (signal.aborted || final?.stopReason === "aborted") {
        return cancelled()
      }
      if (final?.stopReason === "error") {
        return {
          status: "error",
          error: {
            code: PI_RPC_ERROR_CODES.promptFailed,
            message: `Pi CLI 返回错误：${redact(final.errorMessage ?? "模型请求失败")}`,
            retryable: true,
          },
        }
      }
      const es = execSession()
      return { status: "completed", ...(es ? { execSession: es } : {}) }
    } catch (error) {
      phase = "done"
      if (error instanceof Error && error.message === "cancel_grace_expired") {
        state.dispose = true
        return cancelled()
      }
      if (!proc.alive) {
        state.dispose = true
        if (signal.aborted) return cancelled()
        const info = proc.exitInfo
        const how = info?.signal ? `信号 ${info.signal}` : `退出码 ${info?.code ?? "未知"}`
        return {
          status: "error",
          error: {
            code: PI_RPC_ERROR_CODES.processExited,
            message: `Pi CLI 进程意外退出（${how}）`,
            retryable: true,
            ...(info?.stderrTail ? { stack: redact(info.stderrTail) } : {}),
          },
        }
      }
      if (signal.aborted) return cancelled()
      return {
        status: "error",
        error: {
          code: error instanceof PiRpcRegistryError ? error.code : PI_RPC_ERROR_CODES.promptFailed,
          message: `Pi CLI 返回错误：${redact(error instanceof Error ? error.message : String(error))}`,
          retryable: error instanceof PiRpcRegistryError ? error.retryable : true,
          ...(error instanceof Error && error.stack ? { stack: redact(error.stack) } : {}),
        },
      }
    } finally {
      phase = "done"
      turnAbort.abort()
      signal.removeEventListener("abort", onAbort)
      proc.turn = null
    }
  }
}

export function createPiRpcRuntime(options: {
  nodeId: string
  clis: PiRpcCliSpec[]
  env?: Record<string, string | undefined>
}) {
  const env = options.env ?? process.env
  const registry = new PiRpcRegistry({
    nodeId: options.nodeId,
    clis: options.clis,
    baseEnv: env,
    tempRoot: env.SENSE_ACP_TMPDIR?.trim() || tmpdir(),
  })
  registry.installExitHooks()
  const drivers = options.clis.map((cli) => new PiRpcSessionDriver({ registry, cliKey: cli.cliKey }))
  return { registry, drivers }
}

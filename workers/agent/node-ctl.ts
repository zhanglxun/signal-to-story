/**
 * Background daemon controller for the local Agent worker (`npm run node:start|stop|restart|status|logs`).
 * Pure Node (no PM2/external daemon dependencies). PID and log files stay inside the repository's
 * gitignored `output/agent-node/` directory (overridable with `SENSE_NODE_RUN_DIR`).
 * Never prints any secret or env value.
 */
import { type ChildProcess, spawn } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, watchFile, unwatchFile, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const DEFAULT_RUN_DIR = path.join(REPO_ROOT, "output", "agent-node")
const DEFAULT_ENV_FILE = path.join(REPO_ROOT, "workers", "agent", ".env.local")
const DEFAULT_ENTRYPOINT = path.join(REPO_ROOT, "workers", "agent", "main.ts")
const DEFAULT_TSX_CLI = path.join(REPO_ROOT, "node_modules", "tsx", "dist", "cli.mjs")

const SECRET_LIKE = /\b(sk-[A-Za-z0-9_-]{6,}|stn_[a-f0-9]{12,}|xai-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._-]{6,})/gi

export interface NodePidRecord {
  pid: number
  startedAt: string
  envFile: string | null
  httpPort: number | null
  logFile: string
}

export interface NodeCtlPaths {
  runDir: string
  pidFile: string
  logFile: string
}

export interface StartNodeOptions {
  runDir?: string
  envFile?: string | null
  cwd?: string
  entrypoint?: string
  tsxCliPath?: string
  execPath?: string
  observeMs?: number
  healthWaitMs?: number
  fetchImpl?: typeof fetch
  env?: NodeJS.ProcessEnv
}

export interface StopNodeOptions {
  runDir?: string
  timeoutMs?: number
  force?: boolean
}

export interface StatusNodeOptions {
  runDir?: string
  envFile?: string | null
  fetchImpl?: typeof fetch
  env?: NodeJS.ProcessEnv
}

export interface LogsNodeOptions {
  runDir?: string
  lines?: number
}

const trackedChildren = new Map<number, ChildProcess>()

export function resolveNodePaths(runDir?: string, env: NodeJS.ProcessEnv = process.env): NodeCtlPaths {
  const dir = path.resolve(runDir ?? (env.SENSE_NODE_RUN_DIR?.trim() || DEFAULT_RUN_DIR))
  return {
    runDir: dir,
    pidFile: path.join(dir, "agent-worker.pid"),
    logFile: path.join(dir, "agent-worker.log"),
  }
}

export function resolveEnvFile(envFile?: string | null, env: NodeJS.ProcessEnv = process.env): string | null {
  if (envFile === null) return null
  const candidate = envFile?.trim() || env.SENSE_ENV_FILE?.trim() || DEFAULT_ENV_FILE
  return path.resolve(candidate)
}

/** Reads ONLY non-secret HTTP port number from process env or `.env.local` (never returns or logs secrets). */
export function readHttpPortHint(envFile: string | null, env: NodeJS.ProcessEnv = process.env): number | null {
  const parsePort = (raw: string | undefined): number | null => {
    if (!raw) return null
    const cleaned = raw.trim().replace(/^['"]|['"]$/g, "")
    const n = Number(cleaned)
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null
  }
  const fromEnv = parsePort(env.SENSE_HTTP_PORT)
  if (fromEnv !== null) return fromEnv
  if (!envFile || !existsSync(envFile)) return null
  try {
    const lines = readFileSync(envFile, "utf8").split(/\r?\n/)
    for (const line of lines) {
      const m = /^\s*(?:export\s+)?SENSE_HTTP_PORT\s*=\s*([^#\r\n]*)/.exec(line)
      if (m) return parsePort(m[1])
    }
  } catch {
    return null
  }
  return null
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  const tracked = trackedChildren.get(pid)
  if (tracked) {
    return tracked.exitCode === null && tracked.signalCode === null
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    return code === "EPERM"
  }
}

function signalProcess(pid: number, sig: NodeJS.Signals): boolean {
  try {
    if (process.platform !== "win32") process.kill(-pid, sig)
    else process.kill(pid, sig)
    return true
  } catch {
    try {
      process.kill(pid, sig)
      return true
    } catch {
      return false
    }
  }
}

export function readPidRecord(pidFile: string): NodePidRecord | null {
  if (!existsSync(pidFile)) return null
  try {
    const raw = JSON.parse(readFileSync(pidFile, "utf8")) as Partial<NodePidRecord>
    if (typeof raw.pid !== "number" || !Number.isInteger(raw.pid) || raw.pid <= 0) return null
    return {
      pid: raw.pid,
      startedAt: typeof raw.startedAt === "string" ? raw.startedAt : "",
      envFile: typeof raw.envFile === "string" ? raw.envFile : null,
      httpPort: typeof raw.httpPort === "number" ? raw.httpPort : null,
      logFile: typeof raw.logFile === "string" ? raw.logFile : "",
    }
  } catch {
    return null
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function tailText(filePath: string, maxLines = 20): string {
  if (!existsSync(filePath)) return ""
  try {
    const lines = readFileSync(filePath, "utf8").split(/\r?\n/).filter(Boolean)
    return lines.slice(-maxLines).join("\n").replace(SECRET_LIKE, "[REDACTED]")
  } catch {
    return ""
  }
}

async function probeHealth(port: number, fetchImpl: typeof fetch): Promise<{ reachable: boolean; nodeId?: string; status?: number }> {
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/v1/health`, {
      method: "GET",
      signal: AbortSignal.timeout(2_000),
    })
    if (!res.ok) return { reachable: false, status: res.status }
    const json = (await res.json().catch(() => null)) as { node_id?: string } | null
    return { reachable: true, status: res.status, ...(json?.node_id ? { nodeId: json.node_id } : {}) }
  } catch {
    return { reachable: false }
  }
}

export async function startNode(options: StartNodeOptions = {}) {
  const env = options.env ?? process.env
  const paths = resolveNodePaths(options.runDir, env)
  const existing = readPidRecord(paths.pidFile)
  if (existing && isProcessAlive(existing.pid)) {
    return {
      status: "already_running" as const,
      pid: existing.pid,
      logFile: existing.logFile || paths.logFile,
      httpPort: existing.httpPort,
      message: `Agent 节点已在运行中 (pid=${existing.pid})`,
    }
  }
  if (existsSync(paths.pidFile)) {
    rmSync(paths.pidFile, { force: true })
  }

  mkdirSync(paths.runDir, { recursive: true })
  const envFile = resolveEnvFile(options.envFile, env)
  const httpPort = readHttpPortHint(envFile, env)
  const entrypoint = path.resolve(options.entrypoint ?? DEFAULT_ENTRYPOINT)
  const tsxCliPath = path.resolve(options.tsxCliPath ?? DEFAULT_TSX_CLI)
  const execPath = options.execPath ?? process.execPath

  if (!existsSync(entrypoint)) throw new Error(`找不到入口文件：${entrypoint}`)

  const isCustomNodeScript = options.entrypoint !== undefined && entrypoint.endsWith(".js") && options.tsxCliPath === undefined
  const spawnArgs = isCustomNodeScript
    ? [entrypoint]
    : [
        tsxCliPath,
        ...(envFile && existsSync(envFile) ? [`--env-file-if-exists=${envFile}`] : []),
        entrypoint,
      ]
  if (!isCustomNodeScript && !existsSync(tsxCliPath)) {
    throw new Error(`找不到 tsx CLI (${tsxCliPath})，请先在仓库根目录执行 npm install`)
  }

  const logFd = openSync(paths.logFile, "a")
  let child: ChildProcess
  try {
    child = spawn(execPath, spawnArgs, {
      cwd: options.cwd ?? REPO_ROOT,
      env,
      detached: true,
      stdio: ["ignore", logFd, logFd],
    })
  } finally {
    closeSync(logFd)
  }

  if (!child.pid) throw new Error("无法获取后台子进程 PID")
  const pid = child.pid
  trackedChildren.set(pid, child)
  child.once("exit", () => trackedChildren.delete(pid))
  child.unref()

  const record: NodePidRecord = {
    pid,
    startedAt: new Date().toISOString(),
    envFile: envFile && existsSync(envFile) ? envFile : null,
    httpPort,
    logFile: paths.logFile,
  }
  writeFileSync(paths.pidFile, `${JSON.stringify(record, null, 2)}\n`, "utf8")

  const observeMs = options.observeMs ?? 1_500
  const startedAt = Date.now()
  while (Date.now() - startedAt < observeMs) {
    if (!isProcessAlive(pid)) {
      rmSync(paths.pidFile, { force: true })
      const tail = tailText(paths.logFile, 25)
      throw new Error(`Agent 节点启动后立即退出 (pid=${pid})${tail ? `，最近日志：\n${tail}` : ""}`)
    }
    await sleep(100)
  }

  let health: { reachable: boolean; nodeId?: string } | null = null
  if (httpPort) {
    const fetchImpl = options.fetchImpl ?? fetch
    const healthWaitMs = options.healthWaitMs ?? 3_000
    const deadline = Date.now() + healthWaitMs
    while (Date.now() < deadline) {
      if (!isProcessAlive(pid)) {
        rmSync(paths.pidFile, { force: true })
        const tail = tailText(paths.logFile, 25)
        throw new Error(`Agent 节点在健康检查期间退出 (pid=${pid})${tail ? `，最近日志：\n${tail}` : ""}`)
      }
      const probe = await probeHealth(httpPort, fetchImpl)
      if (probe.reachable) {
        health = probe
        break
      }
      await sleep(200)
    }
    if (!health) health = { reachable: false }
  }

  return {
    status: "started" as const,
    pid,
    logFile: paths.logFile,
    httpPort,
    health,
    message: `Agent 节点已后台启动 (pid=${pid})`,
  }
}

export async function stopNode(options: StopNodeOptions = {}) {
  const paths = resolveNodePaths(options.runDir)
  const record = readPidRecord(paths.pidFile)
  if (!record) {
    if (existsSync(paths.pidFile)) rmSync(paths.pidFile, { force: true })
    return { status: "not_running" as const, pid: null, message: "未发现运行中的 Agent 节点" }
  }
  if (!isProcessAlive(record.pid)) {
    rmSync(paths.pidFile, { force: true })
    return { status: "stale_cleaned" as const, pid: record.pid, message: `已清理失效 PID 文件 (pid=${record.pid})` }
  }

  signalProcess(record.pid, "SIGTERM")
  const timeoutMs = options.timeoutMs ?? 15_000
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(record.pid)) {
      rmSync(paths.pidFile, { force: true })
      return { status: "stopped" as const, pid: record.pid, forced: false, message: `Agent 节点已优雅停止 (pid=${record.pid})` }
    }
    await sleep(150)
  }

  if (options.force) {
    signalProcess(record.pid, "SIGKILL")
    const killDeadline = Date.now() + 2_000
    while (Date.now() < killDeadline) {
      if (!isProcessAlive(record.pid)) break
      await sleep(100)
    }
    rmSync(paths.pidFile, { force: true })
    return { status: "stopped" as const, pid: record.pid, forced: true, message: `Agent 节点已强制停止 (pid=${record.pid})` }
  }

  return {
    status: "timeout" as const,
    pid: record.pid,
    forced: false,
    message: `等待 Agent 节点退出超时 (pid=${record.pid}，进行中的回合可能尚未落库；可稍后再试或加 --force)`,
  }
}

export async function restartNode(options: StartNodeOptions & StopNodeOptions = {}) {
  const stopped = await stopNode({ runDir: options.runDir, timeoutMs: options.timeoutMs, force: options.force })
  if (stopped.status === "timeout") {
    throw new Error(stopped.message)
  }
  return startNode(options)
}

export async function statusNode(options: StatusNodeOptions = {}) {
  const env = options.env ?? process.env
  const paths = resolveNodePaths(options.runDir, env)
  const record = readPidRecord(paths.pidFile)
  const running = record ? isProcessAlive(record.pid) : false
  const envFile = record?.envFile ?? resolveEnvFile(options.envFile, env)
  const httpPort = record?.httpPort ?? readHttpPortHint(envFile, env)
  const health = httpPort ? await probeHealth(httpPort, options.fetchImpl ?? fetch) : null

  return {
    running,
    stalePidFile: Boolean(record && !running),
    pid: record?.pid ?? null,
    startedAt: record?.startedAt ?? null,
    envFile: envFile && existsSync(envFile) ? envFile : null,
    logFile: record?.logFile || paths.logFile,
    logExists: existsSync(record?.logFile || paths.logFile),
    httpPort,
    health,
  }
}

export function readNodeLogs(options: LogsNodeOptions = {}): { logFile: string; lines: string[] } {
  const paths = resolveNodePaths(options.runDir)
  if (!existsSync(paths.logFile)) return { logFile: paths.logFile, lines: [] }
  const maxLines = Math.max(1, options.lines ?? 80)
  const all = readFileSync(paths.logFile, "utf8").split(/\r?\n/)
  if (all.at(-1) === "") all.pop()
  return { logFile: paths.logFile, lines: all.slice(-maxLines) }
}

function parseCliFlags(argv: string[]) {
  const cmd = argv[0] ?? "status"
  let envFile: string | undefined
  let lines = 80
  let follow = false
  let force = false

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === "--env" && argv[i + 1]) {
      envFile = argv[++i]
    } else if (arg === "--lines" && argv[i + 1]) {
      const n = Number(argv[++i])
      if (Number.isInteger(n) && n > 0) lines = n
    } else if (arg === "-f" || arg === "--follow") {
      follow = true
    } else if (arg === "--force") {
      force = true
    }
  }
  return { cmd, envFile, lines, follow, force }
}

async function followLogs(logFile: string, initialLines: number): Promise<void> {
  const initial = readNodeLogs({ lines: initialLines })
  for (const line of initial.lines) console.log(line)
  let offset = existsSync(logFile) ? statSync(logFile).size : 0

  await new Promise<void>((resolve) => {
    const readNew = () => {
      if (!existsSync(logFile)) return
      const size = statSync(logFile).size
      if (size < offset) offset = 0
      if (size > offset) {
        const buf = readFileSync(logFile)
        process.stdout.write(buf.subarray(offset).toString("utf8"))
        offset = size
      }
    }
    watchFile(logFile, { interval: 300 }, readNew)
    const done = () => {
      unwatchFile(logFile, readNew)
      resolve()
    }
    process.once("SIGINT", done)
    process.once("SIGTERM", done)
  })
}

async function main() {
  const { cmd, envFile, lines, follow, force } = parseCliFlags(process.argv.slice(2))
  switch (cmd) {
    case "start": {
      const res = await startNode({ envFile })
      console.log(res.message)
      console.log(`日志文件：${res.logFile}`)
      if (res.status === "started" && res.httpPort) {
        console.log(
          res.health?.reachable
            ? `HTTP /v1/health 就绪：http://127.0.0.1:${res.httpPort}/v1/health`
            : `HTTP 端口 ${res.httpPort} 尚未就绪，可用 npm run node:logs 查看启动日志`,
        )
      }
      return
    }
    case "stop": {
      const res = await stopNode({ force })
      console.log(res.message)
      if (res.status === "timeout") process.exitCode = 1
      return
    }
    case "restart": {
      const res = await restartNode({ envFile, force })
      console.log(res.message)
      console.log(`日志文件：${res.logFile}`)
      return
    }
    case "status": {
      const st = await statusNode({ envFile })
      console.log(`运行状态：${st.running ? `运行中 (pid=${st.pid})` : st.stalePidFile ? `已停止（检测到失效 PID ${st.pid}）` : "未运行"}`)
      if (st.startedAt) console.log(`启动时间：${st.startedAt}`)
      console.log(`环境文件：${st.envFile ?? "未检测到（使用进程环境）"}`)
      console.log(`日志文件：${st.logFile}${st.logExists ? "" : "（尚未生成）"}`)
      if (st.httpPort) {
        const h = st.health?.reachable ? `在线 (${st.health.nodeId ?? "ok"})` : "不可达"
        console.log(`HTTP 健康检查 (127.0.0.1:${st.httpPort}/v1/health)：${h}`)
      }
      return
    }
    case "logs": {
      const paths = resolveNodePaths()
      if (follow) {
        await followLogs(paths.logFile, lines)
        return
      }
      const out = readNodeLogs({ lines })
      if (!out.lines.length) {
        console.log(`暂无日志 (${out.logFile})`)
        return
      }
      console.log(out.lines.join("\n"))
      return
    }
    default:
      throw new Error(`未知子命令：${cmd}（支持 start | stop | restart | status | logs）`)
  }
}

const isEntrypoint = Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
if (isEntrypoint) {
  main().catch((error) => {
    console.error("node-ctl error:", error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}

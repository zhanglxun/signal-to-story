/**
 * Isolated workspace runner for local Pro CLIs (gemini, codex, agy) used by Portrait Studio jobs.
 *
 * Security invariants:
 * - Child env is filtered through `buildAcpEnv` (never leaks SENSE_*, SUPABASE_*, *_API_KEY, *_TOKEN, *_SECRET).
 * - Prompt always travels over stdin (or controlled arg when required), inside an isolated `0700` temp directory
 *   containing only `refs/`, `skill/`, `order.json`, and `outputs/`.
 */
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"

import { buildAcpEnv } from "./acp-registry"

export type PortraitCliKey = "gemini" | "codex" | "agy"

export interface PortraitCliRunInput {
  cliKey: PortraitCliKey
  cwd: string
  prompt: string
  /** Relative paths under cwd pointing to reference images (e.g. refs/01_bride.jpg). */
  refRelPaths: string[]
  timeoutMs?: number
  signal?: AbortSignal
}

export interface PortraitCliRunResult {
  stdout: string
  stderr: string
  exitCode: number
}

export interface PortraitCliExecutor {
  run(input: PortraitCliRunInput): Promise<PortraitCliRunResult>
}

const DEFAULT_TIMEOUT_MS = 300_000
const MAX_OUTPUT_BYTES = 1024 * 1024

function commandSpecFor(
  cliKey: PortraitCliKey,
  refRelPaths: string[],
  cwd: string,
  env: Record<string, string | undefined>,
): { command: string; args: string[]; extraEnv: string[] } {
  const upper = cliKey.toUpperCase()
  const customCmd = env[`SENSE_PORTRAIT_${upper}_COMMAND`]?.trim()
  const customArgs = env[`SENSE_PORTRAIT_${upper}_ARGS`]?.trim()
  if (customCmd && customArgs) {
    return {
      command: customCmd,
      args: customArgs.split(/\s+/).filter(Boolean),
      extraEnv: ["CODEX_HOME", "GEMINI_DIR", "GOOGLE_CLOUD_PROJECT"],
    }
  }

  if (cliKey === "codex") {
    const imageArgs: string[] = []
    for (const rel of refRelPaths) {
      const abs = path.resolve(cwd, rel)
      if (existsSync(abs)) imageArgs.push("-i", abs)
    }
    return {
      command: customCmd || "codex",
      args: ["exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "--color", "never", ...imageArgs, "-"],
      extraEnv: ["CODEX_HOME"],
    }
  }

  if (cliKey === "agy") {
    return {
      command: customCmd || "agy",
      args: ["-p"],
      extraEnv: ["GEMINI_DIR"],
    }
  }

  // gemini CLI (default)
  return {
    command: customCmd || "gemini",
    args: ["--approval-mode", "auto_edit"],
    extraEnv: ["GEMINI_DIR", "GOOGLE_CLOUD_PROJECT"],
  }
}

export class LocalPortraitCliExecutor implements PortraitCliExecutor {
  private readonly baseEnv: Record<string, string | undefined>
  constructor(baseEnv: Record<string, string | undefined> = process.env) {
    this.baseEnv = baseEnv
  }

  async run(input: PortraitCliRunInput): Promise<PortraitCliRunResult> {
    const spec = commandSpecFor(input.cliKey, input.refRelPaths, input.cwd, this.baseEnv)
    const childEnv = buildAcpEnv(this.baseEnv, spec.extraEnv)
    const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS

    return new Promise<PortraitCliRunResult>((resolve, reject) => {
      const child = spawn(spec.command, spec.args, {
        cwd: input.cwd,
        env: childEnv,
        stdio: ["pipe", "pipe", "pipe"],
      })

      let stdout = ""
      let stderr = ""
      let settled = false

      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        input.signal?.removeEventListener("abort", onAbort)
        fn()
      }

      const killChild = () => {
        try {
          child.kill("SIGTERM")
        } catch {
          // ignore
        }
      }

      const onAbort = () => {
        killChild()
        finish(() => reject(new Error("任务已取消")))
      }

      const timer = setTimeout(() => {
        killChild()
        finish(() => reject(new Error(`本地 CLI (${input.cliKey}) 执行超时（>${Math.round(timeoutMs / 1000)}s）`)))
      }, timeoutMs)

      if (input.signal?.aborted) {
        onAbort()
        return
      }
      input.signal?.addEventListener("abort", onAbort, { once: true })

      child.stdout.on("data", (chunk: Buffer) => {
        if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.toString("utf8")
      })
      child.stderr.on("data", (chunk: Buffer) => {
        if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.toString("utf8")
      })

      child.on("error", (err) => {
        const msg =
          (err as NodeJS.ErrnoException).code === "ENOENT"
            ? `本机未找到 ${spec.command} 可执行文件，请确认已安装并加入 PATH`
            : `启动 ${spec.command} 失败：${err.message}`
        finish(() => reject(new Error(msg)))
      })

      child.on("close", (code) => {
        finish(() => resolve({ stdout, stderr, exitCode: code ?? 1 }))
      })

      child.stdin.write(input.prompt)
      child.stdin.end()
    })
  }
}

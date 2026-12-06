import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { isProcessAlive, readNodeLogs, startNode, statusNode, stopNode } from "./node-ctl"

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs) {
    await stopNode({ runDir: dir, force: true, timeoutMs: 1_000 }).catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
  dirs.length = 0
})

function makeTempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "node-ctl-test-"))
  dirs.push(dir)
  return dir
}

describe("node-ctl lifecycle", () => {
  it("starts a background worker, prevents duplicate start, reports status/logs, and stops gracefully", async () => {
    const dir = makeTempDir()
    const runDir = path.join(dir, "run")
    const fakeWorker = path.join(dir, "fake-worker.js")
    writeFileSync(
      fakeWorker,
      `
      console.log("worker booted");
      process.on("SIGTERM", () => {
        console.log("worker got SIGTERM");
        setTimeout(() => process.exit(0), 50);
      });
      setInterval(() => {}, 1000);
      `,
      "utf8",
    )

    const started = await startNode({
      runDir,
      entrypoint: fakeWorker,
      envFile: null,
      observeMs: 250,
    })
    expect(started.status).toBe("started")
    expect(isProcessAlive(started.pid)).toBe(true)

    const dup = await startNode({
      runDir,
      entrypoint: fakeWorker,
      envFile: null,
      observeMs: 100,
    })
    expect(dup.status).toBe("already_running")
    expect(dup.pid).toBe(started.pid)

    const st = await statusNode({ runDir, envFile: null })
    expect(st).toMatchObject({ running: true, pid: started.pid, stalePidFile: false })

    const logs = readNodeLogs({ runDir, lines: 10 })
    expect(logs.lines.join("\n")).toContain("worker booted")

    const stopped = await stopNode({ runDir, timeoutMs: 3_000 })
    expect(stopped).toMatchObject({ status: "stopped", pid: started.pid, forced: false })
    expect(existsSync(path.join(runDir, "agent-worker.pid"))).toBe(false)
    expect(isProcessAlive(started.pid)).toBe(false)

    const afterStopLogs = readNodeLogs({ runDir, lines: 10 })
    expect(afterStopLogs.lines.join("\n")).toContain("worker got SIGTERM")
  })

  it("cleans stale PID files and surfaces immediate crash logs on start failure", async () => {
    const dir = makeTempDir()
    const runDir = path.join(dir, "run")
    const pidFile = path.join(runDir, "agent-worker.pid")
    const crashWorker = path.join(dir, "crash-worker.js")
    writeFileSync(
      crashWorker,
      `console.error("fatal startup error sk-secret-should-be-redacted-12345"); process.exit(2);`,
      "utf8",
    )

    // Write a stale PID record first
    const first = await stopNode({ runDir })
    expect(first.status).toBe("not_running")

    await expect(
      startNode({ runDir, entrypoint: crashWorker, envFile: null, observeMs: 500 }),
    ).rejects.toThrow(/启动后立即退出/)

    expect(existsSync(pidFile)).toBe(false)
    expect(readFileSync(path.join(runDir, "agent-worker.log"), "utf8")).toContain("fatal startup error")

    // Verify stale PID cleanup directly
    writeFileSync(pidFile, JSON.stringify({ pid: 999999, startedAt: "", envFile: null, httpPort: null, logFile: "" }), "utf8")
    const st = await statusNode({ runDir, envFile: null })
    expect(st.running).toBe(false)
    expect(st.stalePidFile).toBe(true)
    const cleaned = await stopNode({ runDir })
    expect(cleaned.status).toBe("stale_cleaned")
    expect(existsSync(pidFile)).toBe(false)
  })
})

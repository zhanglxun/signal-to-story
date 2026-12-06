/**
 * The only place the ACP side reads the environment (the driver and registry take options).
 *
 *   SENSE_ACP_CLIS               comma-separated CLI keys to enable on this node, e.g. "agy,opencode,grok"
 *   SENSE_ACP_<KEY>_COMMAND      override the adapter binary (KEY upper-cased, "-" → "_")
 *   SENSE_ACP_<KEY>_ARGS         override the adapter arguments (space-separated)
 *   SENSE_ACP_<KEY>_LABEL        override the display label
 *   SENSE_ACP_<KEY>_VERIFIED     override verified status ("true" | "false")
 *   SENSE_ACP_TMPDIR             parent of the per-session working directories (default: os.tmpdir())
 */
import { tmpdir } from "node:os"

import { type AcpCliSpec, AcpRegistry } from "./acp-registry"
import { AcpSessionDriver } from "./acp-driver"

export const KNOWN_ACP_CLIS: Record<string, AcpCliSpec> = {
  // Verified on opencode v2.4.4 (`opencode acp`: initialize -> protocolVersion 1, loadSession: true).
  opencode: { cliKey: "opencode", command: "opencode", args: ["acp"], label: "OpenCode CLI（本机 ACP）", verified: true },
  // Verified on agy 1.5.25 (`agy acp --sandbox`: initialize -> protocolVersion 1, loadSession: true).
  agy: { cliKey: "agy", command: "agy", args: ["acp", "--sandbox"], extraEnv: ["GEMINI_DIR"], label: "Antigravity CLI（本机 ACP）", verified: true },
  // Verified on grok 1.0.104 (`grok agent --no-leader stdio` + `GROK_SANDBOX=workspace`: initialize -> protocolVersion 1, loadSession: true).
  grok: {
    cliKey: "grok",
    command: "grok",
    args: ["agent", "--no-leader", "stdio"],
    extraEnv: ["GROK_SANDBOX"],
    defaultEnv: { GROK_SANDBOX: "workspace" },
    label: "Grok CLI（本机 ACP）",
    verified: true,
  },
  // @agentclientprotocol/codex-acp adapter (`npm i -g @agentclientprotocol/codex-acp`); unavailable until installed on PATH.
  codex: { cliKey: "codex", command: "codex-acp", args: [], extraEnv: ["CODEX_HOME"], label: "Codex CLI（本机 ACP）", verified: true },
  // @agentclientprotocol/claude-agent-acp adapter (`npm i -g @agentclientprotocol/claude-agent-acp`); unavailable until installed on PATH.
  claude: { cliKey: "claude", command: "claude-agent-acp", args: [], label: "Claude Code CLI（本机 ACP）", verified: true },
}

function optionalBool(raw: string | undefined, key: string): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined
  if (/^(1|true|yes|on)$/i.test(raw.trim())) return true
  if (/^(0|false|no|off)$/i.test(raw.trim())) return false
  throw new Error(`${key} 应为 true 或 false`)
}

export function readAcpCliSpecs(env: Record<string, string | undefined>): AcpCliSpec[] {
  const keys = (env.SENSE_ACP_CLIS ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  return keys.map((key) => {
    const known = KNOWN_ACP_CLIS[key]
    const envKey = key.toUpperCase().replace(/-/g, "_")
    const command = env[`SENSE_ACP_${envKey}_COMMAND`]?.trim() || known?.command
    if (!command) throw new Error(`SENSE_ACP_CLIS 中的 ${key} 不是已知 CLI，请设置 SENSE_ACP_${envKey}_COMMAND`)
    const argsOverride = env[`SENSE_ACP_${envKey}_ARGS`]
    const args = argsOverride !== undefined ? argsOverride.split(/\s+/).filter(Boolean) : (known?.args ?? [])
    const label = env[`SENSE_ACP_${envKey}_LABEL`]?.trim() || known?.label
    const verified = optionalBool(env[`SENSE_ACP_${envKey}_VERIFIED`], `SENSE_ACP_${envKey}_VERIFIED`) ?? known?.verified ?? false
    return {
      ...(known ?? { cliKey: key }),
      cliKey: key,
      command,
      args,
      ...(label ? { label } : {}),
      verified,
    }
  })
}

/** Builds the node's ACP registry and one driver per enabled CLI; installs the exit cleanup hooks. */
export function createAcpRuntime(options: { nodeId: string; clis: AcpCliSpec[]; env?: Record<string, string | undefined> }) {
  const env = options.env ?? process.env
  const registry = new AcpRegistry({
    nodeId: options.nodeId,
    clis: options.clis,
    baseEnv: env,
    tempRoot: env.SENSE_ACP_TMPDIR?.trim() || tmpdir(),
  })
  registry.installExitHooks()
  const drivers = options.clis.map((cli) => new AcpSessionDriver({ registry, cliKey: cli.cliKey }))
  return { registry, drivers }
}

/** Convenience wrapper that reads `SENSE_ACP_CLIS` directly from env. */
export function createAcpRuntimeFromEnv(options: { nodeId: string; env?: Record<string, string | undefined> }) {
  const env = options.env ?? process.env
  return createAcpRuntime({ nodeId: options.nodeId, clis: readAcpCliSpecs(env), env })
}

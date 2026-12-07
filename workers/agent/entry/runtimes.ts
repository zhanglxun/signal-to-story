/**
 * Which driver runs a chat turn (docs/modules/chat.md 6.3): `api:*` through runtime-registry
 * (PiCloudDriver), `acp:*` through drivers/acp-config + acp-registry, and `exec:*` through
 * drivers/pi-rpc-driver. Tests inject their own resolver.
 */
import type { AgentSessionDriver } from "../loop/chat/driver"
import type { ResolvedRuntime } from "../handlers/chat-turn"
import type { AcpCliSpec, AcpRegistry } from "../drivers/acp-registry"
import type { CliJsonlRegistry, CliJsonlSpec } from "../drivers/cli-jsonl-driver"
import { isExecutableOnPath } from "../drivers/executable"
import type { PiRpcCliSpec, PiRpcRegistry } from "../drivers/pi-rpc-driver"
import { RUNTIME_ID_PATTERN, type RuntimeCatalogEntry, type RuntimeRegistry, type RuntimeStatus } from "../runtime-registry"

export type { ResolvedRuntime }
export type RuntimeAvailability = "ready" | "unknown" | "unavailable"

export interface ChatRuntimeResolver {
  availability(runtimeId: string): RuntimeAvailability
  /** A driver for one turn. Only called after availability() returned "ready". */
  create(runtimeId: string): ResolvedRuntime
  /**
   * Regenerating on a runtime that keeps its own session (ACP / Pi RPC) must start clean: close
   * the session's subprocess so the CLI does not continue on a context that still holds the replaced reply.
   */
  prepareRegenerate(sessionId: string, runtimeId: string): Promise<void>
}

export interface LocalCliCatalogOptions {
  commandExists?: (command: string) => boolean
  checkExecutable?: boolean
}

function resolveLocalCliStatus(cli: { command: string; verified?: boolean }, options?: LocalCliCatalogOptions): RuntimeStatus {
  const checker = options?.commandExists ?? (options?.checkExecutable ? (cmd: string) => isExecutableOnPath(cmd) : null)
  if (checker) {
    if (!checker(cli.command)) return "unavailable"
    return cli.verified ? "ready" : "unverified"
  }
  return cli.verified ? "ready" : "unverified"
}

/** Catalog entries for the node's ACP CLIs (`acp:<cliKey>`). */
export function acpCatalogEntries(clis: readonly AcpCliSpec[], options?: LocalCliCatalogOptions): RuntimeCatalogEntry[] {
  return clis
    .map((cli): RuntimeCatalogEntry => ({
      id: `acp:${cli.cliKey.toLowerCase()}`,
      kind: "acp",
      provider: cli.cliKey,
      model: cli.cliKey,
      label: (cli.label ?? `${cli.cliKey}（本机 ACP）`).slice(0, 120),
      capabilities: { streaming: true, reasoning: true, tools: false, sessions: true },
      status: resolveLocalCliStatus(cli, options),
    }))
    .filter((entry) => RUNTIME_ID_PATTERN.test(entry.id))
}

/** Catalog entries for local streaming RPC CLIs such as `pi --mode rpc` (`exec:<cliKey>`). */
export function piRpcCatalogEntries(clis: readonly PiRpcCliSpec[], options?: LocalCliCatalogOptions): RuntimeCatalogEntry[] {
  return clis
    .map((cli): RuntimeCatalogEntry => ({
      id: `exec:${cli.cliKey.toLowerCase()}`,
      kind: "exec",
      provider: cli.cliKey,
      model: cli.cliKey,
      label: (cli.label ?? `${cli.cliKey}（本机 RPC）`).slice(0, 120),
      capabilities: { streaming: true, reasoning: true, tools: false, sessions: true },
      status: resolveLocalCliStatus(cli, options),
    }))
    .filter((entry) => RUNTIME_ID_PATTERN.test(entry.id))
}

/** Catalog entries for local JSONL stream CLIs such as native `codex` and `claude` (`exec:<cliKey>`). */
export function cliJsonlCatalogEntries(clis: readonly CliJsonlSpec[], options?: LocalCliCatalogOptions): RuntimeCatalogEntry[] {
  return clis
    .map((cli): RuntimeCatalogEntry => ({
      id: `exec:${cli.cliKey.toLowerCase()}`,
      kind: "exec",
      provider: cli.cliKey,
      model: cli.cliKey,
      label: (cli.label ?? `${cli.cliKey}（本机原生）`).slice(0, 120),
      capabilities: { streaming: true, reasoning: true, tools: false, sessions: true },
      status: resolveLocalCliStatus(cli, options),
    }))
    .filter((entry) => RUNTIME_ID_PATTERN.test(entry.id))
}

export interface NodeRuntimeResolverOptions {
  registry: RuntimeRegistry
  acp?: { registry: AcpRegistry; drivers: AgentSessionDriver[] } | null
  piRpc?: { registry: PiRpcRegistry; drivers: AgentSessionDriver[] } | null
  cliJsonl?: { registry: CliJsonlRegistry; drivers: AgentSessionDriver[] } | null
  localStatuses?: ReadonlyMap<string, RuntimeStatus>
}

export class NodeRuntimeResolver implements ChatRuntimeResolver {
  private readonly registry: RuntimeRegistry
  private readonly acpRegistry: AcpRegistry | null
  private readonly acpDrivers: Map<string, AgentSessionDriver>
  private readonly piRpcRegistry: PiRpcRegistry | null
  private readonly piRpcDrivers: Map<string, AgentSessionDriver>
  private readonly cliJsonlRegistry: CliJsonlRegistry | null
  private readonly cliJsonlDrivers: Map<string, AgentSessionDriver>
  private readonly localStatuses: ReadonlyMap<string, RuntimeStatus> | null
  private readonly limits: Map<string, { contextWindow: number | null; maxOutputTokens: number | null }>

  constructor(options: NodeRuntimeResolverOptions) {
    this.registry = options.registry
    this.acpRegistry = options.acp?.registry ?? null
    this.acpDrivers = new Map((options.acp?.drivers ?? []).map((d) => [d.runtimeId, d]))
    this.piRpcRegistry = options.piRpc?.registry ?? null
    this.piRpcDrivers = new Map((options.piRpc?.drivers ?? []).map((d) => [d.runtimeId, d]))
    this.cliJsonlRegistry = options.cliJsonl?.registry ?? null
    this.cliJsonlDrivers = new Map((options.cliJsonl?.drivers ?? []).map((d) => [d.runtimeId, d]))
    this.localStatuses = options.localStatuses ?? null
    this.limits = new Map(
      options.registry.buildCatalog().runtimes.map((r) => [r.id, { contextWindow: r.context_window ?? null, maxOutputTokens: r.max_output_tokens ?? null }]),
    )
  }

  availability(runtimeId: string): RuntimeAvailability {
    if (runtimeId.startsWith("acp:")) {
      if (!this.acpDrivers.has(runtimeId)) return "unknown"
      if (this.localStatuses?.has(runtimeId)) {
        return this.localStatuses.get(runtimeId) === "ready" ? "ready" : "unavailable"
      }
      return "ready"
    }
    if (runtimeId.startsWith("exec:")) {
      if (!this.piRpcDrivers.has(runtimeId) && !this.cliJsonlDrivers.has(runtimeId)) return "unknown"
      if (this.localStatuses?.has(runtimeId)) {
        return this.localStatuses.get(runtimeId) === "ready" ? "ready" : "unavailable"
      }
      return "ready"
    }
    if (!this.registry.has(runtimeId)) return "unknown"
    return this.registry.isReady(runtimeId) ? "ready" : "unavailable"
  }

  create(runtimeId: string): ResolvedRuntime {
    const acp = this.acpDrivers.get(runtimeId)
    if (acp) return { driver: acp, kind: "acp", contextWindow: null, maxOutputTokens: null }
    const piRpc = this.piRpcDrivers.get(runtimeId)
    if (piRpc) return { driver: piRpc, kind: "exec", contextWindow: null, maxOutputTokens: null }
    const cliJsonl = this.cliJsonlDrivers.get(runtimeId)
    if (cliJsonl) return { driver: cliJsonl, kind: "exec", contextWindow: null, maxOutputTokens: null }
    const limits = this.limits.get(runtimeId)
    return { driver: this.registry.createDriver(runtimeId), kind: "api", contextWindow: limits?.contextWindow ?? null, maxOutputTokens: limits?.maxOutputTokens ?? null }
  }

  async prepareRegenerate(sessionId: string, runtimeId?: string): Promise<void> {
    if (runtimeId?.startsWith("exec:")) {
      await Promise.all([this.piRpcRegistry?.dispose(sessionId), this.cliJsonlRegistry?.dispose(sessionId)])
      return
    }
    if (runtimeId?.startsWith("acp:")) {
      await this.acpRegistry?.dispose(sessionId)
      return
    }
    await Promise.all([this.acpRegistry?.dispose(sessionId), this.piRpcRegistry?.dispose(sessionId), this.cliJsonlRegistry?.dispose(sessionId)])
  }
}

import { describe, expect, it } from "vitest"

import {
  groupRuntimesByAccess,
  runtimeAccessMode,
  runtimeAccessTag,
  runtimeStatusHint,
} from "@/modules/chat/services/runtime-catalog-service"
import type { RuntimeEntry, RuntimeNodeCatalog } from "@/modules/chat/types"

const caps = { streaming: true, reasoning: false, tools: false, sessions: false }

function rt(partial: Partial<RuntimeEntry> & Pick<RuntimeEntry, "id" | "kind" | "label">): RuntimeEntry {
  return { provider: "p", model: "m", capabilities: caps, status: "ready", ...partial }
}

function node(runtimes: RuntimeEntry[]): RuntimeNodeCatalog {
  return {
    nodeId: "n1",
    nodeName: "本机",
    online: true,
    lastSeenAt: null,
    protocolVersion: 1,
    supportsHttpSse: true,
    httpEndpointHint: "http://localhost:8787",
    runtimes,
  }
}

describe("runtime access display", () => {
  it("treats every cloud API as pay-per-use, never as a subscription", () => {
    const unpriced = rt({ id: "api:deepseek:deepseek-chat", kind: "api", label: "DeepSeek" })
    expect(runtimeAccessMode(unpriced)).toBe("api")
    expect(runtimeAccessTag(unpriced)).toContain("按量计费")
    expect(runtimeAccessTag(unpriced)).not.toContain("订阅")
    expect(runtimeAccessTag({ ...unpriced, priced: true })).toBe("API · 按量计费")
  })

  it("labels ACP, RPC, and native JSONL CLIs as local subscriptions", () => {
    expect(runtimeAccessMode({ kind: "acp" })).toBe("local")
    expect(runtimeAccessMode({ kind: "exec" })).toBe("local")
    expect(runtimeAccessTag({ kind: "acp" })).toBe("ACP 协议 · 本机订阅")
    expect(runtimeAccessTag({ kind: "exec", provider: "pi" })).toBe("RPC 协议 · 本机订阅")
    expect(runtimeAccessTag({ kind: "exec", provider: "codex" })).toBe("原生 CLI · 本机订阅")
  })

  it("explains why a runtime is not ready", () => {
    expect(runtimeStatusHint({ kind: "api", status: "ready" })).toBeNull()
    expect(runtimeStatusHint({ kind: "api", status: "unavailable" })).toBe("缺少 Key")
    expect(runtimeStatusHint({ kind: "acp", status: "unavailable" })).toBe("未安装")
    expect(runtimeStatusHint({ kind: "acp", status: "unverified" })).toBe("待验证")
  })

  it("groups API before local CLIs, selectable entries first", () => {
    const groups = groupRuntimesByAccess(
      node([
        rt({ id: "acp:agy", kind: "acp", label: "Antigravity" }),
        rt({ id: "api:xai:grok-4", kind: "api", label: "Grok 4", status: "unavailable" }),
        rt({ id: "exec:pi", kind: "exec", label: "Pi" }),
        rt({ id: "api:qwen:q", kind: "api", label: "Qwen" }),
        rt({ id: "acp:codex", kind: "acp", label: "Codex", status: "unavailable" }),
      ])
    )
    expect(groups.map((g) => g.mode)).toEqual(["api", "local"])
    expect(groups[0].runtimes.map((r) => r.id)).toEqual(["api:qwen:q", "api:xai:grok-4"])
    expect(groups[1].runtimes.map((r) => r.id)).toEqual(["acp:agy", "exec:pi", "acp:codex"])
  })

  it("omits an empty group", () => {
    const groups = groupRuntimesByAccess(node([rt({ id: "acp:agy", kind: "acp", label: "A" })]))
    expect(groups.map((g) => g.mode)).toEqual(["local"])
  })
})

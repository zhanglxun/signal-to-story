import { describe, expect, it } from "vitest"

import {
  CHAT_GUARDRAILS,
  CHAT_PERSONA_PROMPTS,
  MAX_CUSTOM_PERSONA_CHARS,
  resolveChatSystemPrompt,
} from "./chat-turn"

describe("resolveChatSystemPrompt", () => {
  it("defaults to the general persona without topic-menu framing and keeps platform guardrails", () => {
    const prompt = resolveChatSystemPrompt(null, {})
    expect(prompt).toContain(CHAT_PERSONA_PROMPTS.general)
    expect(prompt).not.toContain("梳理选题方向")
    expect(prompt).toContain(CHAT_GUARDRAILS)
  })

  it("switches to preset personas from chat_sessions.runtime_config", () => {
    const editorial = resolveChatSystemPrompt({ persona_key: "editorial" }, {})
    expect(editorial).toContain(CHAT_PERSONA_PROMPTS.editorial)
    expect(editorial).toContain(CHAT_GUARDRAILS)

    const coding = resolveChatSystemPrompt({ persona_key: "coding" }, {})
    expect(coding).toContain(CHAT_PERSONA_PROMPTS.coding)
    expect(coding).toContain(CHAT_GUARDRAILS)
  })

  it("applies custom persona prompts while clamping length and keeping safety guardrails", () => {
    const longText = `你是架构评审专家\0${"x".repeat(MAX_CUSTOM_PERSONA_CHARS + 200)}`
    const custom = resolveChatSystemPrompt(
      { persona_key: "custom", custom_prompt: longText },
      {},
    )
    expect(custom).toContain("你是架构评审专家")
    expect(custom).not.toContain("\0")
    expect(custom).toContain(CHAT_GUARDRAILS)
    const [roleSection] = custom.split("\n\n平台安全规则")
    expect(roleSection.length).toBeLessThanOrEqual(MAX_CUSTOM_PERSONA_CHARS)
  })

  it("falls back to node env defaults when session has no explicit persona_key", () => {
    const byEnvPersona = resolveChatSystemPrompt({}, { SENSE_CHAT_DEFAULT_PERSONA: "research" })
    expect(byEnvPersona).toContain(CHAT_PERSONA_PROMPTS.research)

    const byEnvPrompt = resolveChatSystemPrompt({}, { SENSE_CHAT_SYSTEM_PROMPT: "你是知识库整理助手。" })
    expect(byEnvPrompt).toContain("你是知识库整理助手。")
    expect(byEnvPrompt).toContain(CHAT_GUARDRAILS)
  })
})

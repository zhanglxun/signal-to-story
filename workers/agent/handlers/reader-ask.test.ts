import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { articleReference, numberSections, readerSystemPrompt } from "./reader-ask"

const fixture = JSON.parse(readFileSync(new URL("../../../testing/fixtures/reader-sections.json", import.meta.url), "utf8")) as { markdown: string; sections: string[] }

describe("reader questions", () => {
  it("numbers the same headings as sense-site (testing/fixtures/reader-sections.json)", () => {
    const numbered = numberSections(fixture.markdown).split("\n").flatMap((l) => /^#+ \[(\d+)\] (.+)$/.exec(l)?.slice(1).join(" ") ?? [])
    expect(numbered.map((h) => h.replaceAll("`", ""))).toEqual(fixture.sections.map((s, i) => `${i + 1} ${s}`))
  })

  it("gives the model the published snapshot with its sources", () => {
    const block = articleReference({
      id: "a", organization_id: "o", published_title: "标题", published_body: "## 一\n正文", published_at: "2026-12-24",
      published_meta: { summary: "摘要", source_refs: [{ title: "来源", url: "https://example.com" }, null, "x"] },
    })
    expect(block.content).toContain("## [1] 一\n正文")
    expect(block.content).toContain("- 来源 https://example.com")
  })

  it("changes the length rule only", () => {
    expect(readerSystemPrompt("short")).toContain("150 字")
    expect(readerSystemPrompt("long")).toContain("900 字")
  })
})

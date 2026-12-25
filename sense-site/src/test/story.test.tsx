import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MarkdownView } from "@/components/site/markdown-view"
import { parseStoryBlock, storyCards, storyProblems } from "@/components/story/story-blocks"
import { estimateReadingMinutes } from "@/lib/format"
import { renderMarkdown } from "@/lib/markdown"
import { ReadingGuide } from "@/reader/reading-guide"

const fence = (kind: string, data: unknown) => "```story-" + kind + "\n" + JSON.stringify(data) + "\n```"
const switches = {
  title: "销售额",
  total: "合计",
  base: 100,
  unit: "元",
  items: [{ label: "退款", choices: [{ label: "扣", delta: 0 }, { label: "不扣", delta: 20 }] }],
}
const cards = {
  title: "带走",
  cards: ["甲", "乙", "丙"].map((s) => ({ section: s, tag: "行动", front: `正面${s}`, back: `背面${s}` })),
}
const show = (md: string) => render(<MarkdownView parts={renderMarkdown(md).parts} />)

describe("story figures", () => {
  it("draws figures between the paragraphs and keeps heading ids unique", () => {
    const md = ["## 同名", "前文", fence("switches", switches), "## 同名", "后文"].join("\n\n")
    show(md)
    expect(screen.getByRole("figure", { name: "销售额" })).toBeInTheDocument()
    expect(renderMarkdown(md).headings.map((h) => h.id)).toEqual(["同名", "同名-2"])
    expect(screen.getByTestId("markdown-body").textContent).toMatch(/前文[\s\S]*销售额[\s\S]*后文/)
  })

  it("recalculates a total when the reader changes a choice", () => {
    show(fence("switches", switches))
    fireEvent.click(screen.getByRole("button", { name: "不扣" }))
    expect(screen.getByRole("status")).toHaveTextContent("比开头的数字多 20元（20.0%）")
    fireEvent.click(screen.getByRole("button", { name: "恢复开头的选择" }))
    expect(screen.getByRole("status")).toHaveTextContent("这是开头给出的数字")
  })

  it("lets the reader stop a funnel at any step", () => {
    show(fence("funnel", { title: "漏斗", steps: [{ label: "投进", value: 40 }, { label: "认出", value: 0 }] }))
    fireEvent.click(screen.getByRole("button", { name: /投进/ }))
    const figure = screen.getByRole("figure", { name: "漏斗" })
    expect(figure.querySelectorAll('circle[data-off="false"]')).toHaveLength(40)
    fireEvent.click(within(figure).getByRole("button", { name: /认出/ }))
    expect(figure.querySelectorAll('circle[data-off="false"]')).toHaveLength(0)
  })

  it("shows text as text and never draws invalid data", () => {
    const { container } = show(
      [
        fence("prompt", { title: "<img src=x onerror=alert(1)>", text: "<script>alert(1)</script>" }),
        fence("prompt", { title: "多余字段", text: "x", html: "<b>" }),
        "```story-bars\nnot json\n```",
        "```story-iframe\n{}\n```",
      ].join("\n\n")
    )
    expect(screen.getAllByRole("figure")).toHaveLength(1)
    expect(container.querySelector("script, img, iframe")).toBeNull()
    expect(container).not.toHaveTextContent("not json")
  })

  it("explains what is wrong with a figure", () => {
    expect(storyProblems(fence("constructor", {}))).toEqual(["不支持的图卡类型 constructor"])
    expect(storyProblems("```story-bars\n{\n```")[0]).toContain("不是有效的 JSON")
    expect(storyProblems(fence("cards", cards))).toHaveLength(3)
    expect(storyProblems(["## 甲", "## 乙", "## 丙", fence("cards", cards)].join("\n\n"))).toEqual([])
    expect(storyProblems("> " + fence("prompt", { title: "a", text: "b" }).replaceAll("\n", "\n> "))).toEqual(["图卡不能放在列表或引用里"])
    expect(
      parseStoryBlock("story-funnel", JSON.stringify({ title: "a", steps: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }))
    ).toHaveProperty("error")
  })

  it("draws a scene built from nested blocks", () => {
    const view = {
      t: "tabs",
      tabs: [
        { label: "全貌", view: { t: "stack", items: [{ t: "stat", value: "25%", label: "对得上" }, { t: "dots", total: 4, on: 1, label: "一致" }] } },
        {
          label: "关系",
          view: {
            t: "graph",
            nodes: [{ id: "a", col: 1, row: 1, text: "旧系统" }, { id: "b", col: 2, row: 1, text: "新系统" }],
            edges: [{ from: "a", to: "b", text: "比对" }],
          },
        },
        { label: "猜", view: { t: "guess", ask: "多少？", options: ["一成", "四成"], answer: 1, view: { t: "text", text: "揭晓" } } },
      ],
    }
    show(fence("scene", { title: "拼装", view }))
    expect(screen.getByText("25%")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "关系" }))
    expect(screen.getByText("新系统")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "猜" }))
    expect(screen.queryByText("揭晓")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "一成" }))
    expect(screen.getByText("揭晓")).toBeInTheDocument()
    expect(screen.getByText("答案是「四成」")).toBeInTheDocument()
  })

  it.each([
    [{ t: "iframe", src: "x" }, "不支持的积木"],
    [{ t: "constructor" }, "不支持的积木"],
    [{ t: "stat", value: "1", label: "a", html: "<b>" }, "不认识的字段"],
    [{ t: "matrix", cols: ["a", "b"], rows: [{ label: "x", cells: [{ text: "1" }, { text: "2" }, { text: "3" }] }, { label: "y", cells: [{ text: "1" }, { text: "2" }] }] }, "每行格数"],
    [{ t: "graph", nodes: [{ id: "a", col: 1, row: 1, text: "a" }, { id: "b", col: 2, row: 1, text: "b" }], edges: [{ from: "a", to: "z" }] }, "不存在的节点"],
    [Array.from({ length: 30 }).reduce<object>((v) => ({ t: "box", items: [v] }), { t: "text", text: "x" }), "太深"],
  ])("rejects a broken scene %#", (view, message) => {
    expect(storyProblems(fence("scene", { title: "a", view }))[0]).toContain(message)
  })

  it("does not count figure data as reading time", () => {
    const long = { title: "长", text: "字".repeat(3000) }
    expect(estimateReadingMinutes("正文\n\n" + fence("prompt", long))).toBe(1)
  })
})

describe("ReadingGuide", () => {
  let top: Record<string, number>
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
    top = { 甲: 900, 乙: 1800, 丙: 2700 }
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: top[this.id] ?? 0 } as DOMRect
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  const scroll = (by: number) => {
    for (const k of Object.keys(top)) top[k] -= by
    fireEvent.scroll(window)
    act(() => void vi.advanceTimersByTime(20))
  }

  it("marks the current section and hands out a card for each finished one", () => {
    const md = ["## 甲", "## 乙", "## 丙", fence("cards", cards)].join("\n\n")
    const { headings, parts } = renderMarkdown(md)
    render(
      <>
        <ReadingGuide headings={headings} cards={storyCards(md)} />
        <MarkdownView parts={parts} />
      </>
    )
    const tray = screen.getByRole("button", { name: /张卡/ })
    expect(tray).toHaveAccessibleName(/^已收 0 \/ 3/)
    scroll(900)
    const toc = screen.getByRole("navigation", { name: "本文目录" })
    expect(within(toc).getByRole("link", { name: /甲/ })).toHaveAttribute("aria-current", "true")
    expect(tray).toHaveAccessibleName(/^已收 0 \/ 3/)
    scroll(900)
    act(() => void vi.advanceTimersByTime(20))
    expect(tray).toHaveAccessibleName(/^已收 1 \/ 3/)
    expect(tray).toHaveTextContent("正面甲")
    scroll(-900)
    expect(tray).toHaveAccessibleName(/^已收 1 \/ 3/)
  })

  it("stays away from short articles", () => {
    const { container } = render(<ReadingGuide headings={renderMarkdown("## 一").headings} cards={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

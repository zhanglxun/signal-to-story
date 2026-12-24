import { readFileSync } from "node:fs"

import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AppProviders } from "@/app/providers"
import { linkSections } from "@/features/ask/sections"
import {
  AskError,
  DENIED,
  readEvents,
  setAskServiceForTests,
  type AskService,
} from "@/features/ask/service"
import {
  paperFor,
  parseSettings,
  resetReadingForTests,
} from "@/features/reading/settings"
import { renderMarkdown } from "@/lib/markdown"
import { ReaderTools } from "@/reader/reader-tools"
import { MarkdownView } from "@/components/site/markdown-view"
import { ReaderShell } from "@/reader/shell"

import { fakeMembership, makeAuth, reader, testQueryClient } from "./membership-fake"
import { setMembershipServiceForTests } from "@/features/membership/service"

const fixture = JSON.parse(
  readFileSync("../testing/fixtures/reader-sections.json", "utf8"),
) as { markdown: string; sections: string[] }
const { headings, parts } = renderMarkdown("## 甲\n\n第一段正文\n\n## 乙\n\n后文")

function fakeAsk(overrides: Partial<AskService> = {}) {
  const defaults = {
    canAsk: vi.fn(async () => true),
    history: vi.fn(async () => ({ sessionId: null, messages: [] })),
    ask: vi.fn(async (r: Parameters<AskService["ask"]>[0]) => {
      r.onStart("job-1", "s-1")
      r.onText("可以 [2]。")
      return { messageId: "m-1", status: "completed" as const }
    }),
    cancel: vi.fn(async () => undefined),
  } satisfies AskService
  return { ...defaults, ...overrides } as typeof defaults
}

function open(service = fakeAsk(), auth = makeAuth({ user: reader })) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
  setAskServiceForTests(service)
  setMembershipServiceForTests(fakeMembership())
  render(
    <MemoryRouter initialEntries={["/content/x"]}>
      <AppProviders auth={auth} client={testQueryClient()}>
        <ReaderShell page="正文" live>
          <MarkdownView parts={parts} />
          <ReaderTools documentId="doc-1" headings={headings} />
        </ReaderShell>
      </AppProviders>
    </MemoryRouter>,
  )
  return { service, user: userEvent.setup() }
}

beforeEach(() => {
  localStorage.clear()
  resetReadingForTests()
})
afterEach(() => {
  setAskServiceForTests(null)
  setMembershipServiceForTests(null)
  vi.restoreAllMocks()
})

describe("section references", () => {
  it("numbers headings like the node does (testing/fixtures/reader-sections.json)", () => {
    expect(renderMarkdown(fixture.markdown).headings.map((h) => h.text)).toEqual(
      fixture.sections,
    )
  })
  it("links real sections, drops invented ones and never loads pictures", () => {
    expect(linkSections("甲[1][9] 乙[1、2] ![x](https://e.com/a.png)", headings)).toBe(
      "甲[1](#甲) 乙[1](#甲)[2](#乙) [x](https://e.com/a.png)",
    )
  })
})

it("reads events split across chunks and skips keep-alives", async () => {
  const bytes = new TextEncoder().encode(
    ': ping\n\nevent: text_delta\ndata: {"delta":"你好"}\n\nevent: done\ndata: {"status":"completed"}\n\n',
  )
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
      c.close()
    },
  })
  const events = []
  for await (const e of readEvents(stream)) events.push(e)
  expect(events).toEqual([
    { type: "text_delta", data: { delta: "你好" } },
    { type: "done", data: { status: "completed" } },
  ])
})

describe("reading settings", () => {
  it("keeps only values the page can draw", () => {
    expect(
      parseSettings({ font: "comic", size: 99, paper: "cream", at: "x" }),
    ).toMatchObject({ font: "sans", size: null, paper: "cream", at: 0 })
    const night = parseSettings({ autoNight: true, paper: "cream" })
    expect(paperFor(night, true)).toBe("charcoal")
    expect(paperFor(night, false)).toBe("cream")
  })

  it("applies, remembers and cleans up, and the theme switch takes over from a dark paper", async () => {
    const { user } = open()
    const root = document.documentElement
    await user.click(screen.getByRole("button", { name: "阅读设置" }))
    await user.click(await screen.findByRole("button", { name: "宋体" }))
    await user.click(screen.getByRole("button", { name: "放大字号" }))
    await user.click(screen.getByRole("button", { name: /灯下/ }))
    expect(root.dataset).toMatchObject({ readFont: "serif", paper: "lamp" })
    expect(root.style.getPropertyValue("--read-size")).toBe("19px")
    expect(root).toHaveClass("dark")
    expect(JSON.parse(localStorage.getItem("sense-site.reading")!)).toMatchObject(
      { font: "serif", size: 19, paper: "lamp" },
    )
    await user.click(screen.getByRole("button", { name: "切换主题" }))
    expect(root.dataset.paper).toBe("follow")
    expect(root).not.toHaveClass("dark")
  })

  it("leaves focus reading with Escape", async () => {
    const { user } = open()
    await user.click(screen.getByRole("button", { name: "阅读设置" }))
    await user.click(await screen.findByRole("switch", { name: /专注阅读/ }))
    expect(document.documentElement).toHaveAttribute("data-focus")
    await user.keyboard("{Escape}")
    await user.keyboard("{Escape}")
    expect(document.documentElement).not.toHaveAttribute("data-focus")
  })
})

describe("问星火", () => {
  const panel = () => screen.getByRole("complementary", { name: /问星火/ })
  const send = async (user: ReturnType<typeof userEvent.setup>, text: string) =>
    user.type(screen.getByRole("textbox", { name: "问题" }), text + "{Enter}")

  it("answers an admin, links the section and continues the session", async () => {
    const { user, service } = open()
    await user.click(screen.getByRole("button", { name: /问星火/ }))
    await send(user, "能用吗")
    const link = await within(panel()).findByRole("link", { name: "2" })
    expect(decodeURIComponent(link.getAttribute("href")!)).toBe("#乙")
    expect(service.ask.mock.calls[0][0]).toMatchObject({
      documentId: "doc-1",
      sessionId: null,
      content: "能用吗",
      length: "short",
    })
    expect(screen.getByRole("textbox", { name: "问题" })).toHaveValue("")
    await send(user, "再问")
    await waitFor(() => expect(service.ask).toHaveBeenCalledTimes(2))
    expect(service.ask.mock.calls[1][0].sessionId).toBe("s-1")
    await user.click(
      (await within(panel()).findAllByRole("button", { name: "保存到笔记" }))[0],
    )
    await user.click(within(panel()).getByRole("button", { name: /阅读笔记/ }))
    expect(screen.getByRole("textbox", { name: "笔记内容" })).toHaveValue(
      "可以 [2]。",
    )
  })

  it("tells an ordinary reader there is no permission and never calls the node", async () => {
    const { user, service } = open(fakeAsk({ canAsk: vi.fn(async () => false) }))
    await user.click(screen.getByRole("button", { name: /问星火/ }))
    await send(user, "能用吗")
    expect(await screen.findByRole("alert")).toHaveTextContent("暂时没有权限")
    expect(service.ask).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox", { name: "问题" })).toHaveValue("能用吗")
  })

  it("shows the node's own refusal too", async () => {
    const { user } = open(
      fakeAsk({
        ask: vi.fn(async () => {
          throw new AskError("denied", DENIED)
        }),
      }),
    )
    await user.click(screen.getByRole("button", { name: /问星火/ }))
    await send(user, "能用吗")
    expect(await screen.findByRole("alert")).toHaveTextContent("暂时没有权限")
  })

  it("asks a signed-out reader to log in and come back", async () => {
    const { user, service } = open(fakeAsk(), makeAuth())
    await user.click(screen.getByRole("button", { name: /问星火/ }))
    await user.click(screen.getByRole("button", { name: "这对我有什么用？" }))
    expect(
      within(await screen.findByRole("alert")).getByRole("link"),
    ).toHaveAttribute("href", "/account?redirect=%2Fcontent%2Fx")
    expect(service.canAsk).not.toHaveBeenCalled()
  })

  it("quotes the selected sentence", async () => {
    const { user, service } = open()
    const text = screen.getByText("第一段正文").firstChild!
    act(() => window.getSelection()!.setBaseAndExtent(text, 0, text, 5))
    document.dispatchEvent(new Event("pointerup"))
    await user.click(await screen.findByRole("button", { name: /问这句/ }))
    await send(user, "什么意思")
    await waitFor(() => expect(service.ask).toHaveBeenCalled())
    expect(service.ask.mock.calls[0][0].content).toBe("> 第一段正文\n\n什么意思")
    expect(panel().querySelector("blockquote")).toHaveTextContent("第一段正文")
  })

  it("stops a running answer and keeps what was written", async () => {
    const { user, service } = open(
      fakeAsk({
        ask: vi.fn(
          (r: Parameters<AskService["ask"]>[0]) =>
            new Promise<never>((_resolve, reject) => {
              r.onStart("job-9", "s-9")
              r.onText("写到一半")
              r.signal.addEventListener("abort", () => reject(new Error("aborted")))
            }),
        ),
      }),
    )
    await user.click(screen.getByRole("button", { name: /问星火/ }))
    await send(user, "长问题")
    await user.click(await screen.findByRole("button", { name: "停止回答" }))
    expect(service.cancel).toHaveBeenCalledWith("job-9")
    expect(await screen.findByText("已停止")).toBeVisible()
    expect(within(panel()).getByText("写到一半")).toBeVisible()
    expect(screen.queryByRole("alert")).toBeNull()
  })
})

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, it, expect, vi } from "vitest"
import { AppProviders } from "@/app/providers"
import { LiveReader } from "@/reader/live"
import {
  setSiteServiceForTests,
  type SiteService,
} from "@/services/site-service"
import type { SiteEntry } from "@/contracts/site"
const item: SiteEntry = {
  id: "a1",
  slug: "another-slug",
  title: "标题，第二段，第三段",
  summary: "真实摘要",
  format: "article",
  published_at: "2026-12-21T00:00:00Z",
  cover_url: "",
  cover_alt: "",
  revision: 1,
}
afterEach(() => {
  setSiteServiceForTests(null)
  vi.restoreAllMocks()
})
function open(listEntries: SiteService["listEntries"]) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
  setSiteServiceForTests({
    listEntries,
    getSite: async () => ({ name: "", description: "" }),
    getEntry: async (slug) => (slug === item.slug ? item : null),
    readEntry: async () => ({
      markdown: "测试**正文**",
      media: [],
      source_refs: [],
    }),
  })
  render(
    <MemoryRouter>
      <AppProviders>
        <Routes>
          <Route path="/:section?/:slug?" element={<LiveReader />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  )
}
it("never injects demo content for an empty organization", async () => {
  open(async () => ({ items: [], nextCursor: null }))
  expect(await screen.findByText("暂无已发布内容")).toBeVisible()
  expect(screen.queryByText("阅读完整日报")).toBeNull()
})
it("shows a single unbroken headline and resolves its slug independently of id", async () => {
  open(async () => ({ items: [item], nextCursor: null }))
  const title = await screen.findByText(item.title)
  expect(title.closest("a")).toHaveAttribute("href", "/content/another-slug")
  await userEvent.setup().click(title)
  expect(await screen.findByTestId("markdown-body")).toHaveTextContent(
    "测试正文",
  )
})
it("paginates without repeating the headline on the list page", async () => {
  const user = userEvent.setup()
  open(async ({ cursor }) =>
    cursor
      ? {
          items: [{ ...item, id: "b", slug: "b", title: "没有逗号" }],
          nextCursor: null,
        }
      : { items: [item], nextCursor: "next" },
  )
  await user.click(await screen.findByText(/浏览全部内容/))
  await user.click(await screen.findByText("加载更多"))
  expect(await screen.findByText("没有逗号")).toBeVisible()
  expect(screen.getAllByText(item.title)).toHaveLength(1)
})

it("uses issue ordering, skips unavailable articles and links to actual slugs", async () => {
  const first = { ...item, id: "1", slug: "first-story", title: "检测条目甲" }
  const second = { ...item, id: "2", slug: "second-story", title: "检测条目乙" }
  const day = {
    ...item,
    id: "3",
    channel: "daily",
    slug: "daily-12",
    title: "本期日报",
    issue_date: "2026-12-21",
    related_ids: ["2", "gone", "1"],
  }
  open(async (q) => ({
    items:
      q.channel === "daily"
        ? [day]
        : q.channel
          ? []
          : q.ids?.length
            ? [first, second]
            : [item],
    nextCursor: null,
  }))
  const secondLink = await screen.findByRole("link", { name: /检测条目乙/ })
  const firstLink = screen.getByRole("link", { name: /检测条目甲/ })
  expect(secondLink).toHaveAttribute("href", "/content/second-story")
  expect(
    secondLink.compareDocumentPosition(firstLink) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(screen.getByText("阅读完整日报")).toHaveAttribute(
    "href",
    "/content/daily-12",
  )
})
it("uses the public channel code for a grid even when the title is localized", async () => {
  const user = userEvent.setup()
  open(async (q) => ({
    items:
      q.channel === "tool"
        ? [{ ...item, channel: "tool", title: "公开工具" }]
        : [],
    nextCursor: null,
  }))
  await user.click(screen.getByRole("link", { name: "AI 工具" }))
  expect(
    (await screen.findByText("公开工具")).closest("[data-slot=card]"),
  ).not.toBeNull()
})
it("says planned features are not ready and never shows demo accounts", async () => {
  const user = userEvent.setup()
  open(async () => ({ items: [], nextCursor: null }))
  await user.click(screen.getByRole("link", { name: "会员中心" }))
  expect(screen.getByText(/会员功能正在筹备/)).toBeVisible()
  await user.click(screen.getByRole("link", { name: "登录 / 免费注册" }))
  expect(screen.getByText(/登录与注册正在筹备/)).toBeVisible()
  expect(screen.queryByText("体验读者")).toBeNull()
})
it("leads Today with the newest daily issue and lists the rest once", async () => {
  const row = (id: string, title: string) => ({ ...item, id, slug: id, title })
  const [a, b, c] = [row("a", "头条甲"), row("b", "今日乙"), row("c", "旧文丙")]
  const day = {
    ...row("d", "本期日报"),
    channel: "daily",
    issue_date: "2026-01-02",
    related_ids: ["a", "b"],
  }
  open(async (q) => ({
    items:
      q.channel === "daily"
        ? [day]
        : q.channel
          ? []
          : q.ids
            ? [b, a].filter((i) => q.ids!.includes(i.id))
            : [c, day, b, a],
    nextCursor: null,
  }))
  expect(
    await screen.findByRole("heading", { level: 1, name: "头条甲" }),
  ).toBeVisible()
  expect(screen.getByText("2026-01-02 更新")).toBeVisible()
  expect(screen.getAllByText("今日乙")).toHaveLength(1)
  expect(screen.getByText("旧文丙")).toBeVisible()
})

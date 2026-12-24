import { render, screen, within } from "@testing-library/react"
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
import { setMembershipServiceForTests } from "@/features/membership/service"
import { fakeMembership } from "./membership-fake"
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
  setMembershipServiceForTests(null)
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
it("keeps planned features honest, opens membership tiers and reader login, and never shows demo accounts", async () => {
  const user = userEvent.setup()
  open(async () => ({ items: [], nextCursor: null }))
  await user.click(screen.getByRole("link", { name: "问星火" }))
  expect(screen.getByText(/跨文章问答正在筹备/)).toBeVisible()
  setMembershipServiceForTests(fakeMembership())
  await user.click(screen.getByRole("link", { name: "会员中心" }))
  const tiers = screen.getByRole("region", { name: "会员档位" })
  expect(await within(tiers).findByText("免费读者")).toBeVisible()
  expect(tiers).toHaveTextContent("星火月度会员")
  expect(tiers).toHaveTextContent("星火年度会员")
  expect(screen.queryByText(/当前方案：星火/)).toBeNull()
  await user.click(screen.getAllByRole("link", { name: "登录 / 免费注册" })[0])
  expect(screen.getByText(/邮箱验证码登录 \/ 注册/)).toBeVisible()
  expect(screen.queryByText("体验读者")).toBeNull()
})
it("orders Today by publish time and never reshuffles when the daily issue arrives late", async () => {
  // Local times, so the day grouping holds in every time zone.
  const at = (daysAgo: number, hour: number) => {
    const d = new Date()
    d.setDate(d.getDate() - daysAgo)
    d.setHours(hour, 0, 0, 0)
    return d.toISOString()
  }
  const row = (id: string, title: string, published_at: string) => ({
    ...item,
    id,
    slug: id,
    title,
    published_at,
  })
  const newest = row("n", "刚发布甲", at(0, 2))
  const today = row("t", "今日乙", at(0, 1))
  const older = row("o", "昨日丙", at(1, 5))
  const day = {
    ...row("d", "本期日报", at(1, 9)),
    channel: "daily",
    issue_date: "2026-01-02",
    related_ids: ["o"],
  }
  let release = () => {}
  const late = new Promise<void>((resolve) => (release = resolve))
  open(async (q) => {
    if (q.channel === "daily") {
      await late
      return { items: [day], nextCursor: null }
    }
    return {
      items: q.channel ? [] : [newest, today, day, older],
      nextCursor: null,
    }
  })
  const expectOrder = () => {
    const [a, b, c] = ["刚发布甲", "今日乙", "昨日丙"].map((name) =>
      screen.getByText(name),
    )
    const follows = Node.DOCUMENT_POSITION_FOLLOWING
    expect(a.tagName).toBe("H1")
    expect(a.compareDocumentPosition(b) & follows).toBeTruthy()
    expect(b.compareDocumentPosition(c) & follows).toBeTruthy()
  }
  await screen.findByRole("heading", { level: 1, name: "刚发布甲" })
  expectOrder()
  expect(screen.getByText("今日更新")).toBeVisible()
  expect(screen.getByText("昨天")).toBeVisible()
  release()
  expect(await screen.findByText("阅读完整日报")).toHaveAttribute(
    "href",
    "/content/d",
  )
  expectOrder()
})

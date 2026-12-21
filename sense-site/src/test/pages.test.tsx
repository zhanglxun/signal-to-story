import { QueryClient } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AppProviders } from "@/app/providers"
import { routes } from "@/app/published-routes"
import type { EntryQuery, SiteEntry, SiteEntryBody } from "@/contracts/site"
import {
  setSiteServiceForTests,
  SiteServiceError,
  type SiteService,
} from "@/services/site-service"

const newest: SiteEntry = {
  id: "newest",
  slug: "newest",
  title: "最新发布的测试故事",
  summary: "读者站查询测试",
  format: "article",
  cover_url: "https://example.com/cover.webp",
  cover_alt: "测试封面",
  published_at: "2026-12-06T00:00:00Z",
  revision: 1,
}
const recent: SiteEntry = {
  ...newest,
  id: "recent",
  slug: "recent",
  title: "第二篇发布的故事",
  summary: "持久化分页示例",
  format: "tutorial",
  cover_url: "",
  cover_alt: "",
  published_at: "2026-12-05T00:00:00Z",
}
const video: SiteEntry = {
  ...recent,
  id: "video",
  slug: "video",
  title: "发布的视频",
  summary: "",
  format: "video",
  published_at: "2026-12-04T00:00:00Z",
}
const body: SiteEntryBody = {
  markdown:
    "> **文档状态**：草稿\n> **适用平台**：公众号\n\n## 正文小标题\n\n" +
    "读者可见的**正文**。[source_id: intake:a]\n\n" +
    "字".repeat(401),
  media: [],
  source_refs: [{ title: "公开项目文档", url: "https://example.com/docs" }],
}

function createFakeService(items = [newest, recent, video]) {
  return {
    getSite: async () => ({
      name: "星火工厂 · Signal to Story",
      description: "",
    }),
    listEntries: vi.fn(async ({ format, keyword }: EntryQuery) => ({
      items: items.filter(
        (entry) =>
          (!format || entry.format === format) &&
          (!keyword ||
            [entry.title, entry.summary].some((value) =>
              value.includes(keyword),
            )),
      ),
      nextCursor: null,
    })),
    getEntry: vi.fn(
      async (slug: string) =>
        items.find((entry) => entry.slug === slug) ?? null,
    ),
    readEntry: vi.fn(async (entry: SiteEntry) =>
      entry.format === "video"
        ? {
            ...body,
            media: [
              { kind: "video" as const, url: "https://example.com/video.mp4" },
            ],
          }
        : body,
    ),
  } satisfies SiteService
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AppProviders
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return router
}

beforeEach(() => setSiteServiceForTests(createFakeService()))
afterEach(() => setSiteServiceForTests(null))

describe("reader site routes", () => {
  it("shows the first published entry as the hero and the next entries as cards without fetching bodies", async () => {
    const service = createFakeService()
    setSiteServiceForTests(service)
    renderAt("/")
    const hero = await screen.findByRole("link", {
      name: new RegExp(newest.title),
    })
    expect(hero).toHaveAttribute("href", "/content/newest")
    expect(
      within(hero).getByRole("img", { name: newest.cover_alt }),
    ).toHaveAttribute("src", newest.cover_url)
    expect(within(hero).getByText("2026.12.06")).toHaveAttribute(
      "datetime",
      newest.published_at,
    )
    expect(
      screen.getByRole("heading", { name: "最近在读" }),
    ).toBeInTheDocument()
    const card = screen.getByRole("link", { name: new RegExp(recent.title) })
    expect(within(card).getByText("图文教程")).toBeInTheDocument()
    expect(within(card).queryByRole("img")).not.toBeInTheDocument()
    expect(service.readEntry).not.toHaveBeenCalled()
    expect(screen.queryByText(/页面设计预览|模拟数据/)).not.toBeInTheDocument()
    expect(
      within(screen.getByRole("navigation", { name: "主导航" })).queryByRole(
        "link",
        { name: "专题" },
      ),
    ).not.toBeInTheDocument()
  })

  it("shows loading while publication metadata is pending", () => {
    setSiteServiceForTests({
      ...createFakeService(),
      listEntries: () => new Promise(() => {}),
    })
    renderAt("/")
    expect(screen.getByRole("status")).toHaveTextContent("正在加载内容")
  })

  it.each(["/", "/explore"])(
    "shows the empty database state on %s without preview or demo content",
    async (path) => {
      setSiteServiceForTests(createFakeService([]))
      renderAt(path)
      expect(
        await screen.findByRole("heading", { name: "还没有发布的内容" }),
      ).toBeInTheDocument()
      expect(
        screen.queryByText(
          /让 AI 真正参与工作|企业 AI Agent 落地卡住|模拟数据/,
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("link", { name: /阅读故事/ }),
      ).not.toBeInTheDocument()
    },
  )

  it("retries a failed list request and renders the returned items", async () => {
    const service = createFakeService()
    service.listEntries.mockRejectedValueOnce(
      new SiteServiceError("network", "测试网络故障"),
    )
    setSiteServiceForTests(service)
    renderAt("/")
    expect(await screen.findByRole("alert")).toHaveTextContent("测试网络故障")
    expect(
      screen.queryByText(/让 AI 真正参与工作|企业 AI Agent 落地卡住/),
    ).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "重试" }))
    expect(
      await screen.findByRole("heading", { name: newest.title }),
    ).toBeInTheDocument()
    expect(service.listEntries).toHaveBeenCalledTimes(2)
  })

  it("searches published summaries and filters with only supported formats", async () => {
    const user = userEvent.setup()
    const service = createFakeService()
    setSiteServiceForTests(service)
    const router = renderAt("/explore?format=constructor")
    const filters = screen.getByRole("group", { name: "内容形式" })
    expect(within(filters).getAllByRole("button")).toHaveLength(6)
    expect(
      within(filters).getByRole("button", { name: "漫画" }),
    ).toBeInTheDocument()
    await user.type(screen.getByLabelText("搜索标题或摘要"), "分页")
    await user.click(screen.getByRole("button", { name: "搜索" }))
    expect(
      await screen.findByRole("heading", { name: recent.title }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: newest.title }),
    ).not.toBeInTheDocument()
    expect(service.listEntries).toHaveBeenLastCalledWith({
      cursor: null,
      keyword: "分页",
      format: undefined,
    })
    await user.click(within(filters).getByRole("button", { name: "视频" }))
    expect(
      await screen.findByRole("heading", { name: "没有找到匹配的内容" }),
    ).toBeInTheDocument()
    expect(
      new URLSearchParams(router.state.location.search).get("format"),
    ).toBe("video")
    expect(service.listEntries).toHaveBeenLastCalledWith({
      cursor: null,
      keyword: "分页",
      format: "video",
    })
  })

  it("loads more using nextCursor and retains results when a page fails", async () => {
    const failure = new SiteServiceError("network", "下一页加载失败")
    const listEntries = vi
      .fn()
      .mockResolvedValueOnce({ items: [newest], nextCursor: "next-page" })
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ items: [recent], nextCursor: null })
    setSiteServiceForTests({ ...createFakeService(), listEntries })
    renderAt("/explore")
    await userEvent.click(
      await screen.findByRole("button", { name: "加载更多" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(failure.message)
    expect(
      screen.getByRole("heading", { name: newest.title }),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "重试" }))
    expect(
      await screen.findByRole("heading", { name: recent.title }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: newest.title }),
    ).toBeInTheDocument()
    expect(listEntries.mock.calls.map(([query]) => query.cursor)).toEqual([
      null,
      "next-page",
      "next-page",
    ])
    expect(
      screen.queryByRole("button", { name: "加载更多" }),
    ).not.toBeInTheDocument()
  })

  it("renders the cleaned Markdown, reading time, sources, and other recent entries", async () => {
    const service = createFakeService()
    setSiteServiceForTests(service)
    renderAt("/content/newest")
    const markdown = await screen.findByTestId("markdown-body")
    expect(
      screen.getByRole("heading", { level: 1, name: newest.title }),
    ).toBeInTheDocument()
    expect(
      within(markdown).getByRole("heading", { name: "正文小标题" }),
    ).toBeInTheDocument()
    expect(
      within(markdown).getByText("正文", { selector: "strong" }),
    ).toBeInTheDocument()
    expect(markdown).not.toHaveTextContent(/文档状态|适用平台|source_id/)
    const refs = screen.getByRole("region", { name: "参考来源" })
    expect(
      within(refs).getByRole("link", { name: "公开项目文档" }),
    ).toHaveAttribute("href", "https://example.com/docs")
    expect(screen.getByText("· 2 分钟阅读")).toBeInTheDocument()
    expect(
      await screen.findByRole("heading", { name: "继续探索" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: new RegExp(video.title) }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("link", { name: new RegExp(newest.title) }),
    ).not.toBeInTheDocument()
    expect(service.readEntry).toHaveBeenCalledExactlyOnceWith(newest)
  })

  it("retains HTTPS video playback on a published video page", async () => {
    renderAt("/content/video")
    await screen.findByTestId("markdown-body")
    expect(document.querySelector("video source")).toHaveAttribute(
      "src",
      "https://example.com/video.mp4",
    )
    expect(document.querySelector(".editorial-reading header > p")).toBeNull()
  })

  it("retries the body request without rereading the article metadata", async () => {
    const service = createFakeService()
    service.readEntry.mockRejectedValueOnce(new SiteServiceError("network", "正文读取失败"))
    setSiteServiceForTests(service)
    renderAt("/content/newest")
    expect(await screen.findByRole("alert")).toHaveTextContent("正文读取失败")
    expect(screen.getByRole("heading", { level: 1, name: newest.title })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "重试" }))
    expect(await screen.findByTestId("markdown-body")).toBeInTheDocument()
    expect(service.getEntry).toHaveBeenCalledTimes(1)
  })

  it("renders not found for an unknown slug without requesting its body", async () => {
    const service = createFakeService()
    setSiteServiceForTests(service)
    renderAt("/content/unknown")
    expect(await screen.findByText("内容不存在或已下线。")).toBeInTheDocument()
    expect(service.readEntry).not.toHaveBeenCalled()
  })

  it.each(["/does-not-exist", "/topics", "/topics/ai-at-work"])(
    "renders not found for removed or unknown route %s",
    (path) => {
      renderAt(path)
      expect(
        screen.getByRole("heading", { name: "没有找到这个页面。" }),
      ).toBeInTheDocument()
    },
  )

  it("keeps the About page available when the content service fails", () => {
    setSiteServiceForTests({
      ...createFakeService(),
      getSite: () => Promise.reject(new Error("Offline")),
    })
    renderAt("/about")
    expect(
      screen.getByRole("heading", { level: 1, name: /把值得看见的想法/ }),
    ).toBeInTheDocument()
  })
})

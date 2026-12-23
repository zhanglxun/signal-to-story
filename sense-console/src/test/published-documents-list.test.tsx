import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"

import type { ContentDocument } from "@/contracts/content"
import type { WorkItem } from "@/contracts/work-item"
import * as useContentDataHook from "@/hooks/use-content-data"
import { ContentOverviewPage } from "@/pages/content-overview-page"

const workItems: WorkItem[] = [
  {
    id: "w-1",
    organization_id: "org-1",
    kind: "article",
    title: "开源项目实战事项",
    brief: {},
    category_id: null,
    status: "done",
    created_by: "u-1",
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-21T00:00:00Z",
  },
  {
    id: "w-2",
    organization_id: "org-1",
    kind: "article",
    title: "历史文章事项",
    brief: {},
    category_id: null,
    status: "done",
    created_by: "u-1",
    created_at: "2026-12-10T00:00:00Z",
    updated_at: "2026-12-11T00:00:00Z",
  },
]

const documents: ContentDocument[] = [
  {
    id: "d-1",
    organization_id: "org-1",
    work_item_id: "w-1",
    platform: "master",
    title: "草稿标题",
    published_title: "Agent 工具实测",
    body: "",
    revision: 2,
    published_revision: 2,
    published_at: "2026-12-22T08:00:00Z",
    slug: "agent-tool-review",
    published_meta: {
      channel: "tool",
      summary: "实测三款 Agent 工具的部署体验",
    },
    status: "approved",
    review_note: "",
    updated_at: "2026-12-22T08:00:00Z",
  },
  {
    id: "d-2",
    organization_id: "org-1",
    work_item_id: "w-2",
    platform: "master",
    title: "待归类历史稿件",
    body: "",
    revision: 1,
    published_revision: 1,
    published_at: "2026-12-15T08:00:00Z",
    slug: "legacy-post",
    published_meta: {},
    status: "approved",
    review_note: "",
    updated_at: "2026-12-15T08:00:00Z",
  },
  {
    id: "d-3",
    organization_id: "org-1",
    work_item_id: "w-1",
    platform: "x",
    title: "X 平台同步推文",
    body: "",
    revision: 1,
    published_url: "https://x.com/example/status/123",
    status: "approved",
    review_note: "",
    updated_at: "2026-12-23T08:00:00Z",
  },
  {
    id: "d-draft",
    organization_id: "org-1",
    work_item_id: "w-1",
    platform: "wechat_official",
    title: "未发布草稿",
    body: "",
    revision: 1,
    status: "draft",
    review_note: "",
    updated_at: "2026-12-23T09:00:00Z",
  },
]

function renderPublishedPage(docs: ContentDocument[] = documents) {
  vi.spyOn(useContentDataHook, "useContentData").mockReturnValue({
    loading: false,
    error: null,
    workspace: {
      organization: { id: "org-1", name: "测试组织" },
      canManage: true,
      canReview: true,
      canPublish: true,
    },
    data: { workItems, documents: docs },
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/analytics"]}>
        <ContentOverviewPage mode="analytics" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("PublishedDocumentsList (mode=analytics)", () => {
  it("renders a standard shadcn management table without overview KPI cards and filters by channel, platform, and search", async () => {
    const user = userEvent.setup()
    renderPublishedPage()

    expect(screen.getByRole("heading", { name: "已发布稿件" })).toBeInTheDocument()
    expect(screen.queryByText("进行中事项")).not.toBeInTheDocument()

    const table = screen.getByRole("table")
    expect(within(table).getByText("Agent 工具实测")).toBeInTheDocument()
    expect(within(table).getByText("待归类历史稿件")).toBeInTheDocument()
    expect(within(table).getByText("X 平台同步推文")).toBeInTheDocument()
    expect(within(table).queryByText("未发布草稿")).not.toBeInTheDocument()
    expect(within(table).getByRole("button", { name: "在读者站查看：Agent 工具实测" })).toHaveAttribute(
      "href",
      "http://127.0.0.1:5197/content/agent-tool-review",
    )
    expect(within(table).getByRole("button", { name: "打开外部链接：X 平台同步推文" })).toHaveAttribute(
      "href",
      "https://x.com/example/status/123",
    )

    // Filter by channel: 待归类
    await user.click(screen.getByRole("combobox", { name: "按栏目筛选" }))
    await user.click(await screen.findByRole("option", { name: "待归类" }))
    expect(within(table).getByText("待归类历史稿件")).toBeInTheDocument()
    expect(within(table).queryByText("Agent 工具实测")).not.toBeInTheDocument()
    expect(within(table).queryByText("X 平台同步推文")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "重置" }))
    expect(within(table).getByText("Agent 工具实测")).toBeInTheDocument()

    // Filter by platform: X
    await user.click(screen.getByRole("combobox", { name: "按平台筛选" }))
    await user.click(await screen.findByRole("option", { name: "X" }))
    expect(within(table).getByText("X 平台同步推文")).toBeInTheDocument()
    expect(within(table).queryByText("Agent 工具实测")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "重置" }))

    // Search by summary
    await user.type(screen.getByLabelText("搜索已发布稿件"), "部署体验")
    expect(within(table).getByText("Agent 工具实测")).toBeInTheDocument()
    expect(within(table).queryByText("待归类历史稿件")).not.toBeInTheDocument()
  })

  it("shows empty state when there are no published documents", () => {
    renderPublishedPage([])
    expect(screen.getByText("还没有已发布稿件")).toBeInTheDocument()
  })
})

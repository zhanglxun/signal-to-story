import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"

import { WorkItemsPage } from "@/pages/work-items-page"

const mockSetCategory = vi.fn().mockResolvedValue({})
const mockSetStatus = vi.fn().mockResolvedValue({})
vi.mock("@/services/intake-service", () => ({
  listInbox: vi.fn().mockResolvedValue({ events: [], totalCount: 3 }),
}))
vi.mock("@/services/content-workspace-service", () => ({
  getContentWorkspace: vi.fn().mockResolvedValue({ organization: { id: "org-1" }, canManage: true }),
}))

const mockCreateWorkItem = vi.fn().mockResolvedValue({
  id: "w-new",
  organization_id: "org-1",
  kind: "article",
  title: "新建的事项标题",
  brief: { text: "测试 Brief", content_kind: "explainer", target_seconds: 300, aspect_ratio: "9:16" },
  category_id: null,
  status: "todo",
  created_by: "u-1",
  created_at: "2026-11-19T05:00:00Z",
  updated_at: "2026-11-19T05:00:00Z",
})

vi.mock("@/hooks/use-content-data", () => ({
  useContentData: vi.fn().mockReturnValue({
    loading: false,
    error: null,
    workspace: {
      organization: { id: "org-1", name: "测试组织" },
      canManage: true,
    },
    data: {
      workItems: [
        {
          id: "w-1",
          organization_id: "org-1",
          kind: "article",
          title: "企业 Agent 落地复盘",
          brief: { text: "聚焦 ROI 与真实交付边界" },
          category_id: 10,
          status: "todo",
          created_by: "u-1",
          created_at: "2026-11-19T01:00:00Z",
          updated_at: "2026-11-19T02:00:00Z",
        },
      ],
      documents: [
        {
          id: "d-1",
          organization_id: "org-1",
          work_item_id: "w-1",
          platform: "master",
          title: "母稿",
          body: "正文",
          status: "approved",
          revision: 1,
        },
      ],
    },
  }),
}))

vi.mock("@/services/source-category-service", () => ({
  getSourceCategories: vi.fn().mockResolvedValue([
    {
      id: 10,
      organizationId: "org-1",
      parentId: null,
      name: "AI 工程",
      iconUrl: null,
      sortOrder: 1,
      isActive: true,
      description: null,
      defaultChannel: "tutorial",
      createdBy: "u-1",
      createdAt: "2026-11-19T00:00:00Z",
      updatedBy: "u-1",
      updatedAt: "2026-11-19T00:00:00Z",
    },
    { id: 11, organizationId: "org-1", parentId: null, name: "模型研究", iconUrl: null, sortOrder: 2, isActive: true, description: null, defaultChannel: null },
  ]),
}))

vi.mock("@/services/work-item-service", () => ({
  createWorkItem: (...args: unknown[]) => mockCreateWorkItem(...args),
  updateWorkItem: vi.fn(),
  setWorkItemStatus: (...args: unknown[]) => mockSetStatus(...args),
  setWorkItemCategory: (...args: unknown[]) => mockSetCategory(...args),
}))

function renderWorkItems(path = "/work-items") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <WorkItemsPage />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe("WorkItemsPage table & dialogs", () => {
  it("renders standard data table with category & status and opens create dialog", async () => {
    const user = userEvent.setup()
    renderWorkItems()

    expect(
      screen.getByRole("heading", { name: "事项" })
    ).toBeInTheDocument()
    expect(screen.getByRole("table")).toBeInTheDocument()
    expect(screen.getByText("企业 Agent 落地复盘")).toBeInTheDocument()
    expect(screen.getByText("稿件已通过")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "企业 Agent 落地复盘" })).toHaveAttribute("href", "/work-items/w-1")

    // Open create dialog from top-right button
    await user.click(screen.getByRole("button", { name: "新建事项" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toBeInTheDocument()

    const titleInput = screen.getByRole("textbox", { name: "标题" })
    await user.type(titleInput, "新建的事项标题")
    await user.click(screen.getByRole("button", { name: "创建事项" }))

    expect(mockCreateWorkItem).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ title: "新建的事项标题" })
    )
  })

  it("shows the inbox as a tab, and opens it from the old /intake address", async () => {
    renderWorkItems("/work-items?tab=inbox")
    expect(await screen.findByRole("tab", { name: /待整理 3/ })).toHaveAttribute("aria-selected", "true")
    expect(await screen.findByRole("button", { name: "新建输入" })).toBeInTheDocument()
    expect(screen.queryByText("企业 Agent 落地复盘")).not.toBeInTheDocument()
  })

  it("shows the channel the item goes to and changes it in place", async () => {
    const user = userEvent.setup()
    renderWorkItems()
    expect(await screen.findByText("AI 工程")).toBeInTheDocument()
    await user.click(screen.getByRole("combobox", { name: "企业 Agent 落地复盘 的读者站栏目" }))
    await user.click(await screen.findByRole("option", { name: "模型研究" }))
    expect(mockSetCategory).toHaveBeenCalledWith(expect.objectContaining({ id: "w-1" }), 11)
  })

  it("acts only on the rows that are ticked", async () => {
    const user = userEvent.setup()
    renderWorkItems()
    const changeStatus = await screen.findByRole("button", { name: "改状态" })
    expect(changeStatus).toBeDisabled()
    await user.click(screen.getByRole("checkbox", { name: "选择 企业 Agent 落地复盘" }))
    expect(screen.getByText("已选 1 / 1 条")).toBeInTheDocument()
    await user.click(changeStatus)
    await user.click(await screen.findByRole("menuitem", { name: "设为已完成" }))
    expect(mockSetStatus).toHaveBeenCalledWith(expect.objectContaining({ id: "w-1" }), "done")
  })

  it("groups the statuses into stages that never overlap", async () => {
    renderWorkItems()
    await screen.findByRole("tab", { name: /待整理 3/ })
    expect(screen.getAllByRole("tab").map((t) => t.textContent?.trim())).toEqual([
      "待整理 3",
      "写稿 1",
      "待审核 0",
      "待发布 0",
      "已完成 0",
      "全部 1",
    ])
  })
})

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"

import { WorkItemsPage } from "@/pages/work-items-page"

const mockSetCategory = vi.fn().mockResolvedValue({})
const mockDrop = vi.fn().mockResolvedValue({})
const mockRestore = vi.fn().mockResolvedValue({})
const mockDelete = vi.fn().mockResolvedValue(undefined)
vi.mock("@/services/intake-service", () => ({
  listInbox: vi.fn().mockResolvedValue({ events: [], totalCount: 3 }),
}))
vi.mock("@/hooks/use-document-draft-jobs", () => ({
  useDocumentDraftJobs: vi.fn().mockReturnValue({ data: [] }),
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
      canReview: true,
      canPublish: true,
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
        ...(["waiting", "review", "ready", "done", "dropped"] as const).map((status) => ({
          id: `w-${status}`,
          organization_id: "org-1",
          kind: "article",
          title: `卡片 ${status}`,
          brief: {},
          category_id: null,
          status,
          created_by: "u-1",
          created_at: "2026-11-19T01:00:00Z",
          updated_at: "2026-11-19T02:00:00Z",
        })),
      ],
      documents: [
        {
          id: "d-1",
          organization_id: "org-1",
          work_item_id: "w-1",
          platform: "master",
          title: "母稿",
          body: "正文",
          status: "draft",
          revision: 1,
        },
        { id: "d-2", organization_id: "org-1", work_item_id: "w-done", platform: "master", title: "母稿", body: "正文", status: "draft", revision: 3, published_revision: 2, published_at: "2026-12-06T00:00:00Z", slug: "live" },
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
  dropWorkItem: (...args: unknown[]) => mockDrop(...args),
  restoreWorkItem: (...args: unknown[]) => mockRestore(...args),
  deleteWorkItem: (...args: unknown[]) => mockDelete(...args),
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

  it("acts only on the rows that are ticked, and deletes only after confirming", async () => {
    const user = userEvent.setup()
    renderWorkItems("/work-items?tab=all")
    const remove = await screen.findByRole("button", { name: "删除" })
    expect(remove).toBeDisabled()
    await user.click(screen.getByRole("checkbox", { name: "选择 企业 Agent 落地复盘" }))
    await user.click(screen.getByRole("checkbox", { name: "选择 卡片 done" }))
    expect(screen.getByText("已选 2 / 6 条")).toBeInTheDocument()

    // The live item is left out: it has to be taken down first.
    await user.click(screen.getByRole("button", { name: "删除 1 条" }))
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("永久删除 1 个事项")
    expect(mockDelete).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "永久删除" }))
    expect(mockDelete.mock.calls).toEqual([["w-1"]])
  })

  it("gives every status its own tab, and the tabs add up to 全部", async () => {
    renderWorkItems()
    await screen.findByRole("tab", { name: /待整理 3/ })
    expect(screen.getAllByRole("tab").map((t) => t.textContent?.trim())).toEqual([
      "待整理 3",
      "写稿 2",
      "待审核 1",
      "可发布 1",
      "已发布 1",
      "已放弃 1",
      "全部 6",
    ])
  })

  it("shows the actions of each status as icons, without a menu", async () => {
    renderWorkItems("/work-items?tab=all")
    await screen.findByText("AI 工程")
    const names = (title: string) =>
      within(screen.getByRole("link", { name: title }).closest("tr")!)
        .getAllByLabelText(new RegExp(`：${title}$`))
        .map((el) => el.getAttribute("aria-label")!.split("：")[0])
    expect(names("卡片 waiting")).toEqual(["去写稿", "编辑", "放弃"])
    expect(names("卡片 review")).toEqual(["去审核", "编辑", "放弃"])
    expect(names("卡片 ready")).toEqual(["补齐信息后发布", "编辑", "放弃"])
    expect(names("卡片 done")).toEqual(["在读者站查看", "编辑稿件", "从读者站下线"])
    expect(names("卡片 dropped")).toEqual(["恢复", "永久删除"])
  })

  it("explains the statuses in one place and only flags rows that need attention", async () => {
    const user = userEvent.setup()
    renderWorkItems("/work-items?tab=all")
    expect(await screen.findByRole("button", { name: "AI 没有写完，进去查看原因或重新出稿" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "有修改还没发布，读者看到的是旧版" })).toBeInTheDocument()
    expect(screen.queryByText("稿件写好了，等你通过或退回。")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "各状态的含义" }))
    expect(await screen.findByText("稿件写好了，等你通过或退回。")).toBeInTheDocument()
  })

  it("separates 待整理 into its own tab group and renders a refresh button", async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries")
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/work-items"]}>
          <WorkItemsPage />
        </MemoryRouter>
      </QueryClientProvider>
    )
    await screen.findByRole("tab", { name: /待整理 3/ })
    const lists = screen.getAllByRole("tablist")
    expect(lists).toHaveLength(2)
    expect(within(lists[0]).getAllByRole("tab").map((t) => t.textContent?.trim())).toEqual(["待整理 3"])
    expect(within(lists[1]).getAllByRole("tab").map((t) => t.textContent?.trim())).toEqual([
      "写稿 2",
      "待审核 1",
      "可发布 1",
      "已发布 1",
      "已放弃 1",
      "全部 6",
    ])

    await user.click(screen.getByRole("button", { name: "刷新" }))
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["cloud-content", "org-1"] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["intake-inbox", "org-1"] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["source-categories", "org-1"] })
  })

  it("opens a right-side review drawer with rendered Markdown and the edit form", async () => {
    const user = userEvent.setup()
    renderWorkItems()
    await screen.findByText("企业 Agent 落地复盘")
    await user.click(screen.getByRole("button", { name: "编辑：企业 Agent 落地复盘" }))

    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAttribute("data-side", "right")
    expect(within(dialog).getByText("标题与栏目信息")).toBeInTheDocument()
    expect(within(dialog).getByRole("link", { name: "打开详情页" })).toHaveAttribute("href", "/work-items/w-1")
    expect(within(dialog).getByText("母稿")).toBeInTheDocument()
    expect(within(dialog).getByRole("tab", { name: "阅读预览" })).toBeInTheDocument()
  })
})

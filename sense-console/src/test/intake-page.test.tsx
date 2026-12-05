import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"

import { IntakePage } from "@/pages/intake-page"

const mockRecordManualInput = vi.fn().mockResolvedValue({
  id: "e-new",
  organization_id: "org-1",
  source: "web",
  connection_id: null,
  external_id: "ext-new",
  text: "新线索标题",
  url: "https://example.com/new",
  payload: {},
  work_item_id: null,
  ignored_at: null,
  created_by: "u-1",
  created_at: "2026-11-19T05:00:00Z",
})

const mockEditInput = vi.fn().mockResolvedValue({})

vi.mock("@/services/content-workspace-service", () => ({
  getContentWorkspace: vi.fn().mockResolvedValue({
    organization: { id: "org-1", name: "测试组织" },
    canManage: true,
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
      createdBy: "u-1",
      createdAt: "2026-11-19T00:00:00Z",
      updatedBy: "u-1",
      updatedAt: "2026-11-19T00:00:00Z",
    },
  ]),
}))

vi.mock("@/services/intake-service", () => ({
  listInbox: vi.fn().mockResolvedValue({
    events: [
      {
        id: "e-1",
        organization_id: "org-1",
        source: "im",
        connection_id: "conn-1",
        external_id: "ext-1",
        text: "AI Agent 工作流拆解\n补充一句背景说明",
        url: "https://example.com/agent",
        payload: { category_id: 10 },
        work_item_id: null,
        ignored_at: null,
        created_by: "u-1",
        created_at: "2026-11-19T04:00:00Z",
      },
    ],
    totalCount: 1,
  }),
  recordManualInput: (...args: unknown[]) => mockRecordManualInput(...args),
  editInput: (...args: unknown[]) => mockEditInput(...args),
  promoteInput: vi.fn(),
  attachInput: vi.fn(),
  ignoreInput: vi.fn(),
  ignoreInputs: vi.fn(),
}))

vi.mock("@/services/work-item-service", () => ({
  listWorkItems: vi.fn().mockResolvedValue([
    {
      id: "w-1",
      organization_id: "org-1",
      kind: "article",
      title: "已有测试事项",
      brief: {},
      category_id: null,
      status: "todo",
      created_by: "u-1",
      created_at: "2026-11-19T01:00:00Z",
      updated_at: "2026-11-19T01:00:00Z",
    },
  ]),
}))

function renderIntake() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/intake"]}>
        <IntakePage />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe("IntakePage table & create dialog", () => {
  it("renders standard data table with category & promote action and submits create dialog", async () => {
    const user = userEvent.setup()
    renderIntake()

    expect(
      await screen.findByRole("heading", { name: "收件箱" })
    ).toBeInTheDocument()
    expect(screen.getByRole("table")).toBeInTheDocument()
    expect(await screen.findByText("AI Agent 工作流拆解")).toBeInTheDocument()
    expect(screen.getByText("IM")).toBeInTheDocument()
    expect(await screen.findByText("AI 工程")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "转为事项" })).toBeInTheDocument()
    expect(screen.getByRole("columnheader", { name: "链接" })).toBeInTheDocument()
    expect(screen.getByRole("columnheader", { name: "摘要" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "https://example.com/agent" })).toHaveAttribute("href", "https://example.com/agent")
    expect(screen.getByText("补充一句背景说明")).toBeInTheDocument()

    // Open top-right create dialog and submit
    await user.click(screen.getByRole("button", { name: "新建输入" }))
    expect(
      screen.getByRole("heading", { name: "新建输入" })
    ).toBeInTheDocument()

    await user.type(
      screen.getByPlaceholderText("不填则取说明的第一行或链接"),
      "新线索标题"
    )
    await user.type(
      screen.getByPlaceholderText("讲了什么、为什么存它；也可以是一句想法或一段摘录"),
      "一句话摘要"
    )
    await user.type(
      screen.getByPlaceholderText("https://"),
      "https://example.com/new"
    )
    await user.click(screen.getByRole("button", { name: "创建" }))

    expect(mockRecordManualInput).toHaveBeenCalledWith("org-1", {
      title: "新线索标题",
      text: "一句话摘要",
      url: "https://example.com/new",
      categoryId: null,
    })
  })

  it("edits title, summary and category of a pending input", async () => {
    const user = userEvent.setup()
    renderIntake()
    await user.click(await screen.findByRole("button", { name: "编辑 AI Agent 工作流拆解" }))
    const dialog = await screen.findByRole("dialog")
    const titleInput = screen.getByDisplayValue("AI Agent 工作流拆解")
    expect(screen.getByDisplayValue("补充一句背景说明")).toBeInTheDocument()
    await user.clear(titleInput)
    await user.type(titleInput, "Agent 工作流：三种拆法")
    await user.click(screen.getByRole("button", { name: "保存" }))
    expect(mockEditInput).toHaveBeenCalledWith(expect.objectContaining({ id: "e-1" }), {
      title: "Agent 工作流：三种拆法",
      summary: "补充一句背景说明",
      categoryId: 10,
    })
    expect(dialog).toBeTruthy()
  })
})

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

const svc = vi.hoisted(() => ({ getSourceCategories: vi.fn(), setCategoryDefaultChannel: vi.fn(), deleteSourceCategory: vi.fn() }))
vi.mock("@/services/source-category-service", () => svc)
vi.mock("@/services/content-workspace-service", () => ({
  getContentWorkspace: vi.fn().mockResolvedValue({ organization: { id: "org-1" }, canManage: true }),
}))

import { SourceCategoriesPage } from "@/pages/source-categories-page"

const row = (id: number, name: string, parentId: number | null, defaultChannel: string | null) => ({
  id, organizationId: "org-1", parentId, name, iconUrl: null, sortOrder: id, isActive: true, description: null, defaultChannel,
})

it("shows group, channel and subcategory, and maps only channels to a reader page", async () => {
  svc.getSourceCategories.mockResolvedValue([row(1, "工具与创意", null, null), row(2, "提示词", 1, "prompt"), row(3, "古风人物", 2, null)])
  svc.setCategoryDefaultChannel.mockResolvedValue(undefined)
  const user = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><SourceCategoriesPage /></QueryClientProvider>)

  expect(await screen.findByText("古风人物")).toBeInTheDocument()
  expect(screen.getAllByRole("combobox")).toHaveLength(1)
  expect(screen.getByRole("button", { name: "为 工具与创意 新增栏目" })).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "为 提示词 新增子类" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: /^为 古风人物/ })).not.toBeInTheDocument()

  await user.click(screen.getByRole("combobox", { name: "提示词 对应的读者站页面" }))
  expect(screen.queryByRole("option", { name: "AI 速递" })).not.toBeInTheDocument()
  await user.click(await screen.findByRole("option", { name: "教程课程" }))
  expect(svc.setCategoryDefaultChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), "tutorial")
})

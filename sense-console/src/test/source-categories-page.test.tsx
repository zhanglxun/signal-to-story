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

it("maintains the default channel with one click per row", async () => {
  svc.getSourceCategories.mockResolvedValue([row(1, "图像提示词", null, "prompt"), row(2, "建筑设计", 1, null)])
  svc.setCategoryDefaultChannel.mockResolvedValue(undefined)
  const user = userEvent.setup()
  render(<QueryClientProvider client={new QueryClient()}><SourceCategoriesPage /></QueryClientProvider>)

  const child = await screen.findByRole("combobox", { name: "建筑设计 的默认栏目" })
  expect(child).toHaveTextContent("沿用上级（提示词）")
  await user.click(child)
  expect(screen.queryByRole("option", { name: "AI 速递" })).not.toBeInTheDocument()
  await user.click(await screen.findByRole("option", { name: "教程课程" }))
  expect(svc.setCategoryDefaultChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), "tutorial")
})

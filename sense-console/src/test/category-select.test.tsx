import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { CategorySelect } from "@/components/source-categories/category-select"
import { isInCategory, type SourceCategory } from "@/contracts/source-category"

const row = (id: number, name: string, parentId: number | null, defaultChannel: string | null) =>
  ({ id, name, parentId, defaultChannel, sortOrder: id }) as SourceCategory
const categories = [row(1, "工具与创意", null, null), row(2, "提示词", 1, "prompt"), row(3, "古风人物", 2, null)]

it("offers channels and subcategories, with menu groups only as headings", async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<CategorySelect categories={categories} value={3} onChange={onChange} ariaLabel="栏目" />)
  expect(screen.getByRole("combobox")).toHaveTextContent("提示词 / 古风人物")
  await user.click(screen.getByRole("combobox"))
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["提示词", "古风人物"])
  await user.click(screen.getByRole("option", { name: "提示词" }))
  expect(onChange).toHaveBeenCalledWith(2)
})

it("filters a channel together with its subcategories", () => {
  expect(isInCategory(categories, 3, 2)).toBe(true)
  expect(isInCategory(categories, 2, 3)).toBe(false)
  expect(isInCategory(categories, null, 2)).toBe(false)
})

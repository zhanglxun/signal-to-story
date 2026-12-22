import { expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ select: "", update: {} as { error?: { code: string } } }))
vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({
    from: () => ({
      select: (columns: string) => {
        state.select = columns
        return { eq: () => ({ order: async () =>
          columns.includes("default_channel")
            ? { data: null, error: { code: "42703" } }
            : { data: [{ id: 1, organization_id: "o1", parent_id: null, name: "知识沉淀" }], error: null } }) }
      },
      update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: state.update.error }) }) }) }),
    }),
  }),
}))

import { getSourceCategories, setCategoryDefaultChannel } from "@/services/source-category-service"

it("still lists categories on a database without the default_channel column", async () => {
  const [category] = await getSourceCategories("o1")
  expect(state.select).not.toMatch(/default_channel|\*/)
  expect(category).toMatchObject({ name: "知识沉淀", defaultChannel: null })
})

it("says the database needs the update when the default channel cannot be saved", async () => {
  state.update.error = { code: "PGRST204" }
  await expect(setCategoryDefaultChannel({ id: 1, organizationId: "o1" }, "tutorial")).rejects.toThrow("数据库还没更新")
})

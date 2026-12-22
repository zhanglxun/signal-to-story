// @vitest-environment node
// 20261222103548_source_category_three_levels: menu group → channel → subcategory, and no deeper.
import { afterAll, beforeAll, expect, it } from "vitest"

import { createSupabaseTestDb, seedOrganization, type SeededOrganization, type SupabaseTestDb } from "../../../testing/db/pglite-harness"

let db: SupabaseTestDb
let org: SeededOrganization
beforeAll(async () => {
  db = await createSupabaseTestDb()
  org = await seedOrganization(db, { members: [{ role: "owner" }] })
}, 60_000)
afterAll(async () => { await db?.close() })

const run = <T = { id: number }>(sql: string, params: unknown[]) =>
  db.asUser(org.members.owner, async (tx) => (await tx.query<T>(sql, params)).rows)
const add = async (name: string, parent: number | null) =>
  (await run("insert into public.source_categories(organization_id,name,parent_id,created_by,updated_by) values($1,$2,$3,$4,$4) returning id",
    [org.organizationId, name, parent, org.members.owner]))[0].id
const move = (id: number, parent: number | null) => run("update public.source_categories set parent_id=$2 where id=$1 returning id", [id, parent])

it("allows three levels and rejects a fourth, however it is reached", async () => {
  const group = await add("工具与创意", null)
  const channel = await add("提示词", group)
  const sub = await add("古风人物", channel)
  await expect(add("第四层", sub)).rejects.toThrow(/最多支持三层/)

  const other = await add("发现", null)
  await expect(move(group, other)).rejects.toThrow(/下面还有子分类/)
  await expect(move(channel, sub)).rejects.toThrow(/最多支持三层/)
  await expect(move(channel, other)).resolves.toHaveLength(1)
  await expect(move(sub, null)).resolves.toHaveLength(1)
})

// @vitest-environment node
// Rehearse the generated step-7 release (1.0.0: capture fields + inbox edit) on a database shaped like live
// after step 6, with an inbox row captured through the old quick_capture signature. Afterwards the structure
// must equal the repo built to step 7, and the old call shape (no p_category_id) must still work.
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { createSupabaseTestDb, listMigrationFiles, REPO_ROOT, seedOrganization } from "./pglite-harness"
import { buildRelease, pendingMigrations, RELEASES } from "./release"
import { diffSnapshots, snapshotQuery, type SchemaSnapshot } from "./schema-snapshot"

const STEP7 = { ...RELEASES.step7, label: "test" }
const STEP6_LAST = listMigrationFiles().filter((f) => f.slice(0, 14) <= RELEASES.step7.after).at(-1)!
const STEP7_LAST = listMigrationFiles().filter((f) => f.slice(0, 14) <= RELEASES.step7.upTo).at(-1)!

async function afterStep6() {
  const db = await createSupabaseTestDb({ upTo: STEP6_LAST })
  await db.asPostgres(async (tx) => {
    await tx.query("create schema if not exists supabase_migrations")
    await tx.query("create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)")
    await tx.query(
      "insert into supabase_migrations.schema_migrations (version, name) select left(f, 14), substr(f, 16) from unnest($1::text[]) f",
      [db.appliedMigrations.map((f) => f.replace(/\.sql$/, ""))]
    )
  })
  return db
}

type SupabaseTestDb = Awaited<ReturnType<typeof createSupabaseTestDb>>
const snapshot = async (db: SupabaseTestDb) => (await db.asPostgres((tx) => tx.query<{ snapshot: SchemaSnapshot }>(snapshotQuery()))).rows[0].snapshot

describe("1.0.0 release step 7 (capture fields + inbox edit)", () => {
  it("keeps existing inbox rows, accepts old and new quick_capture calls, enables inbox edit, and matches the repo at step 7", async () => {
    const db = await afterStep6()
    const org = await seedOrganization(db, { members: [{ role: "owner" }] })
    const owner = org.members.owner
    const oldCall = (key: string) => db.asUser(owner, async (tx) =>
      (await tx.query<{ r: { event_id: string } }>("select public.quick_capture(p_organization_id => $1, p_url => null, p_note => '旧速记', p_intent => 'capture_only', p_platforms => '{}', p_idempotency_key => $2) as r", [org.organizationId, key])).rows[0].r)
    const before = await oldCall("web-step7-000001")

    await db.db.exec(buildRelease(STEP7))

    const q = <T>(sql: string, params: unknown[] = []) => db.asPostgres(async (tx) => (await tx.query<T>(sql, params)).rows)
    expect((await q<{ version: string }>("select version from supabase_migrations.schema_migrations order by version")).map((h) => h.version))
      .toEqual(listMigrationFiles().filter((f) => f <= STEP7_LAST).map((f) => f.slice(0, 14)))
    expect(await q("select text from public.intake_events where id = $1", [before.event_id])).toEqual([{ text: "旧速记\n\n旧速记" }])
    // One signature only (no PostgREST overload); the old named-argument call shape still resolves.
    expect(await q("select pronargs from pg_proc where proname = 'quick_capture'")).toEqual([{ pronargs: 8 }])
    expect((await oldCall("web-step7-000002")).event_id).toBeTruthy()
    const edited = await db.asUser(owner, async (tx) => (await tx.query<{ p: Record<string, unknown> }>(
      "select (public.edit_intake_event($1, '新标题', '新摘要')).payload as p", [before.event_id])).rows[0].p)
    expect(edited).toMatchObject({ edit: { title: "新标题", summary: "新摘要" } })

    const fresh = await createSupabaseTestDb({ upTo: STEP7_LAST })
    const diff = diffSnapshots(await snapshot(db), await snapshot(fresh))
    await fresh.close()
    for (const [category, d] of Object.entries(diff)) expect({ category, ...d }).toEqual({ category, onlyRemote: [], onlyRepo: [], changed: [] })
    await db.close()
  })

  it("refuses to run twice or on an unexpected history, leaving the database untouched", async () => {
    const db = await afterStep6()
    await db.db.exec(buildRelease(STEP7))
    await expect(db.db.exec(buildRelease(STEP7))).rejects.toThrow(/expected last applied migration/)
    await db.db.exec("rollback")
    await db.close()

    const drifted = await afterStep6()
    await drifted.asPostgres((tx) => tx.query("insert into supabase_migrations.schema_migrations(version, name) values ('20261201000000', 'unknown')"))
    await expect(drifted.db.exec(buildRelease(STEP7))).rejects.toThrow(/expected last applied migration 20261127100000/)
    await drifted.db.exec("rollback")
    expect((await drifted.asPostgres((tx) => tx.query("select to_regprocedure('public.edit_intake_event(uuid,text,text,bigint)') as r"))).rows).toEqual([{ r: null }])
    await drifted.close()
  })

  it("contains only the step-7 migration, no secrets, and is the committed script; earlier batches are untouched", () => {
    const sql = buildRelease(STEP7)
    expect(pendingMigrations(RELEASES.step7.after, RELEASES.step7.upTo)).toEqual(["20261205100000_capture_fields.sql"])
    expect(sql).not.toMatch(/service_role_key|sb_secret|password\s*=|supabase\.co|stn_[a-f0-9]{64}/i)
    expect(sql).toBe(readFileSync(path.join(REPO_ROOT, "supabase/release", RELEASES.step7.file), "utf8").replace(RELEASES.step7.label, "test"))
    for (const spec of [RELEASES.step1, RELEASES.step2, RELEASES.step3, RELEASES.step4, RELEASES.step5, RELEASES.step6]) {
      expect(buildRelease(spec)).toBe(readFileSync(path.join(REPO_ROOT, "supabase/release", spec.file), "utf8"))
    }
  })
})

// @vitest-environment node
// Rehearse the generated step-8 release (1.0.0: reader accounts + membership) on a database shaped like live
// after 20261223101500, with an organization that already exists. Afterwards the structure must equal the repo
// built from all migrations up to step 8, that organization must have the reader role and the three default
// plans, existing members are unchanged, and a reader can sign up without gaining any back-office view.
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { createSupabaseTestDb, listMigrationFiles, REPO_ROOT, seedOrganization } from "./pglite-harness"
import { buildRelease, pendingMigrations, RELEASES } from "./release"
import { diffSnapshots, snapshotQuery, type SchemaSnapshot } from "./schema-snapshot"

const STEP8 = { ...RELEASES.step8, label: "test" }
const BEFORE_LAST = listMigrationFiles().filter((f) => f.slice(0, 14) <= RELEASES.step8.after).at(-1)!
const STEP8_LAST = listMigrationFiles().filter((f) => f.slice(0, 14) <= RELEASES.step8.upTo).at(-1)!

async function beforeStep8() {
  const db = await createSupabaseTestDb({ upTo: BEFORE_LAST })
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

describe("1.0.0 release step 8 (reader accounts + membership)", () => {
  it("seeds the reader role and plans, lets a reader sign up, and matches the repo at step 8", async () => {
    const db = await beforeStep8()
    const org = await seedOrganization(db, { members: [{ role: "owner" }] })

    await db.db.exec(buildRelease(STEP8))

    const q = <T>(sql: string, params: unknown[] = []) => db.asPostgres(async (tx) => (await tx.query<T>(sql, params)).rows)
    expect((await q<{ version: string }>("select version from supabase_migrations.schema_migrations order by version")).map((h) => h.version))
      .toEqual(listMigrationFiles().filter((f) => f <= STEP8_LAST).map((f) => f.slice(0, 14)))
    expect(await q("select plan_key, amount_cents, duration_days from public.membership_plans where organization_id = $1 order by sort_order", [org.organizationId]))
      .toEqual([
        { plan_key: "free", amount_cents: 0, duration_days: null },
        { plan_key: "monthly", amount_cents: 2900, duration_days: 30 },
        { plan_key: "annual", amount_cents: 26900, duration_days: 365 },
      ])
    expect(await q("select permissions, is_assignable from public.organization_roles where organization_id = $1 and role_key = 'reader'", [org.organizationId]))
      .toEqual([{ permissions: ["site.read"], is_assignable: false }])
    // 24 tables: accounts are shared with the back office, so there is no reader account table.
    const tables = await q<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public' order by 1")
    expect(tables).toHaveLength(24)
    expect(tables.map((t) => t.tablename).filter((t) => t.startsWith("membership_") || t.startsWith("reader_")))
      .toEqual(["membership_orders", "membership_plans", "membership_redemption_codes"])

    const [reader] = await q<{ id: string }>("insert into auth.users(email, email_confirmed_at) values ('step8@example.invalid', now()) returning id")
    const account = await db.asUser(reader.id, async (tx) =>
      (await tx.query<{ r: { display_name: string; role: string } }>("select public.ensure_reader_account($1) as r", [org.organizationId])).rows[0].r)
    expect(account).toMatchObject({ display_name: "step8", role: "reader" })
    const seen = (user: string) =>
      db.asUser(user, async (tx) => (await tx.query(
        `select (select count(*)::int from public.organizations) as organizations, (select count(*)::int from public.organization_members) as members,
           (select count(*)::int from public.profiles) as profiles`)).rows[0])
    expect(await seen(reader.id)).toEqual({ organizations: 0, members: 1, profiles: 1 })
    expect(await seen(org.members.owner)).toEqual({ organizations: 1, members: 2, profiles: 2 })
    expect(await q("select role from public.organization_members where user_id = $1", [org.members.owner])).toEqual([{ role: "owner" }])

    const fresh = await createSupabaseTestDb({ upTo: STEP8_LAST })
    const diff = diffSnapshots(await snapshot(db), await snapshot(fresh))
    await fresh.close()
    for (const [category, d] of Object.entries(diff)) expect({ category, ...d }).toEqual({ category, onlyRemote: [], onlyRepo: [], changed: [] })
    await db.close()
  })

  it("refuses to run twice or on an unexpected history, leaving the database untouched", async () => {
    const db = await beforeStep8()
    await db.db.exec(buildRelease(STEP8))
    await expect(db.db.exec(buildRelease(STEP8))).rejects.toThrow(/expected last applied migration/)
    await db.db.exec("rollback")
    await db.close()

    const drifted = await beforeStep8()
    await drifted.asPostgres((tx) => tx.query("insert into supabase_migrations.schema_migrations(version, name) values ('20261223200000', 'unknown')"))
    await expect(drifted.db.exec(buildRelease(STEP8))).rejects.toThrow(/expected last applied migration 20261223101500/)
    await drifted.db.exec("rollback")
    expect((await drifted.asPostgres((tx) => tx.query(
      `select to_regclass('public.membership_plans') as plans,
         (select count(*)::int from information_schema.columns where table_name = 'organization_members' and column_name = 'membership_expires_at') as columns`
    ))).rows).toEqual([{ plans: null, columns: 0 }])
    await drifted.close()
  })

  it("contains only the step-8 migration, no secrets, and is the committed script; earlier batches are untouched", () => {
    const sql = buildRelease(STEP8)
    expect(pendingMigrations(RELEASES.step8.after, RELEASES.step8.upTo)).toEqual(["20261224100000_reader_membership.sql"])
    expect(sql).not.toMatch(/service_role_key|sb_secret|password\s*=|supabase\.co|stn_[a-f0-9]{64}/i)
    expect(sql).toBe(readFileSync(path.join(REPO_ROOT, "supabase/release", RELEASES.step8.file), "utf8").replace(RELEASES.step8.label, "test"))
    for (const spec of [RELEASES.step1, RELEASES.step2, RELEASES.step3, RELEASES.step4, RELEASES.step5, RELEASES.step6, RELEASES.step7]) {
      expect(buildRelease(spec)).toBe(readFileSync(path.join(REPO_ROOT, "supabase/release", spec.file), "utf8"))
    }
  })
})

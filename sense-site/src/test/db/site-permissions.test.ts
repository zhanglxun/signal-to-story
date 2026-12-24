// @vitest-environment node
// Real permission isolation: every migration in supabase/migrations is applied to an in-process PGlite database,
// then anon / back-office identities query content_documents the way PostgREST would. The reader site reads only
// the published_* columns of published rows (20261126100000_publish_on_documents.sql).
import type { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"

import { asIdentity, createMigratedDatabase, expectDenied, listMigrations, type Identity } from "./pglite-harness"

const ids = {
  org: "00000000-0000-4000-8000-000000000001",
  publisher: "00000000-0000-4000-8000-0000000000a1",
  editor: "00000000-0000-4000-8000-0000000000a2",
  reader: "00000000-0000-4000-8000-0000000000a3",
  stranger: "00000000-0000-4000-8000-0000000000a4",
  otherReader: "00000000-0000-4000-8000-0000000000a5",
}
const anon: Identity = { role: "anon" }
const as = (userId: string): Identity => ({ role: "authenticated", userId, isAnonymous: false })
const SITE_META = { slug: "public-one", summary: "Public summary", format: "article", cover_url: "", cover_alt: "", media: [], source_refs: [], channel: "analysis", tags: [], related_ids: [] }
const READER_COLUMNS = "id, slug, published_revision, published_title, published_body, published_meta, published_at"

let db: PGlite
let publishedDoc: string
let draftDoc: string

async function count(identity: Identity, sql: string, params: unknown[] = []) {
  return asIdentity(db, identity, async (tx) => {
    const { rows } = await tx.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)
    return rows[0].n
  })
}

beforeAll(async () => {
  db = await createMigratedDatabase()
  await db.exec(`
    insert into auth.users (id, email, email_confirmed_at, is_anonymous) values
      ('${ids.publisher}', 'pub@example.invalid', now(), false),
      ('${ids.editor}', 'edit@example.invalid', now(), false),
      ('${ids.reader}', 'reader@example.invalid', now(), false),
      ('${ids.stranger}', 'stranger@example.invalid', now(), false),
      ('${ids.otherReader}', 'other@example.invalid', now(), false);
    insert into public.profiles (user_id, email, display_name) values
      ('${ids.publisher}', 'pub@example.invalid', 'Publisher'),
      ('${ids.editor}', 'edit@example.invalid', 'Editor');
    insert into public.organizations (id, slug, name) values ('${ids.org}', 'site-org', 'Site org');
    insert into public.organization_roles (organization_id, role_key, name, description, permissions, assignment_permission) values
      ('${ids.org}', 'owner', 'Owner', 't', array['content.view','content.manage','content.review','content.publish','account.manage'], 'owner.grant'),
      ('${ids.org}', 'member', 'Editor', 't', array['content.view','content.manage'], 'account.manage');
    insert into public.organization_members (organization_id, user_id, role) values
      ('${ids.org}', '${ids.publisher}', 'owner'), ('${ids.org}', '${ids.editor}', 'member');
    -- The migration seeds the reader role and the plans for organizations that already exist;
    -- this one is created afterwards.
    insert into public.organization_roles
      (organization_id, role_key, name, description, permissions, assignment_permission, is_system, is_assignable) values
      ('${ids.org}', 'reader', 'Reader', 't', array['site.read'], 'account.manage', true, false);
    insert into public.membership_plans
      (organization_id, plan_key, name, tagline, badge, amount_cents, duration_days, billing_label,
       benefits, entitlements, sort_order, is_highlighted, is_active) values
      ('${ids.org}', 'free', 'Free', '', '', 0, null, '', '[]', '{}', 10, false, true),
      ('${ids.org}', 'monthly', 'Monthly', '', '', 2900, 30, '/ 月', '[]', '{}', 20, false, true),
      ('${ids.org}', 'annual', 'Annual', 'Tagline', 'Badge', 26900, 365, '/ 年', '["Benefit"]',
       '{"ask_daily_limit":"30"}', 30, true, true),
      ('${ids.org}', 'legacy', 'Legacy', '', '', 9900, 90, '', '[]', '{}', 40, false, false);
  `)

  await asIdentity(
    db,
    as(ids.publisher),
    async (tx) => {
      const item = await tx.query<{ id: string }>(
        "insert into public.work_items (organization_id, kind, title) values ($1, 'article', 'Card') returning id",
        [ids.org]
      )
      const insertDoc = async (platform: string, title: string, body: string) =>
        (
          await tx.query<{ id: string }>(
            `insert into public.content_documents (organization_id, work_item_id, platform, title, body)
             values ($1, $2, $3, $4, $5) returning id`,
            [ids.org, item.rows[0].id, platform, title, body]
          )
        ).rows[0].id
      publishedDoc = await insertDoc("master", "Public", "# Public body")
      draftDoc = await insertDoc("x", "Draft", "Draft body")
      await tx.query("update public.content_documents set status = 'in_review' where id = $1", [publishedDoc])
      await tx.query("update public.content_documents set status = 'approved', review_note = 'ok' where id = $1", [publishedDoc])
      const request = await tx.query<{ id: string }>(
        "select (public.create_approval_request($1, 'publish_site', 'content_document', $2, 1, 'test', $3::jsonb)).id as id",
        [ids.org, publishedDoc, JSON.stringify({ site_meta: SITE_META })]
      )
      await tx.query("select public.decide_approval_request($1, 'approved')", [request.rows[0].id])
      await tx.query("select public.publish_document($1, 1, $2::jsonb)", [
        publishedDoc,
        JSON.stringify(SITE_META),
      ])
    },
    { commit: true }
  )
}, 60_000)

describe("migrations", () => {
  it("applies every migration, including the publish-on-documents layer", () => {
    expect(listMigrations()).toContain("20261126100000_publish_on_documents.sql")
  })
})

describe("anon reader", () => {
  it("sees only published rows, through the published columns", async () => {
    expect(await count(anon, `select ${READER_COLUMNS} from public.content_documents`)).toBe(1)
    const row = await asIdentity(db, anon, async (tx) =>
      (await tx.query<{ slug: string; published_title: string; published_body: string }>(
        `select ${READER_COLUMNS} from public.content_documents where slug = 'public-one'`
      )).rows[0]
    )
    expect(row).toMatchObject({ slug: "public-one", published_title: "Public", published_body: "# Public body" })
  })

  it("cannot read draft columns, select *, or write anything", async () => {
    expect(await expectDenied(db, anon, (tx) => tx.query("select * from public.content_documents"))).not.toBeNull()
    expect(await expectDenied(db, anon, (tx) => tx.query("select body from public.content_documents"))).not.toBeNull()
    expect(await expectDenied(db, anon, (tx) => tx.query("select review_note from public.content_documents"))).not.toBeNull()
    expect(await expectDenied(db, anon, (tx) => tx.query("update public.content_documents set published_title = 'x'"))).not.toBeNull()
    expect(await expectDenied(db, anon, (tx) => tx.query("select * from public.work_items"))).not.toBeNull()
  })

  it("keeps the published snapshot when the document is edited, and loses it when unpublished", async () => {
    await asIdentity(
      db,
      as(ids.publisher),
      (tx) => tx.query("update public.content_documents set body = 'Changed after publishing' where id = $1", [publishedDoc]),
      { commit: true }
    )
    const body = await asIdentity(db, anon, async (tx) =>
      (await tx.query<{ published_body: string }>("select published_body from public.content_documents where id = $1", [publishedDoc])).rows[0]
        .published_body
    )
    expect(body).toBe("# Public body")

    await asIdentity(db, as(ids.publisher), (tx) => tx.query("select public.unpublish_document($1)", [publishedDoc]), { commit: true })
    expect(await count(anon, `select ${READER_COLUMNS} from public.content_documents`)).toBe(0)
  })
})

describe("back office", () => {
  it("cannot write published columns directly, even with content.publish", async () => {
    expect(await expectDenied(
      db, as(ids.publisher), (tx) =>
        tx.query("update public.content_documents set published_at = now(), published_title = 'x' where id = $1", [draftDoc])
      )
    ).not.toBeNull()
  })

  it("an editor without content.publish cannot publish", async () => {
    expect(await expectDenied(
      db, as(ids.editor), (tx) =>
        tx.query("select public.publish_document($1, 1, $2::jsonb)", [draftDoc, JSON.stringify({ slug: "draft", summary: "s" })])
      )
    ).not.toBeNull()
  })
})

describe("authenticated account without org membership", () => {
  it("cannot read back-office tables or draft documents, while anon keeps reading published columns", async () => {
    const reader = as(ids.reader)

    for (const table of [
      "public.work_items",
      "public.organizations",
      "public.organization_members",
      "public.profiles",
      "public.audit_events",
      "public.content_documents",
    ]) {
      const result = await asIdentity(db, reader, async (tx) => {
        try {
          const { rows } = await tx.query<{ n: number }>(`select count(*)::int as n from ${table}`)
          return rows[0].n
        } catch {
          return 0
        }
      })
      expect(result).toBe(0)
    }

    // Re-publish so we verify anon still reads public columns independently of authenticated readers.
    await asIdentity(
      db,
      as(ids.publisher),
      async (tx) => {
        await tx.query("update public.content_documents set status = 'in_review' where id = $1", [publishedDoc])
        await tx.query("update public.content_documents set status = 'approved', review_note = 'ok' where id = $1", [publishedDoc])
        const request = await tx.query<{ id: string }>(
          "select (public.create_approval_request($1, 'publish_site', 'content_document', $2, 2, 'republish', $3::jsonb)).id as id",
          [ids.org, publishedDoc, JSON.stringify({ site_meta: SITE_META })]
        )
        await tx.query("select public.decide_approval_request($1, 'approved')", [request.rows[0].id])
        await tx.query("select public.publish_document($1, 2, $2::jsonb)", [publishedDoc, JSON.stringify(SITE_META)])
      },
      { commit: true }
    )

    expect(await count(anon, `select ${READER_COLUMNS} from public.content_documents`)).toBe(1)
    expect(await count(reader, "select id from public.content_documents")).toBe(0)
  })
})

describe("reader membership boundary", () => {
  const reader = as(ids.reader)
  const own = "select order_no from public.membership_orders where organization_id = $1 and user_id = $2"
  const backOfficeTables = [
    "organizations",
    "organization_roles",
    "work_items",
    "content_documents",
    "audit_events",
    "membership_redemption_codes",
  ]

  /** Rows the identity can see; a refused SELECT counts as none. */
  const visible = async (identity: Identity, table: string) =>
    (await expectDenied(db, identity, (tx) => tx.query(`select 1 from public.${table}`))) === null
      ? count(identity, `select 1 from public.${table}`)
      : 0

  const rows = async <T,>(identity: Identity, sql: string) =>
    asIdentity(db, identity, async (tx) => (await tx.query<T>(sql)).rows)

  beforeAll(async () => {
    for (const userId of [ids.reader, ids.otherReader])
      await asIdentity(db, as(userId), (tx) => tx.query("select public.ensure_reader_account($1)", [ids.org]), { commit: true })
    await asIdentity(
      db,
      reader,
      (tx) => tx.query("select public.create_membership_order($1, 'annual', 'alipay', 'boundary-test-1')", [ids.org]),
      { commit: true }
    )
    await asIdentity(
      db,
      as(ids.publisher),
      (tx) => tx.query("select public.admin_create_redemption_codes($1, 'Batch', 'annual', 1)", [ids.org]),
      { commit: true }
    )
  })

  it("gives an account that never registered no back-office or reader rows", async () => {
    // Guards against a vacuous pass: every table checked here has something to leak.
    for (const table of [...backOfficeTables, "profiles", "organization_members", "membership_orders"]) {
      const { rows: all } = await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)
      expect(all[0].n, table).toBeGreaterThan(0)
    }
    for (const table of [...backOfficeTables, "profiles", "organization_members", "membership_orders"])
      expect(await visible(as(ids.stranger), table), table).toBe(0)
  })

  it("shows a registered reader only their own profile and membership row", async () => {
    expect(await rows(reader, "select user_id from public.profiles")).toEqual([{ user_id: ids.reader }])
    expect(await rows(reader, "select user_id, role from public.organization_members")).toEqual([
      { user_id: ids.reader, role: "reader" },
    ])
    for (const table of backOfficeTables) expect(await visible(reader, table), table).toBe(0)
  })

  it("does not let a reader change their role or membership time", async () => {
    for (const change of ["role = 'owner'", "membership_expires_at = now() + interval '1 year'"])
      expect(
        await expectDenied(db, reader, (tx) => tx.query(`update public.organization_members set ${change}`)),
        change
      ).not.toBeNull()
    const { rows: after } = await db.query(
      "select role, membership_expires_at from public.organization_members where user_id = $1",
      [ids.reader]
    )
    expect(after).toEqual([{ role: "reader", membership_expires_at: null }])
  })

  it("shows anon only plans on sale, with their display columns, and nothing about readers", async () => {
    const plans = await rows<{ plan_key: string }>(
      anon,
      `select plan_key, name, tagline, badge, amount_cents, duration_days, billing_label, benefits,
              entitlements, sort_order, is_highlighted, is_active
       from public.membership_plans where organization_id = '${ids.org}' order by sort_order`
    )
    expect(plans.map((plan) => plan.plan_key)).toEqual(["free", "monthly", "annual"])
    expect(plans[2]).toMatchObject({
      tagline: "Tagline", badge: "Badge", billing_label: "/ 年", benefits: ["Benefit"],
      entitlements: { ask_daily_limit: "30" }, is_highlighted: true,
    })
    for (const table of ["profiles", "organization_members", "membership_orders", "membership_redemption_codes"])
      expect(await expectDenied(db, anon, (tx) => tx.query(`select * from public.${table}`)), table).not.toBeNull()
  })

  it("lets a signed-in reader see their own order and change none, while anon keeps reading articles", async () => {
    expect(await count(reader, own, [ids.org, ids.reader])).toBe(1)
    expect(await count(reader, "select id from public.membership_orders")).toBe(1)
    expect(await count(as(ids.otherReader), "select id from public.membership_orders")).toBe(0)
    expect(await count(anon, `select ${READER_COLUMNS} from public.content_documents`)).toBe(1)
    expect(
      await expectDenied(db, reader, (tx) => tx.query("update public.membership_orders set status = 'paid'"))
    ).not.toBeNull()
  })

  it("needs the user_id filter: a back-office account can read other readers' orders", async () => {
    const admin = as(ids.publisher)
    expect(await count(admin, "select id from public.membership_orders")).toBe(1)
    expect(await count(admin, own, [ids.org, ids.publisher])).toBe(0)
    expect(await count(as(ids.editor), "select id from public.membership_orders")).toBe(0)
  })
})

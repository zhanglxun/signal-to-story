// @vitest-environment node
// Reader accounts, membership plans, orders and redemption codes (20261224100000_reader_membership.sql):
// a reader is an ordinary account with the 'reader' role and no back-office reach, plans are configured by the
// owner, every write goes through an RPC, and paid orders are the ledger membership_expires_at is folded from.
import { readFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createSupabaseTestDb, MIGRATIONS_DIR, seedOrganization, type DbTx, type SupabaseTestDb } from "../../../testing/db/pglite-harness"

let db: SupabaseTestDb

beforeAll(async () => {
  db = await createSupabaseTestDb()
}, 60_000)
afterAll(async () => {
  await db?.close()
})

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = (await promise.then(() => null, (e: unknown) => e)) as { code?: string; message?: string } | null
  expect(error, `expected ${code}`).not.toBeNull()
  expect(error?.code, error?.message).toBe(code)
}

interface Order {
  id: string
  user_id: string
  order_no: string
  plan_key: string
  plan_name: string
  amount_cents: number
  duration_days: number
  channel: string
  status: string
  idempotency_key: string
  external_trade_no: string | null
  redemption_code_id: string | null
  expires_at: string | null
  paid_at: string | null
  period_starts_at: string | null
  period_ends_at: string | null
  closed_at: string | null
  created_at: string
}
interface Snapshot {
  user_id: string
  email: string
  display_name: string
  role: string
  is_active: boolean
  plan_key: string | null
  plan_name: string | null
  expires_at: string | null
  server_now: string
}
interface Code {
  id: string
  code: string
  batch_id: string
  plan_key: string
  duration_days: number
  max_redemptions: number
  redeemed_count: number
  disabled_at: string | null
}

const DAY = 86_400_000
const days = (from: string | null, to: string | null) => (Date.parse(to!) - Date.parse(from!)) / DAY

/** The migration seeds the reader role and plans for existing organizations only, so test organizations add their own. */
async function setup() {
  const org = await seedOrganization(db, {
    members: [{ role: "owner" }, { role: "admin", permissions: ["content.view", "account.manage"] }, { role: "member" }, { role: "viewer" }],
  })
  await db.asPostgres(async (tx) => {
    await tx.query(
      `insert into public.organization_roles (organization_id, role_key, name, description, permissions, assignment_permission, is_system, is_assignable)
       values ($1, 'reader', '读者', '读者站注册账号', array['site.read'], 'account.manage', true, false)`,
      [org.organizationId]
    )
    await tx.query(
      `insert into public.membership_plans (organization_id, plan_key, name, amount_cents, duration_days)
       values ($1, 'free', '免费读者', 0, null), ($1, 'monthly', '星火月度会员', 2900, 30), ($1, 'annual', '星火年度会员', 26900, 365)`,
      [org.organizationId]
    )
  })
  const { owner, admin, member, viewer } = org.members
  return { orgId: org.organizationId, owner, admin, member, viewer }
}

async function newUser({ confirmed = true, local = `reader-${crypto.randomUUID().slice(0, 8)}` } = {}) {
  const email = `${local}@Example.invalid`
  const r = await db.asPostgres((tx) =>
    tx.query<{ id: string }>(
      `insert into auth.users(email, email_confirmed_at) values ($1, ${confirmed ? "now()" : "null"}) returning id`,
      [email]
    )
  )
  return r.rows[0].id
}

const one = async <T>(tx: DbTx, sql: string, params: unknown[] = []) => (await tx.query<{ r: T }>(sql, params)).rows[0].r
const asUser = <T>(user: string, sql: string, params: unknown[] = []) => db.asUser(user, (tx) => one<T>(tx, sql, params))
const rows = <T>(sql: string, params: unknown[] = []) => db.asPostgres(async (tx) => (await tx.query<T>(sql, params)).rows)

const ensure = (user: string, org: string, name: string | null = null) =>
  asUser<Snapshot>(user, "select public.ensure_reader_account($1, $2) as r", [org, name])
async function newReader(org: string) {
  const user = await newUser()
  await ensure(user, org)
  return user
}
const order = (user: string, org: string, plan = "monthly", channel = "alipay", key: string = crypto.randomUUID()) =>
  asUser<{ order: Order; server_now: string }>(user, "select public.create_membership_order($1, $2, $3, $4) as r", [org, plan, channel, key])
    .then((r) => r.order)
const cancel = (user: string, id: string) =>
  asUser<{ order: Order }>(user, "select public.cancel_membership_order($1) as r", [id]).then((r) => r.order)
const redeem = (user: string, org: string, code: string) =>
  asUser<{ order: Order; membership: Snapshot }>(user, "select public.redeem_membership_code($1, $2) as r", [org, code])
const pay = (o: Order, trade: string, { amount = o.amount_cents, channel = o.channel, orderNo = o.order_no } = {}) =>
  db.asServiceRole((tx) =>
    one<{ order_no: string; status: string }>(tx, "select public.fulfill_membership_payment($1, $2, $3, $4) as r", [orderNo, channel, trade, amount])
  )
const grant = (actor: string, org: string, user: string, dayCount: number, key: string = crypto.randomUUID(), plan = "monthly", amount = 0) =>
  asUser<{ order: Order; membership: Snapshot }>(actor, "select public.admin_grant_membership($1, $2, $3, $4, $5, $6, 'note') as r", [org, user, plan, dayCount, key, amount])
const confirm = (actor: string, id: string, trade: string | null = null) =>
  asUser<{ order: Order; membership: Snapshot }>(actor, "select public.admin_confirm_membership_order($1, $2, 'seen in the app') as r", [id, trade])
const close = (actor: string, id: string) =>
  asUser<{ order: Order; membership: Snapshot }>(actor, "select public.admin_close_membership_order($1, 'refund') as r", [id])
const revoke = (actor: string, org: string, user: string, note = "chargeback") =>
  asUser<{ revoked_orders: number; refund_due_cents: number; membership: Snapshot }>(actor, "select public.admin_revoke_membership($1, $2, $3) as r", [org, user, note])
const createCodes = (
  actor: string, org: string,
  { plan = "monthly", quantity = 1, uses = 1, starts = null as string | null, expires = null as string | null, duration = null as number | null, batch = "launch" } = {}
) =>
  db.asUser(actor, async (tx) =>
    (await tx.query<Code>("select * from public.admin_create_redemption_codes($1, $2, $3, $4, $5, $6, $7, $8)", [org, batch, plan, quantity, uses, starts, expires, duration])).rows
  )
const disable = (actor: string, org: string, ids: string[]) =>
  asUser<number>(actor, "select public.admin_disable_redemption_codes($1, $2) as r", [org, ids])
interface PlanInput {
  key: string
  name: string | null
  amount: number | null
  duration: number | null
  label: string
  tagline: string
  badge: string
  benefits: unknown
  entitlements: unknown
  sort: number | null
  highlighted: boolean | null
  active: boolean | null
}
interface Plan {
  plan_key: string
  name: string
  amount_cents: number
  duration_days: number | null
  billing_label: string
  tagline: string
  badge: string
  benefits: string[]
  entitlements: Record<string, string>
  sort_order: number
  is_highlighted: boolean
  is_active: boolean
}
const upsertPlan = (actor: string, org: string, input: Partial<PlanInput> = {}) => {
  const p: PlanInput = {
    key: "monthly", name: "星火月度会员", amount: 2900, duration: 30, label: "/ 月", tagline: "", badge: "",
    benefits: [], entitlements: {}, sort: 100, highlighted: false, active: true, ...input,
  }
  return db.asUser(actor, async (tx) =>
    (await tx.query<Plan>("select * from public.admin_upsert_membership_plan($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13)",
      [org, p.key, p.name, p.amount, p.duration, p.label, p.tagline, p.badge, JSON.stringify(p.benefits), JSON.stringify(p.entitlements), p.sort, p.highlighted, p.active])).rows[0])
}
const deletePlan = (actor: string, org: string, key: string) =>
  db.asUser(actor, (tx) => tx.query("select public.admin_delete_membership_plan($1, $2)", [org, key]))
const orderRow = async (id: string) => (await rows<Order>("select * from public.membership_orders where id = $1", [id]))[0]
const account = async (org: string, user: string) =>
  (await rows<{ email: string; display_name: string; status: string; role: string; membership_expires_at: Date | null; last_seen_at: Date | null }>(
    `select p.email, p.display_name, p.status, m.role, m.membership_expires_at, m.last_seen_at
     from public.organization_members m join public.profiles p on p.user_id = m.user_id
     where m.organization_id = $1 and m.user_id = $2`, [org, user]))[0]
const daysFromNow = async (org: string, user: string) =>
  (await rows<{ d: number }>(
    "select (extract(epoch from membership_expires_at - now()) / 86400)::float8 as d from public.organization_members where organization_id = $1 and user_id = $2", [org, user]))[0].d
/** Move a pending order's deadline into the past. */
const timeOut = (id: string) => rows("update public.membership_orders set expires_at = now() - interval '1 minute' where id = $1", [id])

describe("ensure_reader_account", () => {
  it("creates one profile and one reader membership, named after the email, and renames it", async () => {
    const s = await setup()
    const user = await newUser({ local: "Spark.Reader" })

    const first = await ensure(user, s.orgId)
    expect(first).toMatchObject({
      user_id: user, email: "spark.reader@example.invalid", display_name: "spark.reader", role: "reader", is_active: false, plan_key: null, expires_at: null,
    })
    expect((await ensure(user, s.orgId)).display_name).toBe("spark.reader")
    expect((await ensure(user, s.orgId, "  星火读者  ")).display_name).toBe("星火读者")
    expect((await ensure(user, s.orgId)).display_name).toBe("星火读者") // no name keeps the current one
    expect(await rows("select 1 from public.profiles where user_id = $1", [user])).toHaveLength(1)
    expect(await rows("select role from public.organization_members where user_id = $1", [user])).toEqual([{ role: "reader" }])
    expect(await account(s.orgId, user)).toMatchObject({ role: "reader", status: "active", display_name: "星火读者" })

    // A changed sign-in email follows; last_seen_at is touched at most every 10 minutes.
    await rows("update auth.users set email = $2 where id = $1", [user, `moved-${user}@example.invalid`])
    await rows("update public.organization_members set last_seen_at = now() - interval '1 hour' where user_id = $1", [user])
    const before = (await account(s.orgId, user)).last_seen_at!
    expect((await ensure(user, s.orgId)).email).toBe(`moved-${user}@example.invalid`)
    const touched = (await account(s.orgId, user)).last_seen_at!
    expect(touched.getTime()).toBeGreaterThan(before.getTime())
    await ensure(user, s.orgId)
    expect((await account(s.orgId, user)).last_seen_at).toEqual(touched)

    await expectCode(ensure(user, s.orgId, "字".repeat(41)), "22023")
    await expectCode(ensure(user, crypto.randomUUID()), "P0002")
  })

  it("never changes a back-office role, and can grant membership to staff", async () => {
    const s = await setup()
    for (const [user, role] of [[s.owner, "owner"], [s.admin, "admin"], [s.member, "member"], [s.viewer, "viewer"]]) {
      await rows("update auth.users set email_confirmed_at = now() where id = $1", [user])
      expect((await ensure(user, s.orgId)).role).toBe(role)
      expect((await account(s.orgId, user)).role).toBe(role)
    }
    const mine = await order(s.owner, s.orgId)
    await pay(mine, "STAFF-" + mine.id)
    await grant(s.owner, s.orgId, s.member, 30)
    expect(await daysFromNow(s.orgId, s.member)).toBeCloseTo(30, 2)
    expect((await account(s.orgId, s.owner)).role).toBe("owner")
    expect((await account(s.orgId, s.member)).role).toBe("member")
  })

  it("refuses unconfirmed, anonymous, signed-out and suspended callers", async () => {
    const s = await setup()
    const unconfirmed = await newUser({ confirmed: false })
    await expectCode(ensure(unconfirmed, s.orgId), "42501")
    const user = await newUser()
    await expectCode(
      db.asUser(user, (tx) => tx.query("select public.ensure_reader_account($1)", [s.orgId]), { is_anonymous: true }),
      "42501"
    )
    await expectCode(db.asAnon((tx) => tx.query("select public.ensure_reader_account($1)", [s.orgId])), "42501")
    expect(await rows("select 1 from public.organization_members where organization_id = $1 and role = 'reader'", [s.orgId])).toHaveLength(0)

    const suspended = await newReader(s.orgId)
    const [code] = await createCodes(s.owner, s.orgId)
    await rows("update public.profiles set status = 'suspended' where user_id = $1", [suspended])
    await expectCode(ensure(suspended, s.orgId), "42501")
    await expectCode(order(suspended, s.orgId), "42501")
    await expectCode(redeem(suspended, s.orgId, code.code), "42501")
    expect(await rows("select 1 from public.membership_orders where user_id = $1", [suspended])).toHaveLength(0)
  })
})

describe("isolation", () => {
  it("readers see only themselves and nothing of the back office; only account.manage sees readers", async () => {
    const s = await setup()
    const other = await setup()
    const a = await newReader(s.orgId)
    const b = await newReader(s.orgId)
    const mine = await order(a, s.orgId)
    const theirs = await order(b, s.orgId)
    const [code] = await createCodes(s.owner, s.orgId)
    await db.asPostgres((tx) => tx.query("insert into public.work_items (organization_id, title) values ($1, 'internal')", [s.orgId]))
    const staff = [s.owner, s.admin, s.member, s.viewer]
    const everyone = [...staff, a, b]

    const visible = (user: string) =>
      db.asUser(user, async (tx) => {
        const list = async (sql: string, params: unknown[] = [s.orgId]) => (await tx.query<{ v: string }>(sql, params)).rows.map((r) => r.v).sort()
        return {
          members: await list("select user_id as v from public.organization_members where organization_id = $1"),
          profiles: await list("select user_id as v from public.profiles where user_id = any($1::uuid[])", [everyone]),
          orders: await list("select id as v from public.membership_orders where organization_id = $1"),
          codes: (await list("select id as v from public.membership_redemption_codes where organization_id = $1")).length,
          organizations: (await list("select id as v from public.organizations where id = $1")).length,
          roles: (await list("select role_key as v from public.organization_roles where organization_id = $1")).length,
          workItems: (await list("select id as v from public.work_items where organization_id = $1")).length,
        }
      })
    const nothing = { codes: 0, organizations: 0, roles: 0, workItems: 0 }
    expect(await visible(a)).toEqual({ ...nothing, members: [a], profiles: [a], orders: [mine.id] })
    for (const manager of [s.owner, s.admin]) {
      expect(await visible(manager)).toEqual({
        members: [...everyone].sort(), profiles: [...everyone].sort(), orders: [mine.id, theirs.id].sort(), codes: 1, organizations: 1, roles: 5, workItems: 1,
      })
    }
    for (const colleague of [s.member, s.viewer]) {
      expect(await visible(colleague)).toEqual({
        members: [...staff].sort(), profiles: [...staff].sort(), orders: [], codes: 0, organizations: 1, roles: 5, workItems: 1,
      })
    }
    for (const outsider of [other.member, other.owner, other.admin]) {
      expect(await visible(outsider)).toEqual({ ...nothing, members: [], profiles: [], orders: [] })
    }
    expect(await db.asUser(a, async (tx) =>
      (await tx.query("select private.has_organization_permission($1, 'content.view') as content, private.has_organization_permission($1, 'account.manage') as account", [s.orgId])).rows[0]))
      .toEqual({ content: false, account: false })

    // Plans: anyone reads active ones; only account.manage of that organization reads a retired one.
    await upsertPlan(s.owner, s.orgId, { active: false })
    const planKeys = async (tx: DbTx) =>
      (await tx.query<{ plan_key: string }>("select plan_key from public.membership_plans where organization_id = $1 order by plan_key", [s.orgId])).rows.map((r) => r.plan_key)
    expect(await db.asAnon(planKeys)).toEqual(["annual", "free"])
    expect(await db.asUser(a, planKeys)).toEqual(["annual", "free"])
    expect(await db.asUser(other.owner, planKeys)).toEqual(["annual", "free"])
    expect(await db.asUser(s.admin, planKeys)).toEqual(["annual", "free", "monthly"])
    for (const table of ["organization_members", "profiles", "membership_orders", "membership_redemption_codes"]) {
      await expectCode(db.asAnon((tx) => tx.query(`select 1 from public.${table}`)), "42501")
    }

    // Other people's orders cannot be cancelled, and staff of another organization cannot touch anything here.
    await expectCode(cancel(a, theirs.id), "P0002")
    for (const outsider of [s.member, other.owner, a]) {
      await expectCode(grant(outsider, s.orgId, a, 30), "42501")
      await expectCode(confirm(outsider, mine.id), "42501")
      await expectCode(close(outsider, mine.id), "42501")
      await expectCode(revoke(outsider, s.orgId, a), "42501")
      await expectCode(createCodes(outsider, s.orgId), "42501")
      await expectCode(disable(outsider, s.orgId, [code.id]), "42501")
      await expectCode(upsertPlan(outsider, s.orgId, { amount: 1 }), "42501")
      await expectCode(deletePlan(outsider, s.orgId, "free"), "42501")
    }
    // A manager of another organization cannot reach this organization's rows through their own organization.
    await expectCode(grant(other.owner, other.orgId, a, 30), "P0002")
    expect(await disable(other.owner, other.orgId, [code.id])).toBe(0)
    expect((await orderRow(mine.id)).status).toBe("pending")
  })
})

describe("tamper resistance", () => {
  it("no client role can write the membership tables, roles or memberships directly", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    await order(reader, s.orgId)
    await createCodes(s.owner, s.orgId)
    const writes = (t: string) => [
      `insert into public.${t} default values`,
      `update public.${t} set organization_id = organization_id`,
      `delete from public.${t}`,
    ]
    const clients = [
      (sql: string) => db.asAnon((tx) => tx.query(sql)),
      (sql: string) => db.asUser(reader, (tx) => tx.query(sql)),
      (sql: string) => db.asUser(s.owner, (tx) => tx.query(sql)),
    ]
    for (const sql of ["membership_plans", "membership_orders", "membership_redemption_codes"].flatMap(writes)) {
      for (const run of [...clients, (q: string) => db.asServiceRole((tx) => tx.query(q))]) await expectCode(run(sql), "42501")
    }
    // service_role keeps its grants on memberships and roles: admin-create-account writes them.
    for (const sql of [
      ...writes("organization_members"),
      ...writes("organization_roles"),
      "update public.organization_members set role = 'owner'",
      "update public.organization_members set membership_expires_at = now() + interval '1 year'",
      "update public.profiles set status = 'active'",
      "update public.profiles set email = 'x@example.invalid'",
    ]) {
      for (const run of clients) await expectCode(run(sql), "42501")
    }
    // The only direct write a reader has is their own display name.
    await db.asUser(reader, (tx) => tx.query("update public.profiles set display_name = 'renamed'"))
    expect(await rows("select user_id from public.profiles where display_name = 'renamed'")).toEqual([{ user_id: reader }])
  })

  it("takes the price from the plan and keeps back-office and callback RPCs away from readers", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const o = await order(reader, s.orgId, "annual", "wechat_pay")
    expect(o).toMatchObject({ plan_key: "annual", plan_name: "星火年度会员", amount_cents: 26900, duration_days: 365, channel: "wechat_pay", status: "pending" })
    expect(o.order_no).toMatch(/^S\d{14}[0-9A-F]{8}$/)

    const callback = "select public.fulfill_membership_payment($1, $2, 'T-forged', $3)"
    const args = [o.order_no, o.channel, o.amount_cents]
    for (const user of [reader, s.owner]) await expectCode(db.asUser(user, (tx) => tx.query(callback, args)), "42501")
    await expectCode(db.asAnon((tx) => tx.query(callback, args)), "42501")
    await expectCode(confirm(reader, o.id), "42501")
    await expectCode(grant(reader, s.orgId, reader, 3660), "42501")
    await expectCode(createCodes(reader, s.orgId), "42501")
    await expectCode(db.asServiceRole((tx) => tx.query("select public.create_membership_order($1, 'monthly', 'alipay', 'service-key-1')", [s.orgId])), "42501")
    await expectCode(db.asUser(reader, (tx) => tx.query("select private.fulfill_membership_order($1, 'x', null)", [o.id])), "42501")
    expect((await orderRow(o.id)).status).toBe("pending")

    await expectCode(order(reader, s.orgId, "monthly", "manual"), "22023")
    await expectCode(order(reader, s.orgId, "monthly", "redemption_code"), "22023")
    await expectCode(order(reader, s.orgId, "monthly", "alipay", "short"), "22023")
    await expectCode(order(reader, s.orgId, "weekly"), "MB002")
    await expectCode(order(reader, s.orgId, "free"), "MB002")
    await upsertPlan(s.owner, s.orgId, { active: false })
    await expectCode(order(reader, s.orgId, "monthly"), "MB002")
  })
})

describe("order lifecycle", () => {
  it("expires in 15 minutes, reuses the same pending order, and closes it on any change", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const first = await order(reader, s.orgId, "monthly", "alipay", "idem-key-0001")
    expect(Date.parse(first.expires_at!) - Date.parse(first.created_at)).toBe(15 * 60_000)
    expect((await order(reader, s.orgId, "monthly", "alipay", "idem-key-0001")).id).toBe(first.id) // replay
    expect((await order(reader, s.orgId)).id).toBe(first.id) // same plan, channel, price

    const otherPlan = await order(reader, s.orgId, "annual")
    expect(otherPlan.id).not.toBe(first.id)
    expect((await orderRow(first.id)).status).toBe("cancelled")
    const otherChannel = await order(reader, s.orgId, "annual", "wechat_pay")
    expect((await orderRow(otherPlan.id)).status).toBe("cancelled")

    await upsertPlan(s.owner, s.orgId, { key: "annual", name: "星火年度会员", amount: 19900, duration: 365 })
    const repriced = await order(reader, s.orgId, "annual", "wechat_pay")
    expect(repriced).toMatchObject({ amount_cents: 19900 })
    expect((await orderRow(otherChannel.id)).status).toBe("cancelled")
    expect((await orderRow(otherChannel.id)).amount_cents).toBe(26900) // snapshot of the price at that time

    await timeOut(repriced.id)
    const fresh = await order(reader, s.orgId, "annual", "wechat_pay")
    expect(fresh.id).not.toBe(repriced.id)
    expect((await orderRow(repriced.id)).status).toBe("expired")
    expect(await rows("select 1 from public.membership_orders where user_id = $1 and status = 'pending'", [reader])).toHaveLength(1)
  })

  it("can be cancelled once, and late payments of cancelled or expired orders are still honoured", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const cancelled = await order(reader, s.orgId)
    expect(await cancel(reader, cancelled.id)).toMatchObject({ status: "cancelled" })
    await expectCode(cancel(reader, cancelled.id), "MB201")

    const late = await order(reader, s.orgId)
    await timeOut(late.id)
    expect(await cancel(reader, late.id)).toMatchObject({ status: "expired" })

    expect(await pay(cancelled, "T-late-1-" + cancelled.id)).toMatchObject({ status: "paid" })
    expect(await pay(late, "T-late-2-" + late.id)).toMatchObject({ status: "paid" })
    expect(await orderRow(late.id)).toMatchObject({ status: "paid", closed_at: null })
    await expectCode(cancel(reader, late.id), "MB201")
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(60, 2)
  })

  it("stops after 20 unpaid orders in 24 hours (MB204)", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    for (let i = 0; i < 20; i++) await order(reader, s.orgId, "monthly", i % 2 ? "alipay" : "wechat_pay")
    // Reusing the still payable pending order is not a new order.
    const [pending] = await rows<Order>("select * from public.membership_orders where user_id = $1 and status = 'pending'", [reader])
    expect((await order(reader, s.orgId, "monthly", pending.channel)).id).toBe(pending.id)
    await expectCode(order(reader, s.orgId, "annual"), "MB204")
    expect((await orderRow(pending.id)).status).toBe("pending") // the refusal rolled back closing it

    await rows("update public.membership_orders set created_at = now() - interval '25 hours' where user_id = $1", [reader])
    expect((await order(reader, s.orgId, "annual")).status).toBe("pending")
  })
})

describe("payment callback", () => {
  it("grants time once however often the provider repeats the notice", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const o = await order(reader, s.orgId)
    const trade = "ALI-" + o.id
    expect(await pay(o, trade)).toEqual({ order_no: o.order_no, status: "paid" })
    const expiresAt = (await account(s.orgId, reader)).membership_expires_at
    expect(await pay(o, trade)).toEqual({ order_no: o.order_no, status: "paid" })
    expect((await account(s.orgId, reader)).membership_expires_at).toEqual(expiresAt)
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(30, 2)
    expect(await rows("select actor_user_id, metadata->>'via' as via from public.audit_events where action = 'membership.order_paid' and target_id = $1", [o.id]))
      .toEqual([{ actor_user_id: null, via: "webhook" }])
    // A second, different payment of an already paid order is not silently accepted.
    await expectCode(pay(o, trade + "-again"), "MB201")
  })

  it("rejects a wrong amount, channel or order, and a reused trade number", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const o = await order(reader, s.orgId)
    await expectCode(pay(o, "T-amount", { amount: o.amount_cents - 1 }), "MB202")
    await expectCode(pay(o, "T-channel", { channel: "wechat_pay" }), "P0002")
    await expectCode(pay(o, "T-order", { orderNo: "S20000101000000DEADBEEF" }), "P0002")
    await expectCode(pay(o, "  "), "22023")
    expect((await orderRow(o.id)).status).toBe("pending")

    const trade = "DUP-" + o.id
    await pay(o, trade)
    const next = await order(reader, s.orgId)
    await expectCode(pay(next, trade), "MB203")
    expect((await orderRow(next.id)).status).toBe("pending")
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(30, 2)
  })

  it("acknowledges a repeated notice for a refunded order without granting time again", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const o = await order(reader, s.orgId)
    const trade = "REF-" + o.id
    await pay(o, trade)
    await close(s.owner, o.id)
    expect(await pay(o, trade)).toEqual({ order_no: o.order_no, status: "refunded" })
    expect((await account(s.orgId, reader)).membership_expires_at).toBeNull()
    await expectCode(pay(o, trade + "-new"), "MB201")
  })

  it("records the trade number when the notice arrives after a manual confirmation", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const o = await order(reader, s.orgId)
    await confirm(s.owner, o.id)
    expect(await pay(o, "LATE-" + o.id)).toEqual({ order_no: o.order_no, status: "paid" })
    expect((await orderRow(o.id)).external_trade_no).toBe("LATE-" + o.id)
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(30, 2)
  })
})

describe("redemption codes", () => {
  it("creates unique codes with validated parameters and an audit record", async () => {
    const s = await setup()
    const codes = await createCodes(s.admin, s.orgId, { quantity: 500, plan: "annual" })
    expect(new Set(codes.map((c) => c.code)).size).toBe(500)
    for (const c of codes) expect(c.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{16}$/)
    expect(codes[0]).toMatchObject({ plan_key: "annual", duration_days: 365, max_redemptions: 1, redeemed_count: 0 })
    expect((await createCodes(s.owner, s.orgId, { duration: 7 }))[0].duration_days).toBe(7)
    expect(await rows("select (metadata->>'quantity')::int as q from public.audit_events where target_id = $1", [codes[0].batch_id])).toEqual([{ q: 500 }])

    await expectCode(createCodes(s.owner, s.orgId, { quantity: 501 }), "22023")
    await expectCode(createCodes(s.owner, s.orgId, { uses: 0 }), "22023")
    await expectCode(createCodes(s.owner, s.orgId, { batch: "  " }), "22023")
    await expectCode(createCodes(s.owner, s.orgId, { duration: 0 }), "22023")
    await expectCode(createCodes(s.owner, s.orgId, { duration: 3661 }), "22023")
    await expectCode(createCodes(s.owner, s.orgId, { expires: "2000-01-01T00:00:00Z" }), "22023")
    await expectCode(createCodes(s.owner, s.orgId, { plan: "weekly" }), "MB002")
  })

  it("normalises what the reader types and records a paid zero-amount order", async () => {
    const s = await setup()
    const [created] = await createCodes(s.owner, s.orgId)
    // A code with the ambiguous digits, typed with the look-alike letters.
    await rows("update public.membership_redemption_codes set code = '0011ABCD0011WXYZ' where id = $1", [created.id])
    const reader = await newUser() // redeeming creates the account
    const r = await redeem(reader, s.orgId, "  ooil-abcd oOlI-wxyz ")
    expect(r.order).toMatchObject({ channel: "redemption_code", status: "paid", amount_cents: 0, duration_days: 30, redemption_code_id: created.id })
    expect(r.membership).toMatchObject({ user_id: reader, is_active: true, plan_key: "monthly", plan_name: "星火月度会员" })
    expect(days(r.order.period_starts_at, r.order.period_ends_at)).toBeCloseTo(30, 5)
    expect(await rows("select redeemed_count from public.membership_redemption_codes where id = $1", [created.id])).toEqual([{ redeemed_count: 1 }])
    await expectCode(redeem(reader, s.orgId, "0011ABCD0011WXYZ"), "MB105")
    await expectCode(redeem(await newUser(), s.orgId, "0011ABCD0011WXYZ"), "MB104")
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(30, 2)
  })

  it("lets a multi-use code serve different readers up to its limit", async () => {
    const s = await setup()
    const [code] = await createCodes(s.owner, s.orgId, { uses: 2 })
    const first = await newUser()
    await redeem(first, s.orgId, code.code.toLowerCase())
    await expectCode(redeem(first, s.orgId, code.code), "MB105")
    await redeem(await newUser(), s.orgId, code.code)
    await expectCode(redeem(await newUser(), s.orgId, code.code), "MB104")
    expect(await rows("select redeemed_count from public.membership_redemption_codes where id = $1", [code.id])).toEqual([{ redeemed_count: 2 }])
  })

  it("rejects disabled, not yet valid, expired, unknown and foreign codes", async () => {
    const s = await setup()
    const other = await setup()
    const reader = await newUser()

    const [off] = await createCodes(s.owner, s.orgId)
    expect(await disable(s.admin, s.orgId, [off.id])).toBe(1)
    expect(await disable(s.admin, s.orgId, [off.id])).toBe(0)
    await expectCode(redeem(reader, s.orgId, off.code), "MB102")

    const [future] = await createCodes(s.owner, s.orgId, { starts: new Date(Date.now() + DAY).toISOString() })
    await expectCode(redeem(reader, s.orgId, future.code), "MB103")

    const [old] = await createCodes(s.owner, s.orgId)
    await rows("update public.membership_redemption_codes set starts_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1", [old.id])
    await expectCode(redeem(reader, s.orgId, old.code), "MB103")

    const [foreign] = await createCodes(other.owner, other.orgId)
    for (const bad of [foreign.code, "NOPE-NOPE-NOPE-NOPE", ""]) await expectCode(redeem(reader, s.orgId, bad), "MB101")
    await expectCode(disable(s.owner, s.orgId, []), "22023")
    expect(await rows("select 1 from public.membership_orders where organization_id = $1", [s.orgId])).toHaveLength(0)
  })
})

describe("membership time", () => {
  it("stacks consecutive purchases, and restarts from now after a lapse", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const monthly = await order(reader, s.orgId, "monthly")
    await pay(monthly, "S1-" + monthly.id)
    const annual = await order(reader, s.orgId, "annual")
    await pay(annual, "S2-" + annual.id)
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(395, 2)
    expect((await orderRow(annual.id)).period_starts_at).toEqual((await orderRow(monthly.id)).period_ends_at)
    expect(await ensure(reader, s.orgId)).toMatchObject({ is_active: true, plan_key: "monthly" }) // the period running now

    // Age both orders by 500 days: the membership lapsed on its own, without any job running.
    await rows(
      `update public.membership_orders set paid_at = paid_at - interval '500 days', period_starts_at = period_starts_at - interval '500 days',
       period_ends_at = period_ends_at - interval '500 days' where user_id = $1`, [reader])
    await rows("update public.organization_members set membership_expires_at = membership_expires_at - interval '500 days' where user_id = $1", [reader])
    const lapsed = await ensure(reader, s.orgId)
    expect(lapsed).toMatchObject({ is_active: false, plan_key: null })
    expect(lapsed.expires_at).not.toBeNull()

    const renewal = await order(reader, s.orgId, "monthly")
    await pay(renewal, "S3-" + renewal.id)
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(30, 2)
  })

  it("refolds the remaining orders in payment order when one is withdrawn", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const short = (await grant(s.owner, s.orgId, reader, 30)).order
    const long = (await grant(s.owner, s.orgId, reader, 365, crypto.randomUUID(), "annual")).order
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(395, 2)

    const closed = await close(s.admin, short.id)
    expect(closed.order.status).toBe("refunded")
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(365, 2)
    const kept = await orderRow(long.id)
    expect(kept.period_starts_at).toEqual(kept.paid_at)
    expect(days(closed.membership.server_now, closed.membership.expires_at)).toBeCloseTo(365, 2)
    expect(closed.membership).toMatchObject({ is_active: true, plan_key: "annual" })
  })
})

describe("back office", () => {
  it("grants once per idempotency key", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const a = await grant(s.admin, s.orgId, reader, 45, "grant-key-0001", "monthly", 1000)
    expect(a.order).toMatchObject({ channel: "manual", status: "paid", amount_cents: 1000, duration_days: 45 })
    const b = await grant(s.owner, s.orgId, reader, 45, "grant-key-0001", "monthly", 1000)
    expect(b.order.id).toBe(a.order.id)
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(45, 2)

    await expectCode(grant(s.owner, s.orgId, reader, 0), "22023")
    await expectCode(grant(s.owner, s.orgId, reader, 30, crypto.randomUUID(), "monthly", -1), "22023")
    await expectCode(grant(s.owner, s.orgId, reader, 30, "short"), "22023")
    await expectCode(grant(s.owner, s.orgId, reader, 30, crypto.randomUUID(), "weekly"), "MB002")
    await expectCode(grant(s.owner, s.orgId, await newUser(), 30), "P0002")
  })

  it("confirms pending and timed-out orders by hand, once", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const pending = await order(reader, s.orgId)
    const confirmed = await confirm(s.admin, pending.id, "HAND-" + pending.id)
    expect(confirmed.order).toMatchObject({ status: "paid", external_trade_no: "HAND-" + pending.id })
    expect((await confirm(s.admin, pending.id)).order.status).toBe("paid")
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(30, 2)

    const expired = await order(reader, s.orgId)
    await timeOut(expired.id)
    await order(reader, s.orgId, "annual") // marks the old one expired
    expect((await orderRow(expired.id)).status).toBe("expired")
    expect((await confirm(s.owner, expired.id)).order.status).toBe("paid")
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(60, 2)
    expect(await rows("select actor_user_id, metadata->>'via' as via from public.audit_events where action = 'membership.order_paid' and target_id = $1", [expired.id]))
      .toEqual([{ actor_user_id: s.owner, via: "manual_confirm" }])

    await close(s.owner, expired.id)
    await expectCode(confirm(s.owner, expired.id), "MB201")
  })

  it("closes pending orders as cancelled and paid orders as refunded", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const pending = await order(reader, s.orgId)
    expect((await close(s.admin, pending.id)).order.status).toBe("cancelled")
    await expectCode(close(s.admin, pending.id), "MB201")

    const paid = await order(reader, s.orgId)
    await pay(paid, "C-" + paid.id)
    const r = await close(s.admin, paid.id)
    expect(r.order.status).toBe("refunded")
    expect(r.membership).toMatchObject({ is_active: false, expires_at: null })
    await expectCode(close(s.admin, paid.id), "MB201")
    expect((await rows<{ action: string }>("select action from public.audit_events where organization_id = $1 and action in ('membership.order_cancelled','membership.order_refunded') order by id", [s.orgId])).map((a) => a.action))
      .toEqual(["membership.order_cancelled", "membership.order_refunded"])
  })

  it("revokes every unfinished order and reports the money to return", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const monthly = await order(reader, s.orgId)
    await pay(monthly, "V-" + monthly.id)
    await grant(s.owner, s.orgId, reader, 365, crypto.randomUUID(), "annual", 5000)

    await expectCode(revoke(s.owner, s.orgId, reader, "  "), "22023")
    const r = await revoke(s.admin, s.orgId, reader)
    expect(r).toMatchObject({ revoked_orders: 2, refund_due_cents: 2900 + 5000 })
    expect(r.membership).toMatchObject({ is_active: false, expires_at: null, plan_key: null })
    expect(await rows("select 1 from public.membership_orders where user_id = $1 and status = 'paid'", [reader])).toHaveLength(0)
    await expectCode(revoke(s.admin, s.orgId, reader), "MB201")
    await expectCode(revoke(s.admin, s.orgId, await newUser()), "P0002")
  })

})

describe("configurable plans", () => {
  const quarterly = {
    key: "quarterly", name: " 星火季度会员 ", amount: 7900, duration: 90, label: "/ 季", tagline: "按季开通", badge: "新档位",
    benefits: ["包含月度会员全部权益", "季度答疑（筹备中）"], entitlements: { ask_daily_limit: "30 次 / 天（筹备中）" }, sort: 25, highlighted: true,
  }

  it("lets the owner add a tier that can be bought and redeemed straight away, and edit it", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    const saved = await upsertPlan(s.owner, s.orgId, quarterly)
    expect(saved).toMatchObject({
      plan_key: "quarterly", name: "星火季度会员", amount_cents: 7900, duration_days: 90, billing_label: "/ 季", tagline: "按季开通", badge: "新档位",
      benefits: quarterly.benefits, entitlements: quarterly.entitlements, sort_order: 25, is_highlighted: true, is_active: true,
    })

    const o = await order(reader, s.orgId, "quarterly")
    expect(o).toMatchObject({ plan_key: "quarterly", plan_name: "星火季度会员", amount_cents: 7900, duration_days: 90 })
    await pay(o, "Q-" + o.id)
    const [code] = await createCodes(s.admin, s.orgId, { plan: "quarterly" })
    expect(code.duration_days).toBe(90)
    await redeem(reader, s.orgId, code.code)
    expect(await daysFromNow(s.orgId, reader)).toBeCloseTo(180, 2)
    expect(await ensure(reader, s.orgId)).toMatchObject({ plan_key: "quarterly", plan_name: "星火季度会员" })

    await upsertPlan(s.owner, s.orgId, { ...quarterly, amount: 6900 })
    expect((await orderRow(o.id)).amount_cents).toBe(7900)
    expect(await rows(
      `select metadata->'before'->>'amount_cents' as before, metadata->'after'->>'amount_cents' as after from public.audit_events
       where organization_id = $1 and action = 'membership.plan_saved' and target_type = 'membership_plan' and target_id = 'quarterly' order by id`, [s.orgId]))
      .toEqual([{ before: null, after: "7900" }, { before: "7900", after: "6900" }])
  })

  it("never sells the free tier or turns it into membership time without explicit days", async () => {
    const s = await setup()
    const reader = await newReader(s.orgId)
    await expectCode(order(reader, s.orgId, "free"), "MB002")
    await expectCode(createCodes(s.owner, s.orgId, { plan: "free" }), "22023")
    await expectCode(grant(s.owner, s.orgId, reader, 30, crypto.randomUUID(), "free"), "MB002")
    // A free trial with its own length is a different thing: still not for sale, but it can be handed out.
    await upsertPlan(s.owner, s.orgId, { key: "trial", name: "体验会员", amount: 0, duration: 7 })
    await expectCode(order(reader, s.orgId, "trial"), "MB002")
    expect((await createCodes(s.owner, s.orgId, { plan: "trial" }))[0].duration_days).toBe(7)
    expect((await grant(s.owner, s.orgId, reader, 7, crypto.randomUUID(), "trial")).membership.plan_key).toBe("trial")
  })

  it("lets only the owner (organization.manage) save or delete plans", async () => {
    const s = await setup()
    await expectCode(upsertPlan(s.admin, s.orgId, { amount: 100 }), "42501")
    await expectCode(upsertPlan(s.admin, s.orgId, quarterly), "42501")
    await expectCode(deletePlan(s.admin, s.orgId, "free"), "42501")
    await expectCode(db.asServiceRole((tx) => tx.query("select public.admin_delete_membership_plan($1, 'free')", [s.orgId])), "42501")
    expect(await rows("select plan_key, amount_cents from public.membership_plans where organization_id = $1 order by amount_cents", [s.orgId]))
      .toEqual([{ plan_key: "free", amount_cents: 0 }, { plan_key: "monthly", amount_cents: 2900 }, { plan_key: "annual", amount_cents: 26900 }])
  })

  it("validates every field", async () => {
    const s = await setup()
    const invalid: Partial<PlanInput>[] = [
      { key: "" }, { key: "Monthly" }, { key: "a_b" }, { key: "-a" }, { key: "a".repeat(41) },
      { name: null }, { name: "  " }, { name: "字".repeat(41) },
      { amount: null }, { amount: -1 }, { amount: 10_000_001 }, { duration: 0 }, { duration: 3661 }, { duration: null },
      { label: "字".repeat(31) }, { tagline: "字".repeat(161) }, { badge: "字".repeat(41) },
      { benefits: {} }, { benefits: null }, { benefits: [1] }, { benefits: [""] }, { benefits: ["字".repeat(161)] },
      { benefits: Array(21).fill("x") }, { benefits: Array(20).fill("字".repeat(160)) }, // within 20 items, over 8KB
      { entitlements: [] }, { entitlements: null }, { entitlements: { big: "字".repeat(1500) } },
      { sort: null }, { sort: -1 }, { sort: 10000 }, { highlighted: null }, { active: null },
    ]
    for (const input of invalid) await expectCode(upsertPlan(s.owner, s.orgId, input), "22023")
    expect((await upsertPlan(s.owner, s.orgId, { key: "a".repeat(40), amount: 0, duration: null, benefits: Array(20).fill("x") })).duration_days).toBeNull()
  })

  it("deletes only plans that no order or code refers to", async () => {
    const s = await setup()
    await upsertPlan(s.owner, s.orgId, quarterly)
    await deletePlan(s.owner, s.orgId, "quarterly")
    await expectCode(deletePlan(s.owner, s.orgId, "quarterly"), "MB002")
    expect(await rows("select metadata->'before'->>'amount_cents' as amount from public.audit_events where organization_id = $1 and action = 'membership.plan_deleted'", [s.orgId]))
      .toEqual([{ amount: "7900" }])

    await order(await newReader(s.orgId), s.orgId, "monthly")
    await createCodes(s.owner, s.orgId, { plan: "annual" })
    await expectCode(deletePlan(s.owner, s.orgId, "monthly"), "MB201")
    await expectCode(deletePlan(s.owner, s.orgId, "annual"), "MB201")
    await deletePlan(s.owner, s.orgId, "free")
    expect(await rows("select plan_key from public.membership_plans where organization_id = $1 order by plan_key", [s.orgId]))
      .toEqual([{ plan_key: "annual" }, { plan_key: "monthly" }])
  })
})

describe("upgrading an existing organization", () => {
  it("adds the reader role and three plans, and keeps existing members as they were", async () => {
    const upgrade = await createSupabaseTestDb({ upTo: "20261223101500_delete_agent_job.sql" })
    const org = await seedOrganization(upgrade, { members: [{ role: "owner" }] })
    await upgrade.db.exec(readFileSync(path.join(MIGRATIONS_DIR, "20261224100000_reader_membership.sql"), "utf8"))
    const q = (sql: string) => upgrade.asPostgres(async (tx) => (await tx.query(sql, [org.organizationId])).rows)

    expect(await q(
      `select plan_key, amount_cents, duration_days, billing_label, sort_order, is_highlighted, is_active, jsonb_array_length(benefits) as benefits,
         entitlements->>'ask_daily_limit' as ask from public.membership_plans where organization_id = $1 order by sort_order`)).toEqual([
      { plan_key: "free", amount_cents: 0, duration_days: null, billing_label: "/ 永久", sort_order: 10, is_highlighted: false, is_active: true, benefits: 4, ask: "3 次 / 天（筹备中）" },
      { plan_key: "monthly", amount_cents: 2900, duration_days: 30, billing_label: "/ 月", sort_order: 20, is_highlighted: false, is_active: true, benefits: 5, ask: "30 次 / 天（筹备中）" },
      { plan_key: "annual", amount_cents: 26900, duration_days: 365, billing_label: "/ 年", sort_order: 30, is_highlighted: true, is_active: true, benefits: 6, ask: "30 次 / 天（筹备中）" },
    ])
    expect(await q("select permissions, is_system, is_assignable, sort_order from public.organization_roles where organization_id = $1 and role_key = 'reader'"))
      .toEqual([{ permissions: ["site.read"], is_system: true, is_assignable: false, sort_order: 50 }])
    expect(await q("select role, membership_expires_at, last_seen_at from public.organization_members where organization_id = $1"))
      .toEqual([{ role: "owner", membership_expires_at: null, last_seen_at: null }])
    await upgrade.close()
  })
})

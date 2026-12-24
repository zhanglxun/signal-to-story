import { createClient } from "@supabase/supabase-js"
import { beforeEach, expect, it, vi } from "vitest"
import {
  codeStatus,
  formatCode,
  isAdminRole,
  isGrantablePlan,
  maskCode,
  membershipError,
  money,
  orderLabel,
  toCents,
  type MembershipOrder,
  type RedemptionCode,
} from "../contracts"
import * as service from "../service"

const fetchMock = vi.fn<typeof fetch>()
const client = createClient("https://console.example.test", "test", {
  global: { fetch: fetchMock },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
})
vi.mock("@/lib/supabase", () => ({ getSupabaseClient: () => client }))

beforeEach(() => {
  fetchMock.mockReset()
})
function respond(rows: unknown[], count = rows.length) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(rows), {
      headers: { "Content-Range": "0-19/" + count, "Content-Type": "application/json" },
    })
  )
}
function request(index: number) {
  const [input, init] = fetchMock.mock.calls[index]
  const url = new URL(String(input))
  return {
    path: url.pathname,
    params: url.searchParams,
    headers: new Headers(init?.headers),
    method: init?.method,
    body: init?.body && JSON.parse(String(init.body)),
  }
}

it("按组织、精确总数读取统一账号、订单、激活码与套餐表", async () => {
  for (let i = 0; i < 4; i++) respond([], 45)
  const filters = { organizationId: "org", page: 2 }
  expect(
    (
      await service.listOrganizationAccounts({
        ...filters,
        accountGroup: "admin",
        status: "expiring",
        search: "a,b@example.org",
      })
    ).totalCount
  ).toBe(45)
  await service.listMembershipOrders({
    ...filters,
    status: "expired",
    channel: "alipay",
    userId: "u",
    search: "S01",
  })
  await service.listRedemptionCodes({ ...filters, status: "unused", batchId: "b", search: "ABCD-1234" })
  await service.listMembershipPlans("org")
  for (const [i, name] of [
    "organization_members",
    "membership_orders",
    "membership_redemption_codes",
    "membership_plans",
  ].entries()) {
    const r = request(i)
    expect(r.path).toBe("/rest/v1/" + name)
    expect(r.headers.get("Prefer")).toContain("count=exact")
    expect(r.params.get("organization_id")).toBe("eq.org")
    expect(r.params.get("limit")).toBe(i === 3 ? "100" : "20")
    expect(r.params.get("offset")).toBe(i === 3 ? "0" : "20")
  }
  const accounts = request(0).params
  expect(accounts.get("select")).toContain("profiles!inner(email,display_name,status)")
  expect(accounts.get("role")).toBe("in.(owner,admin)")
  expect(accounts.getAll("membership_expires_at")).toEqual([
    expect.stringMatching(/^gt\./),
    expect.stringMatching(/^lte\./),
  ])
  expect(accounts.get("current_orders.status")).toBe("eq.paid")
  expect(accounts.get("current_orders.period_starts_at")).toMatch(/^lte\./)
  expect(accounts.get("current_orders.period_ends_at")).toMatch(/^gt\./)
  expect(accounts.get("profiles.or")).toContain('email.ilike."%a,b@example.org%"')

  const orders = request(1).params
  expect(orders.get("select")).toContain("reader:profiles(display_name,email)")
  expect(orders.get("user_id")).toBe("eq.u")
  expect(orders.get("channel")).toBe("eq.alipay")
  expect(orders.getAll("or")).toEqual([
    expect.stringContaining("status.eq.expired,and(status.eq.pending,expires_at.lte."),
    expect.stringContaining("external_trade_no.ilike."),
  ])
  const codes = request(2).params
  expect(codes.get("batch_id")).toBe("eq.b")
  expect(codes.get("redeemed_count")).toBe("eq.0")
  expect(codes.get("disabled_at")).toBe("is.null")
  expect(codes.getAll("or")).toContainEqual(expect.stringContaining('code.ilike."%ABCD1234%"'))

  const plans = request(3).params
  expect(plans.get("order")).toBe("sort_order.asc,plan_key.asc")
})

it("账号分组筛选支持后台成员与读者账号，并可在只读模式跳过订单连表", async () => {
  respond([])
  respond([])
  await service.listOrganizationAccounts({
    organizationId: "org",
    page: 1,
    accountGroup: "staff",
    includeOrders: false,
  })
  await service.listOrganizationAccounts({
    organizationId: "org",
    page: 1,
    accountGroup: "reader",
  })
  expect(request(0).params.get("role")).toBe("neq.reader")
  expect(request(0).params.get("select")).not.toContain("membership_orders")
  expect(request(0).params.get("current_orders.status")).toBeNull()
  expect(request(1).params.get("role")).toBe("eq.reader")
})

it("撤销预览包含全部未到期已支付订单，跨页沿用同一个截止时间", async () => {
  respond(Array(20).fill({ id: "o" }), 21)
  respond([{ id: "last" }], 21)
  const rows = await service.listRevocableOrders("org", "u")
  expect(rows).toHaveLength(21)
  expect(rows.at(-1)?.id).toBe("last")
  const first = request(0).params
  expect(first.get("period_ends_at")).toMatch(/^gt\./)
  expect(first.get("status")).toBe("eq.paid")
  expect(first.get("user_id")).toBe("eq.u")
  expect(request(1).params.get("period_ends_at")).toBe(first.get("period_ends_at"))
})

it("跨页复制同批次部分使用或未用的码，排除已用完及停用的码", async () => {
  const unused = { id: "a", max_redemptions: 2, redeemed_count: 0 }
  const partial = { ...unused, id: "b", redeemed_count: 1 }
  respond([unused, ...Array(19).fill({ ...unused, redeemed_count: 2 })], 22)
  respond([partial, { ...unused, disabled_at: "today" }], 22)
  expect(await service.listUnusedBatchCodes("org", "b")).toEqual([unused, partial])
  expect(request(1).params.get("batch_id")).toBe("eq.b")
  expect(request(1).params.get("offset")).toBe("20")
})

it("批次下拉跳过已收集的同批重复行，不下载明文", async () => {
  const a = { batch_id: "a", created_at: "2026-01-01" }
  const b = { batch_id: "b", created_at: "2026-01-02" }
  respond(Array(20).fill(a), 501)
  respond([b])
  expect(await service.listCodeBatches("org")).toEqual([b, a])
  expect(request(0).params.get("select")).not.toContain("code")
  expect(request(1).params.get("batch_id")).toBe("gt.a")
})

it.each([
  ["partial", "lt"],
  ["exhausted", "eq"],
] as const)("状态 %s 按每码上限服务端筛选并正确跨组翻页", async (status, operator) => {
  respond(Array(20).fill({ max_redemptions: 2 }), 60)
  respond([], 7)
  respond([{ max_redemptions: 5 }])
  respond([], 15)
  respond([{ id: "x" }, { id: "y" }], 15)
  const page = await service.listRedemptionCodes({ organizationId: "org", page: 2, status })
  expect(page).toEqual({ totalCount: 22, rows: [{ id: "x" }, { id: "y" }] })
  expect(request(1).method).toBe("HEAD")
  expect(request(2).params.get("max_redemptions")).toBe("gt.2")
  const query = request(4).params
  expect(query.get("offset")).toBe("13")
  expect(query.get("redeemed_count")).toBe("gt.0")
  expect(query.getAll("or")).toContainEqual(
    expect.stringContaining("and(max_redemptions.eq.5,redeemed_count." + operator + ".5)")
  )
})

it("八个管理 RPC 使用冻结参数与返回类型", async () => {
  for (const data of [
    { order: {} },
    { order: {} },
    { order: {} },
    { revoked_orders: 1, refund_due_cents: 100 },
    [{ code: "abc" }],
    1,
    { plan_key: "quarterly" },
    null,
  ])
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data)))
  await service.adminGrantMembership({
    organizationId: "org",
    userId: "u",
    planKey: "monthly",
    idempotencyKey: "unique-key",
    days: 30,
    amountCents: 1099,
    note: " test ",
  })
  await service.adminConfirmMembershipOrder("o", " ", "ok")
  await service.adminCloseMembershipOrder("o")
  expect((await service.adminRevokeMembership("org", "u", " refund ")).refund_due_cents).toBe(100)
  expect(
    await service.adminCreateRedemptionCodes({
      organizationId: "org",
      batchName: "batch",
      planKey: "quarterly",
      quantity: 1,
      maxRedemptions: 2,
      startsAt: null,
      expiresAt: null,
      durationDays: null,
    })
  ).toEqual([{ code: "abc" }])
  expect(await service.adminDisableRedemptionCodes("org", ["c"])).toBe(1)
  await service.adminUpsertMembershipPlan({
    organization_id: "org",
    plan_key: " quarterly ",
    name: " 季度会员 ",
    tagline: " 按季开通 ",
    badge: " 新档位 ",
    amount_cents: 7900,
    duration_days: 90,
    billing_label: " / 季 ",
    benefits: ["包含月度全部权益"],
    entitlements: { ask_daily_limit: "30 次 / 天" },
    sort_order: 25,
    is_highlighted: true,
    is_active: true,
  })
  await service.adminDeleteMembershipPlan("org", "quarterly")

  expect(fetchMock.mock.calls.map((_, i) => [request(i).path, request(i).body])).toEqual([
    [
      "/rest/v1/rpc/admin_grant_membership",
      {
        p_organization_id: "org",
        p_user_id: "u",
        p_plan_key: "monthly",
        p_idempotency_key: "unique-key",
        p_days: 30,
        p_amount_cents: 1099,
        p_note: "test",
      },
    ],
    [
      "/rest/v1/rpc/admin_confirm_membership_order",
      { p_order_id: "o", p_external_trade_no: null, p_note: "ok" },
    ],
    ["/rest/v1/rpc/admin_close_membership_order", { p_order_id: "o", p_note: "" }],
    ["/rest/v1/rpc/admin_revoke_membership", { p_organization_id: "org", p_user_id: "u", p_note: "refund" }],
    [
      "/rest/v1/rpc/admin_create_redemption_codes",
      {
        p_organization_id: "org",
        p_batch_name: "batch",
        p_plan_key: "quarterly",
        p_quantity: 1,
        p_max_redemptions: 2,
        p_starts_at: null,
        p_expires_at: null,
        p_duration_days: null,
      },
    ],
    ["/rest/v1/rpc/admin_disable_redemption_codes", { p_organization_id: "org", p_code_ids: ["c"] }],
    [
      "/rest/v1/rpc/admin_upsert_membership_plan",
      {
        p_organization_id: "org",
        p_plan_key: "quarterly",
        p_name: "季度会员",
        p_amount_cents: 7900,
        p_duration_days: 90,
        p_billing_label: "/ 季",
        p_tagline: "按季开通",
        p_badge: "新档位",
        p_benefits: ["包含月度全部权益"],
        p_entitlements: { ask_daily_limit: "30 次 / 天" },
        p_sort_order: 25,
        p_is_highlighted: true,
        p_is_active: true,
      },
    ],
    [
      "/rest/v1/rpc/admin_delete_membership_plan",
      { p_organization_id: "org", p_plan_key: "quarterly" },
    ],
  ])
})

it("已知错误优先透出数据库中文消息，隐藏英文底层错误", async () => {
  for (const code of [
    "42501",
    "22023",
    "P0002",
    "MB002",
    "MB101",
    "MB102",
    "MB103",
    "MB104",
    "MB105",
    "MB201",
    "MB202",
    "MB203",
    "MB204",
  ]) {
    expect(membershipError({ code })).toMatch(/[\u4e00-\u9fff]/)
    expect(membershipError({ code })).not.toBe(membershipError({ code: "other" }))
  }
  expect(membershipError({ code: "MB201", message: "该套餐已有订单或激活码记录，无法删除，请改为停用" })).toBe(
    "该套餐已有订单或激活码记录，无法删除，请改为停用"
  )
  expect(membershipError({ code: "MB203", message: "internal duplicate key" })).toBe(
    "该交易单号已用于其他订单。"
  )
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ code: "MB203", message: "internal" }), { status: 400 })
  )
  await expect(service.adminConfirmMembershipOrder("o", "t", "")).rejects.toThrow(/交易单号已用于其他订单/)
})

it("金额、退款、到期边界、身份与可开通套餐判定一致", () => {
  const now = Date.parse("2026-01-01")
  expect(money(toCents("19.99"))).toBe("¥19.99")
  expect(() => toCents("1.001")).toThrow()
  expect(isAdminRole("owner")).toBe(true)
  expect(isAdminRole("admin")).toBe(true)
  expect(isAdminRole("member")).toBe(false)
  expect(isAdminRole("reader")).toBe(false)
  expect(isGrantablePlan({ amount_cents: 0, duration_days: null })).toBe(false)
  expect(isGrantablePlan({ amount_cents: 0, duration_days: 7 })).toBe(true)
  expect(isGrantablePlan({ amount_cents: 2900, duration_days: 30 })).toBe(true)
  const order = { status: "pending", expires_at: "2026-01-01" } as MembershipOrder
  expect(orderLabel(order, now)).toBe("已过期")
  expect(orderLabel({ ...order, status: "refunded", amount_cents: 0 }, now)).toBe("已撤销")
  expect(orderLabel({ ...order, status: "refunded", amount_cents: 1 }, now)).toBe("已退款")
  const row = { starts_at: "2026-01-01", max_redemptions: 2, redeemed_count: 0 } as RedemptionCode
  expect(codeStatus(row, now)).toBe("unused")
  expect(codeStatus({ ...row, redeemed_count: 1 }, now)).toBe("partial")
  expect(codeStatus({ ...row, redeemed_count: 2 }, now)).toBe("exhausted")
  expect(codeStatus(row, now - 1)).toBe("scheduled")
  expect(codeStatus({ ...row, expires_at: row.starts_at }, now)).toBe("expired")
  expect(codeStatus({ ...row, disabled_at: row.starts_at }, now)).toBe("disabled")
  expect(formatCode("123456789ABCDEFG")).toBe("1234-5678-9ABC-DEFG")
  expect(maskCode("123456789ABCDEFG")).toBe("1234-****-****-DEFG")
})

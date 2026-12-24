import { afterEach, describe, expect, it, vi } from "vitest"

import { DEFAULT_MEMBERSHIP_PLANS } from "@/config/membership"
import {
  isPurchasablePlan,
  toMembershipError,
} from "@/features/membership/contracts"
import { billingLabel } from "@/features/membership/format"
import { supabaseMembershipService as service } from "@/features/membership/service"

const clients = vi.hoisted(() => ({
  reader: null as unknown,
  site: null as unknown,
}))
vi.mock("@/lib/supabase", () => ({
  getReaderAuthSupabase: () => clients.reader,
  getSiteSupabase: () => clients.site,
}))

afterEach(() => {
  clients.reader = null
  clients.site = null
})

/** A thenable query builder that records every filter. */
function recorder(data: unknown) {
  const calls: unknown[][] = []
  const builder: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) =>
      resolve({ data, error: null }),
  }
  for (const name of ["from", "select", "eq", "order", "limit", "maybeSingle"])
    builder[name] = (...args: unknown[]) => {
      calls.push([name, ...args])
      return builder
    }
  return { builder, calls }
}

describe("supabase membership service", () => {
  it("always filters reader rows by user_id on the signed-in client", async () => {
    const db = recorder([])
    clients.reader = db.builder
    await service.listOwnOrders("u-1")
    await service.fetchOwnOrder("u-1", "o-1")

    expect(db.calls.filter((c) => c[1] === "user_id")).toEqual([
      ["eq", "user_id", "u-1"],
      ["eq", "user_id", "u-1"],
    ])
    expect(db.calls).toContainEqual(["limit", 10])
  })

  it("reads public plans with the anonymous client", async () => {
    const db = recorder([])
    clients.site = db.builder
    await service.fetchPublicMembershipPlans()

    expect(db.calls[0]).toEqual(["from", "membership_plans"])
    expect(db.calls).toContainEqual(["eq", "is_active", true])
    const [, columns] = db.calls.find((c) => c[0] === "select")!
    expect((columns as string).split(",")).toEqual(
      Object.keys(DEFAULT_MEMBERSHIP_PLANS[0]),
    )
    expect(db.calls.filter((c) => c[0] === "order")).toEqual(
      ["sort_order", "amount_cents", "plan_key"].map((column) => [
        "order",
        column,
        { ascending: true },
      ]),
    )
  })

  const failure = (status: number, body: unknown) => ({
    functions: {
      invoke: vi.fn(async () => ({
        data: null,
        error: {
          context: new Response(JSON.stringify(body), { status }),
        },
      })),
    },
  })

  it("treats only 503 PAYMENT_NOT_CONFIGURED as not configured", async () => {
    clients.reader = failure(503, { code: "PAYMENT_NOT_CONFIGURED" })
    await expect(
      service.initiateMembershipPayment("o-1", "create"),
    ).resolves.toEqual({ configured: false })

    for (const client of [
      failure(503, { code: "OTHER" }),
      failure(500, { code: "PAYMENT_NOT_CONFIGURED" }),
      failure(404, {}),
      { functions: { invoke: async () => ({ data: null, error: {} }) } },
    ]) {
      clients.reader = client
      await expect(
        service.initiateMembershipPayment("o-1", "create"),
      ).rejects.toThrow("支付服务暂时不可用")
    }
  })

  it("posts the order id and action and returns qr_content", async () => {
    const invoke = vi.fn(async () => ({
      data: { qr_content: "pay://x" },
      error: null,
    }))
    clients.reader = { functions: { invoke } }

    await expect(
      service.initiateMembershipPayment("o-1", "sync"),
    ).resolves.toEqual({ configured: true, qrContent: "pay://x", paid: false })
    expect(invoke).toHaveBeenCalledWith("membership-pay", {
      body: { order_id: "o-1", action: "sync" },
    })
  })

  it("passes on the function's Chinese message and the paid answer", async () => {
    clients.reader = failure(409, {
      code: "ORDER_NOT_PAYABLE",
      message: "订单已过期或不可支付",
    })
    await expect(
      service.initiateMembershipPayment("o-1", "create"),
    ).rejects.toThrow("订单已过期或不可支付")

    clients.reader = {
      functions: {
        invoke: async () => ({ data: { mode: "paid" }, error: null }),
      },
    }
    await expect(
      service.initiateMembershipPayment("o-1", "create"),
    ).resolves.toEqual({ configured: true, qrContent: null, paid: true })
  })

  it("sells only active, priced plans with a duration", () => {
    const paid = DEFAULT_MEMBERSHIP_PLANS[1]
    expect(isPurchasablePlan(paid)).toBe(true)
    for (const change of [
      { amount_cents: 0 },
      { duration_days: null },
      { is_active: false },
    ])
      expect(isPurchasablePlan({ ...paid, ...change })).toBe(false)
  })

  it("derives a billing label only when none is configured", () => {
    const label = (duration_days: number | null, billing_label = "") =>
      billingLabel({
        ...DEFAULT_MEMBERSHIP_PLANS[1],
        duration_days,
        billing_label,
      })
    expect([null, 30, 90, 365, 7].map((days) => label(days))).toEqual([
      "/ 永久",
      "/ 月",
      "/ 季",
      "/ 年",
      "/ 7 天",
    ])
    expect(label(90, "/ 三个月")).toBe("/ 三个月")
  })

  it("never shows raw database errors", () => {
    expect(
      toMembershipError({ code: "42501", message: "permission denied" })
        .message,
    ).toContain("请重新登录")
    for (const code of [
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
      "22023",
      "P0002",
    ])
      expect(toMembershipError({ code }).message).toMatch(/[\u4e00-\u9fff]/)
    expect(
      toMembershipError({ code: "XX000", message: "relation secret" }).message,
    ).toBe("请求失败，请稍后重试。")
  })
})

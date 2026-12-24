import { QueryClient } from "@tanstack/react-query"
import { vi } from "vitest"

import { DEFAULT_MEMBERSHIP_PLANS } from "@/config/membership"
import type {
  ReaderAuthContextValue,
  ReaderUser,
} from "@/features/auth/reader-auth-context"
import type {
  MembershipOrderRow,
  MembershipPlanRow,
  ReaderMembershipSnapshot,
} from "@/features/membership/contracts"
import type { MembershipService } from "@/features/membership/service"

export const reader: ReaderUser = {
  id: "u-1",
  email: "reader@example.com",
  displayName: "reader",
  createdAt: "2026-12-24T00:00:00Z",
}

export const makeAuth = (
  overrides: Partial<ReaderAuthContextValue> = {},
): ReaderAuthContextValue => ({
  user: null,
  isLoading: false,
  isConfigured: true,
  sendEmailOtp: vi.fn().mockResolvedValue(undefined),
  verifyEmailOtp: vi.fn().mockResolvedValue(undefined),
  signOut: vi.fn().mockResolvedValue(undefined),
  ...overrides,
})

export const testQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

const DAY = 86_400_000
export const at = (offsetMs: number) =>
  new Date(Date.now() + offsetMs).toISOString()
export const inDays = (days: number) => at(days * DAY)

export const snapshot = (
  overrides: Partial<ReaderMembershipSnapshot> = {},
): ReaderMembershipSnapshot => ({
  user_id: reader.id,
  email: reader.email,
  display_name: "星火读者",
  role: "reader",
  created_at: "2026-12-24T00:00:00Z",
  is_active: false,
  plan_key: null,
  plan_name: null,
  expires_at: null,
  server_now: at(0),
  ...overrides,
})

/** A default plan by key, with whatever the back office changed. */
export const planRow = (
  key: "free" | "monthly" | "annual",
  overrides: Partial<MembershipPlanRow> = {},
): MembershipPlanRow => ({
  ...DEFAULT_MEMBERSHIP_PLANS.find((plan) => plan.plan_key === key)!,
  ...overrides,
})

export const order = (
  overrides: Partial<MembershipOrderRow> = {},
): MembershipOrderRow => ({
  id: "o-1",
  organization_id: "org",
  user_id: reader.id,
  order_no: "S20261224120000ABCDEF12",
  plan_key: "annual",
  plan_name: "星火年度会员",
  amount_cents: 26900,
  duration_days: 365,
  channel: "wechat_pay",
  status: "pending",
  expires_at: at(15 * 60_000),
  paid_at: null,
  period_starts_at: null,
  period_ends_at: null,
  closed_at: null,
  created_at: at(0),
  ...overrides,
})

/** Every method is a spy with a harmless default; tests override what they assert on. */
export function fakeMembership(overrides: Partial<MembershipService> = {}) {
  const defaults = {
    fetchPublicMembershipPlans: vi.fn(async () => [
      planRow("free"),
      planRow("monthly"),
      planRow("annual"),
    ]),
    ensureReaderAccount: vi.fn(async (name?: string) =>
      snapshot(name ? { display_name: name } : {}),
    ),
    listOwnOrders: vi.fn(async () => [] as MembershipOrderRow[]),
    fetchOwnOrder: vi.fn(async () => order() as MembershipOrderRow | null),
    createMembershipOrder: vi.fn(async () => ({
      order: order(),
      server_now: at(0),
    })),
    cancelMembershipOrder: vi.fn(async () => ({
      order: order({ status: "expired" }),
      server_now: at(0),
    })),
    redeemMembershipCode: vi.fn(async () => ({
      order: order({ status: "paid", channel: "redemption_code" }),
      membership: snapshot({
        is_active: true,
        plan_key: "annual",
        plan_name: "星火年度会员",
        expires_at: inDays(365),
      }),
    })),
    initiateMembershipPayment: vi.fn(
      async () =>
        ({ configured: false }) as Awaited<
          ReturnType<MembershipService["initiateMembershipPayment"]>
        >,
    ),
  } satisfies MembershipService
  // Overrides are spies too, so the result keeps the spy types.
  return { ...defaults, ...overrides } as typeof defaults
}

import { siteEnv } from "@/lib/env"
import { getReaderAuthSupabase, getSiteSupabase } from "@/lib/supabase"

import {
  MembershipError,
  toMembershipError,
  type MembershipOrderResult,
  type MembershipOrderRow,
  type MembershipPlanRow,
  type PaidPlanKey,
  type PaymentAction,
  type PaymentChannel,
  type PaymentInitiateResult,
  type ReaderMembershipSnapshot,
  type RedeemResult,
} from "./contracts"

export interface MembershipService {
  fetchPublicMembershipPlans(): Promise<MembershipPlanRow[]>
  ensureReaderAccount(displayName?: string): Promise<ReaderMembershipSnapshot>
  listOwnOrders(userId: string, limit?: number): Promise<MembershipOrderRow[]>
  fetchOwnOrder(
    userId: string,
    orderId: string,
  ): Promise<MembershipOrderRow | null>
  createMembershipOrder(
    planKey: PaidPlanKey,
    channel: PaymentChannel,
    idempotencyKey: string,
  ): Promise<MembershipOrderResult>
  cancelMembershipOrder(orderId: string): Promise<MembershipOrderResult>
  redeemMembershipCode(code: string): Promise<RedeemResult>
  initiateMembershipPayment(
    orderId: string,
    action: PaymentAction,
  ): Promise<PaymentInitiateResult>
}

function readerClient() {
  const client = getReaderAuthSupabase()
  if (!client)
    throw new MembershipError("UNCONFIGURED", "当前模式未启用会员服务。")
  return client
}

type RpcError = { code?: string; message?: string } | null

function unwrap<T>({ data, error }: { data: unknown; error: RpcError }) {
  if (error) throw toMembershipError(error)
  return data as T
}

const PLAN_COLUMNS =
  "plan_key,name,tagline,badge,amount_cents,duration_days,billing_label,benefits,entitlements,sort_order,is_highlighted,is_active"

const PAYMENT_UNAVAILABLE = "支付服务暂时不可用，请稍后重试。"

async function errorBody(error: unknown) {
  const response = (error as { context?: Partial<Response> }).context
  const body: unknown =
    typeof response?.json === "function"
      ? await response.json().catch(() => null)
      : null
  return {
    status: response?.status,
    ...(body as { code?: string; message?: string } | null),
  }
}

/**
 * Plans are public and read anonymously. Everything about a reader goes through the signed-in client,
 * and table reads always filter by user_id: a back-office account could otherwise see other readers' rows.
 */
export const supabaseMembershipService: MembershipService = {
  async fetchPublicMembershipPlans() {
    const client = getSiteSupabase()
    if (!client)
      throw new MembershipError("UNCONFIGURED", "当前模式未启用会员服务。")
    return unwrap<MembershipPlanRow[]>(
      await client
        .from("membership_plans")
        .select(PLAN_COLUMNS)
        .eq("organization_id", siteEnv.organizationId)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("amount_cents", { ascending: true })
        .order("plan_key", { ascending: true }),
    )
  },

  async ensureReaderAccount(displayName) {
    return unwrap<ReaderMembershipSnapshot>(
      await readerClient().rpc("ensure_reader_account", {
        p_organization_id: siteEnv.organizationId,
        p_display_name: displayName ?? null,
      }),
    )
  },

  async listOwnOrders(userId, limit = 10) {
    return unwrap<MembershipOrderRow[]>(
      await readerClient()
        .from("membership_orders")
        .select("*")
        .eq("organization_id", siteEnv.organizationId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit),
    )
  },

  async fetchOwnOrder(userId, orderId) {
    return unwrap<MembershipOrderRow | null>(
      await readerClient()
        .from("membership_orders")
        .select("*")
        .eq("organization_id", siteEnv.organizationId)
        .eq("user_id", userId)
        .eq("id", orderId)
        .maybeSingle(),
    )
  },

  async createMembershipOrder(planKey, channel, idempotencyKey) {
    return unwrap<MembershipOrderResult>(
      await readerClient().rpc("create_membership_order", {
        p_organization_id: siteEnv.organizationId,
        p_plan_key: planKey,
        p_channel: channel,
        p_idempotency_key: idempotencyKey,
      }),
    )
  },

  async cancelMembershipOrder(orderId) {
    return unwrap<MembershipOrderResult>(
      await readerClient().rpc("cancel_membership_order", {
        p_order_id: orderId,
      }),
    )
  },

  async redeemMembershipCode(code) {
    return unwrap<RedeemResult>(
      await readerClient().rpc("redeem_membership_code", {
        p_organization_id: siteEnv.organizationId,
        p_code: code,
      }),
    )
  },

  async initiateMembershipPayment(orderId, action) {
    // functions.invoke sends the current session's JWT.
    const { data, error } = await readerClient().functions.invoke(
      "membership-pay",
      { body: { order_id: orderId, action } },
    )
    if (error) {
      const { status, code, message } = await errorBody(error)
      if (status === 503 && code === "PAYMENT_NOT_CONFIGURED")
        return { configured: false }
      // membership-pay answers in Chinese; anything else is replaced.
      throw new MembershipError(
        "PAYMENT",
        message && /[\u4e00-\u9fff]/.test(message)
          ? message
          : PAYMENT_UNAVAILABLE,
      )
    }
    const result = data as { mode?: string; qr_content?: unknown } | null
    const qr = result?.qr_content
    return {
      configured: true,
      qrContent: typeof qr === "string" && qr ? qr : null,
      paid: result?.mode === "paid",
    }
  },
}

let override: MembershipService | null = null

export const getMembershipService = () => override ?? supabaseMembershipService

/** Test hook: replace the active implementation. */
export function setMembershipServiceForTests(
  service: MembershipService | null,
) {
  override = service
}

/** 8-100 characters; one per deliberate attempt, so retries of that attempt reuse the order. */
export function newIdempotencyKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

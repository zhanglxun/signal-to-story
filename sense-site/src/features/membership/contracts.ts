/** Reader-side shapes of supabase/migrations/20261224100000_reader_membership.sql. */

/** Plans are data: the owner configures any number of them, so a key is any string. */
export type PaidPlanKey = string
export type PaymentChannel = "alipay" | "wechat_pay"
export type OrderChannel = PaymentChannel | "redemption_code" | "manual"
export type OrderStatus =
  "pending" | "paid" | "expired" | "cancelled" | "refunded"
export type PaymentAction = "create" | "sync"

/** Returned by ensure_reader_account (and inside redeem_membership_code). */
export type ReaderMembershipSnapshot = {
  user_id: string
  email: string
  display_name: string
  /** Organization role: "reader", or the existing back-office role of this account. */
  role?: string
  created_at: string
  is_active: boolean
  plan_key: PaidPlanKey | null
  plan_name: string | null
  expires_at: string | null
  server_now: string
}

/** Every public column of membership_plans. */
export type MembershipPlanRow = {
  plan_key: string
  name: string
  tagline: string
  badge: string
  amount_cents: number
  duration_days: number | null
  billing_label: string
  benefits: string[]
  entitlements: Record<string, unknown>
  sort_order: number
  is_highlighted: boolean
  is_active: boolean
}

/** Same condition as create_membership_order; every other plan is a free tier. */
export const isPurchasablePlan = (plan: MembershipPlanRow) =>
  plan.is_active && plan.amount_cents > 0 && plan.duration_days != null

export type MembershipOrderRow = {
  id: string
  organization_id: string
  user_id: string
  order_no: string
  plan_key: PaidPlanKey
  plan_name: string
  amount_cents: number
  duration_days: number
  channel: OrderChannel
  status: OrderStatus
  expires_at: string | null
  paid_at: string | null
  period_starts_at: string | null
  period_ends_at: string | null
  closed_at: string | null
  created_at: string
}

export type MembershipOrderResult = {
  order: MembershipOrderRow
  server_now: string
}

export type RedeemResult = {
  order: MembershipOrderRow
  membership: ReaderMembershipSnapshot
}

export type PaymentInitiateResult =
  | { configured: false }
  /** `paid`: the server already counts the order as paid, so there is no code to show. */
  | { configured: true; qrContent: string | null; paid: boolean }

const ERROR_MESSAGES: Record<string, string> = {
  MB002: "该套餐暂不可购买，请刷新页面后重试。",
  MB101: "激活码无效，请核对后重试。",
  MB102: "该激活码已停用。",
  MB103: "该激活码不在有效期内。",
  MB104: "该激活码已被使用。",
  MB105: "你已使用过这个激活码。",
  MB201: "订单当前状态不能执行该操作，请刷新后查看。",
  MB202: "实付金额与订单不一致，请联系主理人核对。",
  MB203: "该交易单号已用于其他订单，请联系主理人核对。",
  MB204: "今天创建的订单过多，请明天再试或联系主理人。",
  "42501": "登录状态无效或邮箱未验证，请重新登录后再试。",
  "22023": "提交的内容格式不正确，请检查后重试。",
  P0002: "记录不存在或站点配置有误，请刷新后重试。",
}

export class MembershipError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = "MembershipError"
    this.code = code
  }
}

/** The RPCs raise Chinese messages; anything else (PostgREST, network) is replaced. */
export function toMembershipError(
  error: { code?: string; message?: string } | null | undefined,
  fallback = "请求失败，请稍后重试。",
) {
  const code = error?.code ?? ""
  const mapped = ERROR_MESSAGES[code]
  const message = error?.message ?? ""
  return new MembershipError(
    code,
    mapped ? (/[\u4e00-\u9fff]/.test(message) ? message : mapped) : fallback,
  )
}

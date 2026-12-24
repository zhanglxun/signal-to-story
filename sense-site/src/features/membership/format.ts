import type {
  MembershipOrderRow,
  MembershipPlanRow,
  OrderChannel,
  ReaderMembershipSnapshot,
} from "./contracts"

const DAY_MS = 86_400_000
/** Show the renewal reminder when this many days or fewer remain. */
export const RENEWAL_REMINDER_DAYS = 7

export const CHANNEL_LABELS: Record<OrderChannel, string> = {
  alipay: "支付宝",
  wechat_pay: "微信支付",
  redemption_code: "激活码兑换",
  manual: "人工开通",
}

export function tierLabel(membership: ReaderMembershipSnapshot) {
  if (!membership.is_active) return "免费读者"
  return membership.plan_name || "星火会员"
}

/** The configured label, or one derived from the duration. */
export function billingLabel({
  billing_label,
  duration_days: days,
}: MembershipPlanRow) {
  if (billing_label) return billing_label
  if (days == null) return "/ 永久"
  if (days === 30 || days === 31) return "/ 月"
  if (days >= 90 && days <= 92) return "/ 季"
  if (days === 365 || days === 366) return "/ 年"
  return `/ ${days} 天`
}

/** A display value from `entitlements`; anything not configured as text or a number is absent. */
export function entitlementText(plan: MembershipPlanRow, key: string) {
  const value = plan.entitlements[key]
  if (typeof value === "number") return String(value)
  return typeof value === "string" && value.trim() ? value : undefined
}

export const formatYuan = (cents: number) =>
  `¥${Number((cents / 100).toFixed(2))}`

export const formatDay = (value: string) =>
  new Date(value).toLocaleDateString("zh-CN")

export const formatTime = (value: string) =>
  new Date(value).toLocaleString("zh-CN", { hour12: false })

/** `serverNowMs` is the local clock corrected by the offset to the database clock. */
export function remainingDays(expiresAt: string, serverNowMs: number) {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - serverNowMs) / DAY_MS))
}

export function isPayable(order: MembershipOrderRow, serverNowMs: number) {
  return (
    order.status === "pending" &&
    order.expires_at !== null &&
    Date.parse(order.expires_at) > serverNowMs
  )
}

export function orderStatusLabel(
  order: MembershipOrderRow,
  serverNowMs: number,
) {
  switch (order.status) {
    case "pending":
      return isPayable(order, serverNowMs) ? "待支付" : "已过期"
    case "paid":
      return "已生效"
    case "expired":
      return "已过期"
    case "cancelled":
      return "已取消"
    case "refunded":
      return order.amount_cents > 0 ? "已退款" : "已撤销"
  }
}

export function formatCountdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`
}

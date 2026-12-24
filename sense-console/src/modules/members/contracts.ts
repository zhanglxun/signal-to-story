export const PAGE_SIZE = 20
export const DAY = 86_400_000
export type PlanKey = string
export const accountGroups = {
  admin: "管理员",
  staff: "后台成员",
  reader: "读者账号",
} as const
export type AccountGroup = keyof typeof accountGroups

export const STANDARD_ENTITLEMENT_FIELDS = [
  { key: "renewal_note", label: "续费说明", placeholder: "例如：手动续费，不自动扣款" },
  { key: "equivalent_monthly", label: "折合月价提示", placeholder: "选填，例如：折合 ¥22.4 / 月" },
  { key: "member_articles", label: "会员深度解读与复盘", placeholder: "例如：全文阅读（筹备中）" },
  { key: "deep_practice", label: "编程 / 开源 / 工具实测", placeholder: "例如：含实测与踩坑（筹备中）" },
  { key: "skills_templates", label: "Skills 与进阶提示词", placeholder: "例如：含进阶模板（筹备中）" },
  { key: "course_access", label: "教程课程权益", placeholder: "例如：精选入门课 + 折扣（规划）" },
  { key: "ask_daily_limit", label: "问星火问答额度", placeholder: "例如：30 次 / 天（筹备中）" },
] as const

export const channels = {
  alipay: "支付宝",
  wechat_pay: "微信支付",
  redemption_code: "激活码",
  manual: "人工开通",
}
export const orderStatuses = {
  pending: "待支付",
  paid: "已支付",
  expired: "已过期",
  cancelled: "已取消",
  refunded: "已撤销或退款",
}
export const readerStatuses = {
  active: "会员中",
  expiring: "7 天内到期",
  expired: "已过期",
  never: "从未开通",
}
export const codeStatuses = {
  unused: "未使用",
  partial: "部分使用",
  exhausted: "已用完",
  scheduled: "未生效",
  expired: "已过期",
  disabled: "已停用",
}

export type OrganizationMemberAccount = {
  organization_id: string
  user_id: string
  role: string
  created_at: string
  membership_expires_at: string | null
  last_seen_at: string | null
  profiles: {
    email: string
    display_name: string
    status: "active" | "suspended"
  } | null
  current_orders?: { plan_name: string }[]
}
export type MembershipPlan = {
  organization_id: string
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
  updated_at: string
}
export type UpsertMembershipPlanInput = Omit<MembershipPlan, "updated_at">
export type MembershipOrder = {
  id: string
  organization_id: string
  user_id: string
  order_no: string
  plan_key: PlanKey
  plan_name: string
  amount_cents: number
  duration_days: number
  channel: keyof typeof channels
  status: keyof typeof orderStatuses
  idempotency_key: string
  external_trade_no: string | null
  redemption_code_id: string | null
  expires_at: string | null
  paid_at: string | null
  period_starts_at: string | null
  period_ends_at: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
  reader?: { display_name: string; email: string } | null
}
export type RedemptionCode = {
  id: string
  organization_id: string
  code: string
  batch_id: string
  batch_name: string
  plan_key: PlanKey
  duration_days: number
  max_redemptions: number
  redeemed_count: number
  starts_at: string
  expires_at: string | null
  disabled_at: string | null
  created_by: string | null
  created_at: string
}
export type MembershipSnapshot = {
  user_id: string
  email: string
  display_name: string
  role?: string
  created_at: string
  is_active: boolean
  plan_key: string | null
  plan_name: string | null
  expires_at: string | null
  server_now: string
}
export type OrderResult = { order: MembershipOrder; membership: MembershipSnapshot }
export type Revocation = { revoked_orders: number; refund_due_cents: number; membership: MembershipSnapshot }

export function isGrantablePlan(plan: Pick<MembershipPlan, "amount_cents" | "duration_days">) {
  return plan.amount_cents > 0 || plan.duration_days !== null
}
export function isAdminRole(role: string) {
  return role === "owner" || role === "admin"
}
export function orderStatus(order: MembershipOrder, now: number) {
  if (order.status === "pending" && order.expires_at && Date.parse(order.expires_at) <= now) return "expired"
  return order.status
}
export function orderLabel(order: MembershipOrder, now: number) {
  if (order.status === "refunded") return order.amount_cents > 0 ? "已退款" : "已撤销"
  return orderStatuses[orderStatus(order, now)]
}
export function codeStatus(row: RedemptionCode, now: number): keyof typeof codeStatuses {
  if (row.disabled_at) return "disabled"
  if (Date.parse(row.starts_at) > now) return "scheduled"
  if (row.expires_at && Date.parse(row.expires_at) <= now) return "expired"
  if (row.redeemed_count >= row.max_redemptions) return "exhausted"
  return row.redeemed_count > 0 ? "partial" : "unused"
}
export function formatCode(code: string) {
  return (
    code
      .replaceAll("-", "")
      .match(/.{1,4}/g)
      ?.join("-") ?? ""
  )
}
export function maskCode(code: string) {
  return code.slice(0, 4) + "-****-****-" + code.slice(-4)
}
export function money(cents: number) {
  return "¥" + (cents / 100).toFixed(2)
}
export function toCents(value: string) {
  const amount = Number(value)
  if (
    !value.trim() ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 100000 ||
    Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8
  )
    throw new Error("请填写有效金额，最多保留两位小数。")
  return Math.round(amount * 100)
}
const dateTime = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})
export function time(value: string | null) {
  return value ? dateTime.format(new Date(value)) : "—"
}

const messages: Record<string, string> = {
  "42501": "没有会员管理权限，请联系组织管理员。",
  "22023": "参数无效，请检查表单。",
  P0002: "找不到对应的账号或订单，请刷新后重试。",
  MB002: "套餐不存在或暂不可用。",
  MB101: "激活码无效，请核对后重试。",
  MB102: "激活码已停用。",
  MB103: "激活码尚未生效或已过期。",
  MB104: "激活码已用完。",
  MB105: "你已使用过这个激活码。",
  MB201: "订单或会员状态已变更，无法执行此操作，请刷新。",
  MB202: "实付金额与订单不一致。",
  MB203: "该交易单号已用于其他订单。",
  MB204: "今天创建的订单过多，请明天再试。",
}
export function membershipError(error: { code: string; message?: string }) {
  if (error.code in messages && error.message && /[\u4e00-\u9fff]/.test(error.message)) return error.message
  return messages[error.code] ?? "会员数据请求失败，请稍后重试。"
}

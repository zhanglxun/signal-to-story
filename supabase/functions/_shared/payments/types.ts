// Runtime-neutral payment contracts. Only the two Deno entry points know about Supabase clients.
export type PaymentChannel = "wechat_pay" | "alipay"
export type Env = (name: string) => string
export type WechatConfig = {
  mchId: string
  appId: string
  apiV3Key: string
  privateKey: string
  certSerial: string
  publicKey: string
  publicKeyId: string
}
export type AlipayConfig = {
  appId: string
  sellerId: string
  privateKey: string
  publicKey: string
  gatewayUrl: string
}

export type MembershipOrder = {
  user_id: string
  order_no: string
  plan_name: string
  amount_cents: number
  channel: PaymentChannel | "manual" | "redemption_code"
  expires_at: string | null
  status: "pending" | "paid" | "expired" | "cancelled" | "refunded"
}
export type CreateOrder = Pick<MembershipOrder, "order_no" | "plan_name" | "amount_cents"> & {
  expires_at: string
  notify_url: string
}
export type OrderResult = { qr_content: string }
export type VerifiedPayment = {
  orderNo: string
  tradeNo: string
  amountCents: number
  paidAt?: string
}
export type QueryResult = { paid: false } | { paid: true; payment: VerifiedPayment }
export type FulfillArgs = {
  p_order_no: string
  p_channel: PaymentChannel
  p_external_trade_no: string
  p_amount_cents: number
  p_metadata: { source: "sync" | "webhook"; provider_paid_at?: string }
}
export type ProviderDeps = {
  now: () => number
  fetch: (url: string, init: RequestInit) => Promise<Response>
}
export type WebhookDeps = {
  env: Env
  now: () => number
  fulfill: (args: FulfillArgs) => Promise<{ data: unknown; error: { code?: string } | null }>
  log: (event: string, fields: Record<string, unknown>) => void
}
export type MembershipPayDeps = WebhookDeps & ProviderDeps & {
  callerId: () => Promise<string | null>
  readOrder: (id: string) => Promise<MembershipOrder | null>
}

// Shared wire primitives for both providers. Accept PEM (including escaped newlines) or base64 DER.
export const utf8 = new TextEncoder()
export const fromBase64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0))
const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }
function keyBytes(pem: string) {
  return fromBase64(pem.replace(/-----(BEGIN|END) (PRIVATE|PUBLIC) KEY-----|\\n|\s/g, ""))
}
export async function signRSA(privateKey: string, message: string) {
  const key = await crypto.subtle.importKey("pkcs8", keyBytes(privateKey), rsa, false, ["sign"])
  const bytes = await crypto.subtle.sign(rsa, key, utf8.encode(message))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}
export async function verifyRSA(publicKey: string, message: string, signature: string) {
  const key = await crypto.subtle.importKey("spki", keyBytes(publicKey), rsa, false, ["verify"])
  if (!await crypto.subtle.verify(rsa, key, fromBase64(signature), utf8.encode(message))) throw new Error("bad_signature")
}

export function requiredString(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("missing_field")
  return value
}

export function verifiedPayment(order: unknown, trade: unknown, amountCents: unknown, paidAt: unknown): VerifiedPayment {
  const orderNo = requiredString(order)
  const tradeNo = requiredString(trade)
  if (typeof amountCents !== "number" || !Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("invalid_amount")
  if (!/^S\d{14}[0-9A-F]{8}$/.test(orderNo) || tradeNo.length > 128) throw new Error("invalid_trade")
  return {
    orderNo, tradeNo, amountCents,
    ...(paidAt == null ? {} : { paidAt: requiredString(paidAt) }),
  }
}

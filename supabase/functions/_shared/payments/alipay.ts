import {
  requiredString, signRSA, verifiedPayment, verifyRSA,
  type AlipayConfig, type CreateOrder, type Env, type OrderResult, type ProviderDeps, type QueryResult, type VerifiedPayment,
} from "./types.ts"

export function alipayConfig(env: Env): AlipayConfig {
  return {
    appId: env("ALIPAY_APP_ID"), sellerId: env("ALIPAY_SELLER_ID"),
    privateKey: env("ALIPAY_PRIVATE_KEY"), publicKey: env("ALIPAY_PUBLIC_KEY"),
    gatewayUrl: env("ALIPAY_GATEWAY_URL") || "https://openapi.alipay.com/gateway.do",
  }
}

export function isAlipayConfigured(env: Env) {
  const c = alipayConfig(env)
  return Boolean(c.appId && c.sellerId && c.privateKey && c.publicKey)
}

export function yuanToCents(raw: string): number {
  if (typeof raw !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new Error("invalid_amount")
  const [whole, fraction = ""] = raw.split(".")
  const cents = Number(whole + fraction.padEnd(2, "0"))
  if (!Number.isSafeInteger(cents)) throw new Error("invalid_amount")
  return cents
}

export function centsToYuan(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("invalid_amount")
  const digits = String(cents).padStart(3, "0")
  return digits.slice(0, -2) + "." + digits.slice(-2)
}

function canonical(fields: Record<string, string>) {
  return Object.keys(fields).filter(k => fields[k] !== "").sort().map(k => `${k}=${fields[k]}`).join("&")
}

function chinaTime(ms: number) {
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 19).replace("T", " ")
}

async function request(method: "alipay.trade.precreate" | "alipay.trade.query", biz: Record<string, string>,
  cfg: AlipayConfig, deps: ProviderDeps, notifyUrl?: string) {
  const fields: Record<string, string> = {
    app_id: cfg.appId, method, format: "JSON", charset: "utf-8", sign_type: "RSA2",
    timestamp: chinaTime(deps.now()), version: "1.0", biz_content: JSON.stringify(biz),
  }
  if (notifyUrl) fields.notify_url = notifyUrl
  fields.sign = await signRSA(cfg.privateKey, canonical(fields))
  if (new URL(cfg.gatewayUrl).protocol !== "https:") throw new Error("invalid_gateway")
  const response = await deps.fetch(cfg.gatewayUrl, {
    method: "POST", body: new URLSearchParams(fields), redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
  })
  if (!response.ok) throw new Error("alipay_request_failed")

  // The public-key gateway signs the original response object, including escapes and whitespace.
  // Parse only the verified slice, never a second (possibly duplicate) field from the envelope.
  const raw = await response.text()
  const key = method.replaceAll(".", "_") + "_response"
  const envelope = /^\s*\{\s*"(\w+)"\s*:\s*(\{[\s\S]*\})\s*,\s*"sign"\s*:\s*("[^"]+")\s*\}\s*$/.exec(raw)
  if (!envelope || envelope[1] !== key) throw new Error("invalid_alipay_response")
  await verifyRSA(cfg.publicKey, envelope[2], JSON.parse(envelope[3]))
  const data = JSON.parse(envelope[2]) as Record<string, unknown>
  // A precreated QR may have no trade yet. This signed result cannot authorize fulfillment.
  if (method === "alipay.trade.query" && data.code === "40004" && data.sub_code === "ACQ.TRADE_NOT_EXIST") return null
  if (data.code !== "10000" || data.out_trade_no !== biz.out_trade_no) throw new Error("alipay_order_error")
  if ((data.app_id != null && data.app_id !== cfg.appId) || (data.seller_id != null && data.seller_id !== cfg.sellerId)) {
    throw new Error("wrong_merchant")
  }
  return data
}

export async function precreateOrder(order: CreateOrder, cfg: AlipayConfig, deps: ProviderDeps): Promise<OrderResult> {
  const data = await request("alipay.trade.precreate", {
    out_trade_no: order.order_no, total_amount: centsToYuan(order.amount_cents), subject: order.plan_name,
    seller_id: cfg.sellerId, time_expire: chinaTime(Date.parse(order.expires_at)),
  }, cfg, deps, order.notify_url)
  return { qr_content: requiredString(data?.qr_code) }
}

function isPaid(status: unknown) {
  return status === "TRADE_SUCCESS" || status === "TRADE_FINISHED"
}

function payment(data: Record<string, unknown>): VerifiedPayment {
  if (data.trans_currency != null && data.trans_currency !== "CNY") throw new Error("wrong_currency")
  return verifiedPayment(data.out_trade_no, data.trade_no, yuanToCents(requiredString(data.total_amount)), data.gmt_payment ?? data.send_pay_date)
}

export async function queryOrder(orderNo: string, cfg: AlipayConfig, deps: ProviderDeps): Promise<QueryResult> {
  const data = await request("alipay.trade.query", { out_trade_no: orderNo }, cfg, deps)
  if (!data) return { paid: false }
  return isPaid(requiredString(data.trade_status)) ? { paid: true, payment: payment(data) } : { paid: false }
}

export async function verifyAndParseWebhook(raw: string, cfg: AlipayConfig): Promise<VerifiedPayment> {
  const form = new URLSearchParams(raw)
  const fields = Object.fromEntries(form)
  const keys = Object.keys(fields)
  if (keys.length !== form.size || keys.some(k => !/^\w+$/.test(k)) || fields.sign_type !== "RSA2") throw new Error("invalid_form")
  const signature = requiredString(fields.sign)
  delete fields.sign
  delete fields.sign_type
  await verifyRSA(cfg.publicKey, canonical(fields), signature)
  if (fields.app_id !== cfg.appId || fields.seller_id !== cfg.sellerId) throw new Error("wrong_merchant")
  if (!isPaid(fields.trade_status)) throw new Error("not_paid")
  return payment(fields)
}

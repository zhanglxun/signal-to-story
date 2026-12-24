import {
  fromBase64, requiredString, signRSA, utf8, verifiedPayment, verifyRSA,
  type CreateOrder, type Env, type OrderResult, type ProviderDeps, type QueryResult, type VerifiedPayment, type WechatConfig,
} from "./types.ts"

export function wechatConfig(env: Env): WechatConfig {
  return {
    mchId: env("WECHAT_PAY_MCH_ID"), appId: env("WECHAT_PAY_APP_ID"), apiV3Key: env("WECHAT_PAY_API_V3_KEY"),
    privateKey: env("WECHAT_PAY_PRIVATE_KEY"), certSerial: env("WECHAT_PAY_CERT_SERIAL"),
    publicKey: env("WECHAT_PAY_PUBLIC_KEY"), publicKeyId: env("WECHAT_PAY_PUBLIC_KEY_ID"),
  }
}

export function isWechatConfigured(env: Env) {
  const c = wechatConfig(env)
  return Boolean(c.mchId && c.appId && c.privateKey && c.certSerial && c.publicKey && utf8.encode(c.apiV3Key).length === 32)
}

// WeChat signs both API responses and notifications over the exact, unparsed body.
async function verifyMessage(raw: string, headers: Headers, cfg: WechatConfig, now: number) {
  const timestamp = requiredString(headers.get("Wechatpay-Timestamp"))
  const nonce = requiredString(headers.get("Wechatpay-Nonce"))
  const signature = requiredString(headers.get("Wechatpay-Signature"))
  if (!/^\d+$/.test(timestamp) || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) throw new Error("stale_timestamp")
  if (cfg.publicKeyId && headers.get("Wechatpay-Serial") !== cfg.publicKeyId) throw new Error("wrong_key_id")
  await verifyRSA(cfg.publicKey, `${timestamp}\n${nonce}\n${raw}\n`, signature)
}

async function request(cfg: WechatConfig, deps: ProviderDeps, method: "POST" | "GET", path: string, body = "") {
  const timestamp = Math.floor(deps.now() / 1000)
  const nonce = crypto.randomUUID().replaceAll("-", "")
  const signature = await signRSA(cfg.privateKey, `${method}\n${path}\n${timestamp}\n${nonce}\n${body}\n`)
  const auth = `mchid="${cfg.mchId}",nonce_str="${nonce}",timestamp="${timestamp}",serial_no="${cfg.certSerial}",signature="${signature}"`
  const response = await deps.fetch("https://api.mch.weixin.qq.com" + path, {
    method, body: body || undefined, redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: "WECHATPAY2-SHA256-RSA2048 " + auth, Accept: "application/json", "Content-Type": "application/json",
      ...(cfg.publicKeyId ? { "Wechatpay-Serial": cfg.publicKeyId } : {}),
    },
  })
  if (!response.ok) throw new Error("wechat_request_failed")
  const raw = await response.text()
  await verifyMessage(raw, response.headers, cfg, deps.now())
  return JSON.parse(raw) as Record<string, unknown>
}

export async function createNativeOrder(order: CreateOrder, cfg: WechatConfig, deps: ProviderDeps): Promise<OrderResult> {
  const result = await request(cfg, deps, "POST", "/v3/pay/transactions/native", JSON.stringify({
    appid: cfg.appId, mchid: cfg.mchId, description: order.plan_name, out_trade_no: order.order_no,
    time_expire: new Date(order.expires_at).toISOString().slice(0, 19) + "+00:00", notify_url: order.notify_url,
    amount: { total: order.amount_cents, currency: "CNY" },
  }))
  return { qr_content: requiredString(result.code_url) }
}

function checkMerchant(data: Record<string, unknown>, cfg: WechatConfig) {
  if (data.mchid !== cfg.mchId || data.appid !== cfg.appId) throw new Error("wrong_merchant")
}
function payment(data: Record<string, unknown>): VerifiedPayment {
  if (data.trade_state !== "SUCCESS") throw new Error("not_paid")
  const amount = data.amount as { total?: unknown; currency?: unknown } | undefined
  if (amount?.currency != null && amount.currency !== "CNY") throw new Error("wrong_currency")
  return verifiedPayment(data.out_trade_no, data.transaction_id, amount?.total, data.success_time)
}

export async function queryOrderByOutTradeNo(orderNo: string, cfg: WechatConfig, deps: ProviderDeps): Promise<QueryResult> {
  const path = `/v3/pay/transactions/out-trade-no/${encodeURIComponent(orderNo)}?mchid=${encodeURIComponent(cfg.mchId)}`
  const data = await request(cfg, deps, "GET", path)
  checkMerchant(data, cfg)
  if (data.out_trade_no !== orderNo) throw new Error("wrong_order")
  return requiredString(data.trade_state) === "SUCCESS" ? { paid: true, payment: payment(data) } : { paid: false }
}

export async function verifyAndParseWebhook(raw: string, headers: Headers, cfg: WechatConfig, now: number): Promise<VerifiedPayment> {
  await verifyMessage(raw, headers, cfg, now)
  const { event_type, resource } = JSON.parse(raw)
  if (event_type !== "TRANSACTION.SUCCESS" || resource?.algorithm !== "AEAD_AES_256_GCM") throw new Error("invalid_event")
  const key = await crypto.subtle.importKey("raw", utf8.encode(cfg.apiV3Key), "AES-GCM", false, ["decrypt"])
  const bytes = await crypto.subtle.decrypt({
    name: "AES-GCM", iv: utf8.encode(requiredString(resource.nonce)), additionalData: utf8.encode(resource.associated_data ?? ""),
  }, key, fromBase64(requiredString(resource.ciphertext)))
  const data = JSON.parse(new TextDecoder().decode(bytes))
  checkMerchant(data, cfg)
  return payment(data)
}

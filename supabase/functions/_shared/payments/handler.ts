import * as alipay from "./alipay.ts"
import * as wechat from "./wechat.ts"
import type { Env, MembershipOrder, MembershipPayDeps, PaymentChannel, VerifiedPayment, WebhookDeps } from "./types.ts"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
const unavailable = () => json({ code: "PAYMENT_NOT_CONFIGURED", message: "当前渠道尚未配置在线支付参数" }, 503)
const notFound = () => json({ message: "订单不存在或无权访问" }, 404)
const isChannel = (channel: string): channel is PaymentChannel => channel === "wechat_pay" || channel === "alipay"
const configured = (channel: PaymentChannel, env: Env) =>
  channel === "wechat_pay" ? wechat.isWechatConfigured(env) : alipay.isAlipayConfigured(env)

async function readBody(req: Request) {
  const reader = req.body?.getReader()
  if (!reader) throw new Error("empty_body")
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let body = ""
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return body + decoder.decode()
    size += value.byteLength
    if (size > 64_000) {
      await reader.cancel()
      throw new Error("body_too_large")
    }
    body += decoder.decode(value, { stream: true })
  }
}

const conflicts: Record<string, string> = {
  MB201: "order_state_conflict", MB202: "amount_mismatch", MB203: "trade_number_conflict", P0002: "order_or_channel_not_found",
}

// The RPC owns locking, amount comparison and idempotency (including replays after refund).
async function fulfill(channel: PaymentChannel, payment: VerifiedPayment, source: "sync" | "webhook", deps: WebhookDeps) {
  const { orderNo, tradeNo, amountCents, paidAt } = payment
  const fields = { channel, order_no: orderNo, source }
  try {
    const { data, error } = await deps.fulfill({
      p_order_no: orderNo, p_channel: channel, p_external_trade_no: tradeNo, p_amount_cents: amountCents,
      p_metadata: { source, ...(paidAt ? { provider_paid_at: paidAt } : {}) },
    })
    if (error) {
      const code = error.code ?? "unknown"
      deps.log("membership_fulfillment_failed", { ...fields, code, reason: conflicts[code] ?? "rpc_error" })
      return json({ code, message: "支付确认失败，请联系管理员" }, conflicts[code] ? 409 : 500)
    }
    const result = data as { order_no?: string; status?: string } | null
    if (result?.order_no === orderNo && (result.status === "paid" || result.status === "refunded")) return result.status
    deps.log("invalid_fulfillment_result", fields)
  } catch {
    deps.log("membership_fulfillment_unavailable", fields)
  }
  return json({ message: "支付确认暂不可用" }, 500)
}

function orderStatus(order_no: string, status: MembershipOrder["status"]) {
  return json({ mode: status === "paid" ? "paid" : "status", order_no, status })
}

async function pay(req: Request, deps: MembershipPayDeps): Promise<Response> {
  if (req.method !== "POST") return json({ message: "仅支持 POST" }, 405)
  const callerId = await deps.callerId()
  if (!callerId) return json({ message: "请先登录" }, 401)
  let input: { order_id?: unknown; action?: unknown } | null
  try {
    input = JSON.parse(await readBody(req))
  } catch {
    return json({ message: "请求格式无效" }, 400)
  }
  if (typeof input?.order_id !== "string" || !UUID.test(input.order_id) || (input.action !== "create" && input.action !== "sync")) {
    return json({ message: "订单或操作无效" }, 400)
  }
  const order = await deps.readOrder(input.order_id)
  // RLS can also expose other readers' orders to an organization admin.
  if (!order || order.user_id !== callerId) return notFound()
  const { order_no, channel, status, expires_at } = order
  if (status === "paid") return orderStatus(order_no, status)
  if (!isChannel(channel)) return json({ message: "不支持的支付渠道" }, 400)
  if (!configured(channel, deps.env)) return unavailable()

  try {
    if (input.action === "create") {
      if (status !== "pending" || !expires_at || !(Date.parse(expires_at) > deps.now())) {
        return json({ code: "ORDER_NOT_PAYABLE", message: "订单已过期或不可支付" }, 409)
      }
      const notify_url = new URL(`/functions/v1/payment-webhook/${channel}`, deps.env("SUPABASE_URL")).href
      const create = { ...order, expires_at, notify_url }
      const { qr_content } = channel === "wechat_pay"
        ? await wechat.createNativeOrder(create, wechat.wechatConfig(deps.env), deps)
        : await alipay.precreateOrder(create, alipay.alipayConfig(deps.env), deps)
      return json({ mode: "qr", qr_content, expires_at, order_no })
    }

    const query = channel === "wechat_pay"
      ? await wechat.queryOrderByOutTradeNo(order_no, wechat.wechatConfig(deps.env), deps)
      : await alipay.queryOrder(order_no, alipay.alipayConfig(deps.env), deps)
    if (query.paid) {
      const result = await fulfill(channel, query.payment, "sync", deps)
      return result instanceof Response ? result : orderStatus(order_no, result)
    }
  } catch {
    deps.log("payment_provider_failed", { channel, order_no, action: input.action })
    return json({ code: "PAYMENT_PROVIDER_ERROR", message: "支付渠道暂不可用，请稍后重试" }, 502)
  }

  // A concurrent callback or cancellation may have changed the order during the provider query.
  const latest = await deps.readOrder(input.order_id)
  if (!latest || latest.user_id !== callerId) return notFound()
  const expired = latest.status === "pending" && latest.expires_at && Date.parse(latest.expires_at) <= deps.now()
  return orderStatus(order_no, expired ? "expired" : latest.status)
}

export async function handleMembershipPay(req: Request, deps: MembershipPayDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors })
  let response: Response
  try {
    response = await pay(req, deps)
  } catch {
    deps.log("membership_pay_unavailable", {})
    response = json({ message: "暂时无法读取订单" }, 500)
  }
  for (const [key, value] of Object.entries(cors)) response.headers.set(key, value)
  return response
}

export async function handlePaymentWebhook(channel: string, req: Request, deps: WebhookDeps): Promise<Response> {
  if (!isChannel(channel)) return json({ message: "未知支付渠道" }, 404)
  if (req.method !== "POST") return json({ message: "仅支持 POST" }, 405)
  if (!configured(channel, deps.env)) return unavailable()
  let payment: VerifiedPayment
  try {
    const raw = await readBody(req)
    if (channel === "wechat_pay") {
      payment = await wechat.verifyAndParseWebhook(raw, req.headers, wechat.wechatConfig(deps.env), deps.now())
    } else {
      if (req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
        return json({ message: "通知格式无效" }, 400)
      }
      payment = await alipay.verifyAndParseWebhook(raw, alipay.alipayConfig(deps.env))
    }
  } catch {
    return json({ code: "FAIL", message: "支付通知校验失败" }, 401)
  }
  const result = await fulfill(channel, payment, "webhook", deps)
  if (result instanceof Response) return result
  return channel === "wechat_pay"
    ? json({ code: "SUCCESS", message: "成功" })
    : new Response("success", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })
}

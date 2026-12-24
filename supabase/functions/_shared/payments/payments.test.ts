// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as alipay from "./alipay.ts"
import { handleMembershipPay, handlePaymentWebhook } from "./handler.ts"
import type { FulfillArgs, MembershipOrder, MembershipPayDeps, PaymentChannel } from "./types.ts"
import * as wechat from "./wechat.ts"

const now = Date.parse("2026-12-24T04:00:00Z")
const orderId = "11111111-2222-3333-4444-555555555555"
const orderNo = "S20261224120000ABCDEF12"
const tradeNo = "202612241234567890"
const expires = "2026-12-24T04:15:00Z"
const order: MembershipOrder = {
  order_no: orderNo, user_id: "reader", plan_name: "星火月度会员", amount_cents: 2900,
  channel: "wechat_pay", status: "pending", expires_at: expires,
}
const wxTrade = {
  appid: "app", mchid: "merchant", trade_state: "SUCCESS", out_trade_no: orderNo, transaction_id: tradeNo,
  amount: { total: 2900, payer_total: 2700, currency: "CNY" }, success_time: "2026-12-24T12:00:00+08:00",
}
const aliTrade = {
  app_id: "app", seller_id: "seller", trade_status: "TRADE_SUCCESS", out_trade_no: orderNo, trade_no: tradeNo,
  total_amount: "29.00", receipt_amount: "27.00", gmt_payment: "2026-12-24 12:00:00", subject: "星火 + 会员 & VIP",
}

const encoder = new TextEncoder()
const base64 = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)))
const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }
let merchant: CryptoKeyPair
let platform: CryptoKeyPair
let aes: CryptoKey
const secrets: Record<string, string> = {
  SUPABASE_URL: "https://test.supabase.co", WECHAT_PAY_MCH_ID: "merchant", WECHAT_PAY_APP_ID: "app",
  WECHAT_PAY_CERT_SERIAL: "serial", WECHAT_PAY_PUBLIC_KEY_ID: "PUB_KEY_ID_TEST", ALIPAY_APP_ID: "app", ALIPAY_SELLER_ID: "seller",
}
const env = (key: string) => secrets[key] ?? ""

beforeAll(async () => {
  merchant = await crypto.subtle.generateKey(rsa, true, ["sign", "verify"])
  platform = await crypto.subtle.generateKey(rsa, true, ["sign", "verify"])
  const privateKey = base64(await crypto.subtle.exportKey("pkcs8", merchant.privateKey))
  const publicKey = base64(await crypto.subtle.exportKey("spki", platform.publicKey))
  secrets.WECHAT_PAY_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----\\n${privateKey}\\n-----END PRIVATE KEY-----`
  secrets.WECHAT_PAY_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----\n${publicKey}\n-----END PUBLIC KEY-----`
  secrets.ALIPAY_PRIVATE_KEY = privateKey
  secrets.ALIPAY_PUBLIC_KEY = publicKey
  secrets.WECHAT_PAY_API_V3_KEY = crypto.randomUUID().replaceAll("-", "")
  aes = await crypto.subtle.importKey("raw", encoder.encode(secrets.WECHAT_PAY_API_V3_KEY), "AES-GCM", false, ["encrypt"])
})

async function sign(message: string) {
  return base64(await crypto.subtle.sign(rsa, platform.privateKey, encoder.encode(message)))
}

async function verifyRequest(message: string, signature: string) {
  const bytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0))
  expect(await crypto.subtle.verify(rsa, merchant.publicKey, bytes, encoder.encode(message))).toBe(true)
}

async function wxHeaders(body: string, offset = 0) {
  const timestamp = now / 1000 + offset
  return new Headers({
    "Wechatpay-Timestamp": String(timestamp), "Wechatpay-Nonce": "nonce", "Wechatpay-Serial": secrets.WECHAT_PAY_PUBLIC_KEY_ID,
    "Wechatpay-Signature": await sign(`${timestamp}\nnonce\n${body}\n`), "Content-Type": "application/json",
  })
}

async function wxNotice(changes = {}, offset = 0) {
  const nonce = crypto.randomUUID().slice(0, 12)
  const plaintext = encoder.encode(JSON.stringify({ ...wxTrade, ...changes }))
  const ciphertext = base64(await crypto.subtle.encrypt({
    name: "AES-GCM", iv: encoder.encode(nonce), additionalData: encoder.encode("transaction"),
  }, aes, plaintext))
  const resource = { algorithm: "AEAD_AES_256_GCM", nonce, associated_data: "transaction", ciphertext }
  const body = JSON.stringify({ event_type: "TRANSACTION.SUCCESS", resource }, null, 2)
  return { body, headers: await wxHeaders(body, offset) }
}

async function aliNotice(changes = {}) {
  const fields = new URLSearchParams({ ...aliTrade, ...changes })
  fields.sort()
  const signature = await sign(Array.from(fields, ([k, v]) => k + "=" + v).join("&"))
  const body = new URLSearchParams({ sign: signature, ...aliTrade, sign_type: "RSA2", ...changes }).toString()
  return { body, headers: new Headers({ "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" }) }
}

function webhook(notice: { body: string; headers: Headers }) {
  return new Request("https://test/payment-webhook", { method: "POST", ...notice })
}

function payRequest(action = "create", id = orderId) {
  return new Request("https://test/membership-pay", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, order_id: id }),
  })
}

function dependencies(channel: PaymentChannel = "wechat_pay", changes: Partial<MembershipOrder> = {}) {
  const result = { data: { order_no: orderNo, status: "paid" }, error: null }
  return {
    env, now: () => now, callerId: vi.fn(async (): Promise<string | null> => "reader"),
    readOrder: vi.fn(async (): Promise<MembershipOrder | null> => ({ ...order, channel, ...changes })),
    fetch: vi.fn<MembershipPayDeps["fetch"]>(), log: vi.fn(),
    fulfill: vi.fn<MembershipPayDeps["fulfill"]>().mockResolvedValue(result),
  }
}

async function wxResponse(data: object) {
  const raw = JSON.stringify(data)
  return new Response(raw, { headers: await wxHeaders(raw) })
}

async function aliResponse(method: "query" | "precreate", data: object) {
  const raw = JSON.stringify({ code: "10000", out_trade_no: orderNo, ...data }, null, 2)
  return new Response(`{"alipay_trade_${method}_response":${raw},"sign":"${await sign(raw)}"}`)
}

describe("Alipay decimal amounts", () => {
  it.each([["29", 2900], ["29.0", 2900], ["29.00", 2900], ["0.01", 1], ["19.99", 1999], ["0", 0], ["90071992547409.91", Number.MAX_SAFE_INTEGER]] as const)(
    "converts %s to integer cents and back", (raw, cents) => {
      expect(alipay.yuanToCents(raw)).toBe(cents)
      expect(alipay.centsToYuan(cents)).toBe(raw.includes(".") ? raw.padEnd(raw.indexOf(".") + 3, "0") : raw + ".00")
    },
  )
  it.each(["", "-1", "+1", " 1", "1.", ".01", "0.001", "1e2", "foo", "NaN", "90071992547409.92"])("rejects %j", raw => {
    expect(() => alipay.yuanToCents(raw)).toThrow()
  })
  it.each([-1, 0.2, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])("rejects invalid cents %s", cents => {
    expect(() => alipay.centsToYuan(cents)).toThrow()
  })
})

describe("WeChat Pay v3 notifications", () => {
  const parse = ({ body, headers }: Awaited<ReturnType<typeof wxNotice>>) =>
    wechat.verifyAndParseWebhook(body, headers, wechat.wechatConfig(env), now)

  it("checks the original signature, decrypts AES-GCM and reads the gross amount", async () => {
    const notice = await wxNotice({}, -300)
    expect(await parse(notice)).toEqual({ orderNo, tradeNo, amountCents: 2900, paidAt: wxTrade.success_time })
    await expect(parse({ ...notice, body: notice.body + " " })).rejects.toThrow("bad_signature")
    notice.headers.set("Wechatpay-Signature", await sign("tampered"))
    await expect(parse(notice)).rejects.toThrow("bad_signature")
  })
  it("rejects a different key ID and a signed envelope with altered associated data", async () => {
    const notice = await wxNotice()
    notice.headers.set("Wechatpay-Serial", "another")
    await expect(parse(notice)).rejects.toThrow("wrong_key_id")
    const body = notice.body.replace("transaction", "other")
    await expect(parse({ body, headers: await wxHeaders(body) })).rejects.toThrow()
  })
  it.each([-301, 301])("rejects timestamp skew of %d seconds", async offset => {
    await expect(parse(await wxNotice({}, offset))).rejects.toThrow("stale_timestamp")
  })
  it.each([{ mchid: "wrong" }, { appid: "wrong" }, { trade_state: "NOTPAY" }, { amount: { total: 0.1 } },
    { amount: { total: 2900, currency: "USD" } }, { transaction_id: "" }])("rejects signed invalid trade %j", async changes => {
    await expect(parse(await wxNotice(changes))).rejects.toThrow()
  })
})

describe("Alipay RSA2 notifications", () => {
  const parse = (raw: string) => alipay.verifyAndParseWebhook(raw, alipay.alipayConfig(env))
  it.each(["TRADE_SUCCESS", "TRADE_FINISHED"])("decodes once and verifies %s", async trade_status => {
    const { body } = await aliNotice({ trade_status })
    expect(await parse(body)).toEqual({ orderNo, tradeNo, amountCents: 2900, paidAt: aliTrade.gmt_payment })
    await expect(parse(body.replace("29.00", "19.99"))).rejects.toThrow("bad_signature")
    await expect(parse(body + "&seller_id=seller")).rejects.toThrow("invalid_form")
    await expect(parse(body.replace("RSA2", "RSA"))).rejects.toThrow("invalid_form")
  })
  it.each([{ app_id: "wrong" }, { seller_id: "wrong" }, { trade_status: "WAIT_BUYER_PAY" }, { trade_status: "TRADE_CLOSED" },
    { total_amount: "29.000" }, { trans_currency: "USD" }, { trade_no: " " }])("rejects signed invalid form %j", async changes => {
    await expect(parse((await aliNotice(changes)).body)).rejects.toThrow()
  })
})

function expectedArgs(channel: PaymentChannel, source: "sync" | "webhook"): FulfillArgs {
  return {
    p_channel: channel, p_order_no: orderNo, p_external_trade_no: tradeNo, p_amount_cents: 2900,
    p_metadata: { source, provider_paid_at: channel === "wechat_pay" ? wxTrade.success_time : aliTrade.gmt_payment },
  }
}

describe("membership-pay", () => {
  it("handles preflight, invalid methods, unauthenticated and invalid requests before reading an order", async () => {
    const deps = dependencies()
    const url = "https://test/membership-pay"
    const options = await handleMembershipPay(new Request(url, { method: "OPTIONS" }), deps)
    expect(options.headers.get("Access-Control-Allow-Methods")).toContain("POST")
    expect((await handleMembershipPay(new Request(url), deps)).status).toBe(405)
    deps.callerId.mockResolvedValueOnce(null)
    expect((await handleMembershipPay(payRequest(), deps)).status).toBe(401)
    for (const req of [payRequest("fake"), payRequest("create", "bad-id"), new Request(url, { method: "POST", body: "{" })]) {
      expect((await handleMembershipPay(req, deps)).status).toBe(400)
    }
    expect(deps.readOrder).not.toHaveBeenCalled()
  })
  it("rejects another user's order even when RLS makes it visible", async () => {
    const deps = dependencies("wechat_pay", { user_id: "other" })
    expect((await handleMembershipPay(payRequest("sync"), deps)).status).toBe(404)
    expect(deps.fetch).not.toHaveBeenCalled()
    expect(deps.fulfill).not.toHaveBeenCalled()
  })
  it.each(["wechat_pay", "alipay"] as const)("returns 503 for missing %s keys but skips the provider for a paid order", async channel => {
    const deps = { ...dependencies(channel), env: () => "" }
    const response = await handleMembershipPay(payRequest(), deps)
    expect(response.status).toBe(503)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(await response.json()).toEqual({ code: "PAYMENT_NOT_CONFIGURED", message: "当前渠道尚未配置在线支付参数" })
    deps.readOrder.mockResolvedValueOnce({ ...order, channel, status: "paid" })
    expect(await (await handleMembershipPay(payRequest(), deps)).json()).toEqual({ mode: "paid", status: "paid", order_no: orderNo })
    expect(deps.fetch).not.toHaveBeenCalled()
  })
  it.each([{ status: "cancelled" }, { status: "expired" }, { expires_at: new Date(now).toISOString() }, { expires_at: null }] as const)(
    "cannot generate a QR code for %j", async change => {
      const deps = dependencies("alipay", change)
      expect((await handleMembershipPay(payRequest(), deps)).status).toBe(409)
      expect(deps.fetch).not.toHaveBeenCalled()
    },
  )
  it.each(["create", "sync"])("signs WeChat %s using the exact HTTP method, path, query and body", async action => {
    const deps = dependencies()
    const create = action === "create"
    deps.fetch.mockResolvedValueOnce(await wxResponse(create ? { code_url: "weixin://qr" } : wxTrade))
    const response = await handleMembershipPay(payRequest(action), deps)
    expect(response.status).toBe(200)
    const [url, init] = deps.fetch.mock.calls[0]
    const path = create ? "/v3/pay/transactions/native" : `/v3/pay/transactions/out-trade-no/${orderNo}?mchid=merchant`
    expect(url).toBe("https://api.mch.weixin.qq.com" + path)
    expect(init.method).toBe(create ? "POST" : "GET")
    const auth = new Headers(init.headers).get("Authorization")!
    expect(auth).toMatch(/^WECHATPAY2-SHA256-RSA2048 /)
    const fields = Object.fromEntries(Array.from(auth.matchAll(/(\w+)="([^"]+)"/g), m => [m[1], m[2]]))
    expect(fields).toMatchObject({ mchid: "merchant", timestamp: String(now / 1000), serial_no: "serial" })
    await verifyRequest(`${init.method}\n${path}\n${fields.timestamp}\n${fields.nonce_str}\n${init.body ?? ""}\n`, fields.signature)
    if (create) {
      expect(JSON.parse(String(init.body))).toEqual({
        appid: "app", mchid: "merchant", amount: { total: 2900, currency: "CNY" }, description: order.plan_name,
        time_expire: "2026-12-24T04:15:00+00:00", out_trade_no: orderNo, notify_url: "https://test.supabase.co/functions/v1/payment-webhook/wechat_pay",
      })
      expect(await response.json()).toEqual({ mode: "qr", qr_content: "weixin://qr", order_no: orderNo, expires_at: expires })
      expect(deps.fulfill).not.toHaveBeenCalled()
    } else {
      expect(await response.json()).toEqual({ mode: "paid", status: "paid", order_no: orderNo })
      expect(deps.fulfill).toHaveBeenCalledWith(expectedArgs("wechat_pay", "sync"))
    }
  })
  it.each(["create", "sync"])("signs Alipay %s including sign_type and verifies the raw response", async action => {
    const create = action === "create"
    const deps = dependencies("alipay", create ? {} : { status: "expired" })
    const query = { trade_status: "TRADE_FINISHED", trade_no: tradeNo, total_amount: "29.00", send_pay_date: aliTrade.gmt_payment }
    deps.fetch.mockResolvedValueOnce(create ? await aliResponse("precreate", { qr_code: "https://qr.alipay.com/test" }) : await aliResponse("query", query))
    const response = await handleMembershipPay(payRequest(action), deps)
    expect(response.status).toBe(200)
    const [url, init] = deps.fetch.mock.calls[0]
    expect(url).toBe("https://openapi.alipay.com/gateway.do")
    const params = new URLSearchParams(String(init.body))
    const signature = params.get("sign")!
    params.delete("sign")
    params.sort()
    await verifyRequest(Array.from(params, ([key, value]) => key + "=" + value).join("&"), signature)
    expect(params.get("sign_type")).toBe("RSA2")
    expect(params.get("method")).toBe(create ? "alipay.trade.precreate" : "alipay.trade.query")
    expect(params.get("timestamp")).toBe("2026-12-24 12:00:00")
    const biz = JSON.parse(params.get("biz_content")!)
    if (create) {
      expect(params.get("notify_url")).toBe("https://test.supabase.co/functions/v1/payment-webhook/alipay")
      expect(biz).toMatchObject({ out_trade_no: orderNo, total_amount: "29.00", subject: order.plan_name, seller_id: "seller", time_expire: "2026-12-24 12:15:00" })
      expect(await response.json()).toEqual({ mode: "qr", qr_content: "https://qr.alipay.com/test", order_no: orderNo, expires_at: expires })
      expect(deps.fulfill).not.toHaveBeenCalled()
    } else {
      expect(biz).toEqual({ out_trade_no: orderNo })
      expect(await response.json()).toEqual({ mode: "paid", status: "paid", order_no: orderNo })
      expect(deps.fulfill).toHaveBeenCalledWith(expectedArgs("alipay", "sync"))
    }
  })
  it("keeps a precreated Alipay order pending when no trade exists yet", async () => {
    const deps = dependencies("alipay")
    deps.fetch.mockResolvedValueOnce(await aliResponse("query", { code: "40004", sub_code: "ACQ.TRADE_NOT_EXIST", out_trade_no: undefined }))
    expect(await (await handleMembershipPay(payRequest("sync"), deps)).json()).toMatchObject({ status: "pending" })
    expect(deps.fulfill).not.toHaveBeenCalled()
  })
  it.each(["wechat_pay", "alipay"] as const)("never fulfills unpaid, unsigned or mismatched %s responses", async channel => {
    const deps = dependencies(channel)
    const wrong = { out_trade_no: "S20261224120000ABCDEF13" }
    const unpaid = channel === "wechat_pay"
      ? await wxResponse({ ...wxTrade, trade_state: "NOTPAY" })
      : await aliResponse("query", { trade_status: "WAIT_BUYER_PAY" })
    const mismatched = channel === "wechat_pay"
      ? await wxResponse({ ...wxTrade, ...wrong }) : await aliResponse("query", { ...aliTrade, ...wrong })
    const unsigned = channel === "wechat_pay" ? Response.json(wxTrade) : Response.json({ alipay_trade_query_response: { code: "10000", ...aliTrade } })
    deps.fetch.mockResolvedValueOnce(unpaid).mockResolvedValueOnce(mismatched).mockResolvedValueOnce(unsigned)
    expect(await (await handleMembershipPay(payRequest("sync"), deps)).json()).toMatchObject({ status: "pending" })
    expect((await handleMembershipPay(payRequest("sync"), deps)).status).toBe(502)
    expect((await handleMembershipPay(payRequest("sync"), deps)).status).toBe(502)
    expect(deps.fulfill).not.toHaveBeenCalled()
  })
})

describe("payment-webhook", () => {
  it("rejects unknown routes, incorrect methods and missing configuration", async () => {
    const deps = { ...dependencies(), env: () => "" }
    expect((await handlePaymentWebhook("manual", payRequest(), deps)).status).toBe(404)
    expect((await handlePaymentWebhook("alipay", new Request("https://test"), deps)).status).toBe(405)
    expect((await handlePaymentWebhook("wechat_pay", payRequest(), deps)).status).toBe(503)
    expect(deps.fulfill).not.toHaveBeenCalled()
  })
  it.each(["wechat_pay", "alipay"] as const)("acknowledges %s only after RPC success, including replays after refund", async channel => {
    const deps = dependencies()
    const notice = channel === "wechat_pay" ? await wxNotice() : await aliNotice()
    for (const status of ["paid", "paid", "refunded"]) {
      deps.fulfill.mockResolvedValueOnce({ data: { order_no: orderNo, status }, error: null })
      const response = await handlePaymentWebhook(channel, webhook(notice), deps)
      expect(response.status).toBe(200)
      if (channel === "wechat_pay") {
        expect(await response.json()).toEqual({ code: "SUCCESS", message: "成功" })
      } else {
        expect(response.headers.get("Content-Type")).toContain("text/plain")
        expect(await response.text()).toBe("success")
      }
    }
    expect(deps.fulfill).toHaveBeenCalledTimes(3)
    expect(deps.fulfill).toHaveBeenCalledWith(expectedArgs(channel, "webhook"))
    expect(deps.readOrder).not.toHaveBeenCalled()
    const invalid = webhook({ ...notice, body: notice.body + "x" })
    expect((await handlePaymentWebhook(channel, invalid, deps)).status).toBe(401)
    expect(deps.fulfill).toHaveBeenCalledTimes(3)
  })
  it.each(["MB201", "MB202", "MB203", "P0002", "08006"])("logs %s and requests a retry", async code => {
    const deps = dependencies()
    deps.fulfill.mockResolvedValueOnce({ data: null, error: { code } })
    const response = await handlePaymentWebhook("alipay", webhook(await aliNotice()), deps)
    expect(response.status).toBe(code === "08006" ? 500 : 409)
    expect(deps.log).toHaveBeenCalledWith("membership_fulfillment_failed", expect.objectContaining({ code, order_no: orderNo, channel: "alipay" }))
    expect(await response.text()).not.toContain("success")
  })
  it("does not acknowledge an empty RPC result or network error", async () => {
    const deps = dependencies()
    deps.fulfill.mockResolvedValueOnce({ data: null, error: null }).mockRejectedValueOnce(new Error("network"))
    for (let i = 0; i < 2; i++) {
      expect((await handlePaymentWebhook("wechat_pay", webhook(await wxNotice()), deps)).status).toBe(500)
    }
  })
})

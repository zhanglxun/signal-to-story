import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AppProviders } from "@/app/providers"
import type { ReaderAuthContextValue } from "@/features/auth/reader-auth-context"
import { MembershipError } from "@/features/membership/contracts"
import {
  setMembershipServiceForTests,
  type MembershipService,
} from "@/features/membership/service"
import { MembershipPage } from "@/reader/membership-page"

import {
  at,
  fakeMembership,
  inDays,
  makeAuth,
  order,
  planRow,
  reader,
  snapshot,
  testQueryClient,
} from "./membership-fake"

afterEach(() => {
  setMembershipServiceForTests(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function renderMembership({
  live = true,
  auth = makeAuth({ user: reader }),
  service = fakeMembership(),
}: {
  live?: boolean
  auth?: ReaderAuthContextValue
  service?: ReturnType<typeof fakeMembership>
} = {}) {
  setMembershipServiceForTests(service)
  render(
    <MemoryRouter
      initialEntries={["/browse/%E4%BC%9A%E5%91%98%E4%B8%AD%E5%BF%83"]}
    >
      <AppProviders auth={auth} client={testQueryClient()}>
        <MembershipPage live={live} />
      </AppProviders>
    </MemoryRouter>,
  )
  return service
}

const tiers = () => screen.getByRole("region", { name: "会员档位" })

const quarterly = planRow("monthly", {
  plan_key: "quarterly",
  name: "星火季度会员",
  tagline: "按季开通",
  badge: "新档位",
  amount_cents: 7900,
  duration_days: 90,
  billing_label: "",
  benefits: ["包含月度会员全部权益", "季度答疑（筹备中）"],
  entitlements: { ask_daily_limit: "60 次 / 天（筹备中）" },
  sort_order: 25,
})

const fourTiers = () =>
  fakeMembership({
    fetchPublicMembershipPlans: vi.fn(async () => [
      planRow("free"),
      planRow("monthly"),
      quarterly,
      planRow("annual"),
    ]),
  })

async function openAnnual(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "开通星火年度会员" }),
  )
  return screen.findByRole("dialog")
}

describe("MembershipPage", () => {
  it("shows names, prices, copy and order as membership_plans says", async () => {
    renderMembership({
      service: fakeMembership({
        fetchPublicMembershipPlans: vi.fn(async () => [
          planRow("monthly", {
            name: "月付",
            amount_cents: 3900,
            duration_days: 31,
          }),
          planRow("annual", {
            name: "年付",
            badge: "限时",
            amount_cents: 36000,
            duration_days: 366,
            entitlements: {
              equivalent_monthly: "折合 ¥30 / 月",
              renewal_note: "到期不扣款",
            },
          }),
        ]),
      }),
    })

    expect(await within(tiers()).findByText("¥39")).toBeVisible()
    expect(within(tiers()).getByText("¥360")).toBeVisible()
    expect(within(tiers()).getByText("限时")).toBeVisible()
    expect(within(tiers()).getByText(/有效期 31 天/)).toBeVisible()
    expect(
      within(tiers()).getByText("有效期 366 天 · 折合 ¥30 / 月 · 到期不扣款"),
    ).toBeVisible()
    // Only what the database returns: no free tier was configured here.
    expect(within(tiers()).queryByText("免费读者")).toBeNull()
    expect(within(tiers()).queryByText("¥269")).toBeNull()
  })

  it("renders a fourth tier and adds its comparison column", async () => {
    renderMembership({ service: fourTiers() })

    expect(await within(tiers()).findByText("¥79")).toBeVisible()
    for (const name of [
      "免费读者",
      "星火月度会员",
      "星火季度会员",
      "星火年度会员",
    ])
      expect(within(tiers()).getByText(name)).toBeVisible()
    expect(within(tiers()).getByText("¥0")).toBeVisible()
    expect(within(tiers()).getByText("/ 季")).toBeVisible()
    expect(within(tiers()).getByText("按季开通")).toBeVisible()
    expect(within(tiers()).getByText("新档位")).toBeVisible()
    expect(within(tiers()).getByText("季度答疑（筹备中）")).toBeVisible()

    const table = screen.getByRole("table")
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      "权益项",
      "免费读者",
      "星火月度会员",
      "星火季度会员",
      "星火年度会员",
    ])
    const cells = (item: string) =>
      within(within(table).getByRole("cell", { name: item }).closest("tr")!)
        .getAllByRole("cell")
        .slice(1)
        .map((cell) => cell.textContent)
    expect(cells("问星火 AI 问答额度（筹备中）")[2]).toBe(
      "60 次 / 天（筹备中）",
    )
    expect(cells("教程课程权益")[2]).toBe("—")
    expect(cells("公开日报、周报与资讯")).toEqual(Array(4).fill("全部免费"))
  })

  it("orders a configured tier and follows it until paid", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    let paid = false
    const expires = inDays(90)
    const pending = order({
      plan_key: "quarterly",
      plan_name: "星火季度会员",
      amount_cents: 7900,
      duration_days: 90,
    })
    const service = fourTiers()
    service.createMembershipOrder.mockResolvedValue({
      order: pending,
      server_now: at(0),
    })
    service.fetchOwnOrder.mockImplementation(async () =>
      paid ? { ...pending, status: "paid", period_ends_at: expires } : pending,
    )
    renderMembership({ service })

    await user.click(
      await screen.findByRole("button", { name: "开通星火季度会员" }),
    )
    const sheet = await screen.findByRole("dialog")
    expect(await within(sheet).findByText("微信支付收款码占位")).toBeVisible()
    expect(within(sheet).getByText("订阅星火季度会员")).toBeVisible()
    expect(within(sheet).getByText("¥79")).toBeVisible()
    expect(within(sheet).getByText("90 天（手动续费）")).toBeVisible()
    expect(service.createMembershipOrder).toHaveBeenCalledWith(
      "quarterly",
      "wechat_pay",
      expect.stringMatching(/^[0-9a-f]{32}$/),
    )

    paid = true
    await act(() => vi.advanceTimersByTimeAsync(4100))
    expect(await within(sheet).findByText("已开通")).toBeVisible()
  })

  it("resumes a pending order whose plan is no longer on sale", async () => {
    const user = userEvent.setup()
    const pending = order({ plan_key: "retired", plan_name: "停售档位" })
    const service = renderMembership({
      service: fakeMembership({
        listOwnOrders: vi.fn(async () => [pending]),
        fetchOwnOrder: vi.fn(async () => pending),
      }),
    })

    await user.click(await screen.findByRole("button", { name: "继续处理" }))
    const sheet = await screen.findByRole("dialog")
    expect(await within(sheet).findByText("微信支付收款码占位")).toBeVisible()
    expect(within(sheet).getByText("订阅停售档位")).toBeVisible()
    expect(service.createMembershipOrder).not.toHaveBeenCalled()
  })

  it.each([
    [false, "当前基础方案"],
    [true, "免费读者"],
  ])("disables the free tier for a member: %s", async (is_active, label) => {
    renderMembership({
      service: fakeMembership({
        ensureReaderAccount: vi.fn(async () =>
          snapshot(is_active ? { is_active, expires_at: inDays(20) } : {}),
        ),
      }),
    })
    expect(await screen.findByRole("button", { name: label })).toBeDisabled()
  })

  it("says so when nothing is on sale", async () => {
    renderMembership({
      service: fakeMembership({
        fetchPublicMembershipPlans: vi.fn(async () => []),
      }),
    })
    expect(await screen.findByText("暂无可开通的会员方案。")).toBeVisible()
    expect(screen.queryByRole("table")).toBeNull()
  })

  it("keeps reference prices but disables buying when plans cannot be read", async () => {
    renderMembership({
      service: fakeMembership({
        fetchPublicMembershipPlans: vi.fn(async () => {
          throw new Error("offline")
        }),
      }),
    })

    expect(
      await screen.findByText(/价格读取失败，以下为参考价格/),
    ).toBeVisible()
    expect(within(tiers()).getByText("¥269")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "开通星火年度会员" }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "开通星火月度会员" }),
    ).toBeDisabled()
    expect(screen.getByRole("button", { name: "重新读取价格" })).toBeVisible()
  })

  it("states the payee, the invoice policy and unfinished benefits honestly", async () => {
    renderMembership({ auth: makeAuth() })
    await screen.findByRole("table")

    expect(screen.getByText("暂不支持开票，后续开放后另行通知。")).toBeVisible()
    expect(screen.queryByText(/可以开具发票或进行/)).toBeNull()
    expect(
      screen.getByText("会员专属深度解读与工程复盘长文（筹备中）"),
    ).toBeVisible()
    expect(screen.getAllByText("全文阅读（筹备中）")).toHaveLength(2)
    expect(screen.getByRole("heading", { name: "订阅流程" })).toBeVisible()
    expect(screen.getByRole("heading", { name: "权益对比" })).toBeVisible()
  })

  it("sends signed-out readers to sign in before buying or redeeming", async () => {
    const service = renderMembership({ auth: makeAuth() })
    const login =
      "/account?redirect=%2Fbrowse%2F%25E4%25BC%259A%25E5%2591%2598%25E4%25B8%25AD%25E5%25BF%2583"

    expect(
      await screen.findByRole("link", { name: "开通星火年度会员" }),
    ).toHaveAttribute("href", login)
    expect(screen.getByRole("link", { name: "登录后兑换" })).toHaveAttribute(
      "href",
      login,
    )
    expect(service.ensureReaderAccount).not.toHaveBeenCalled()
    expect(service.listOwnOrders).not.toHaveBeenCalled()
  })

  it("offers renewal to an active member", async () => {
    renderMembership({
      service: fakeMembership({
        ensureReaderAccount: vi.fn(async () =>
          snapshot({
            is_active: true,
            plan_key: "monthly",
            plan_name: "星火月度会员",
            expires_at: inDays(20),
          }),
        ),
      }),
    })

    expect(
      await screen.findAllByRole("button", { name: "续费 / 延长" }),
    ).toHaveLength(2)
    expect(screen.getByText("新时长将从当前到期日往后叠加。")).toBeVisible()
    expect(screen.getByText("当前方案：星火月度会员")).toBeVisible()
  })

  it("redeems a code and refreshes membership and orders", async () => {
    const user = userEvent.setup()
    const redeemed = snapshot({
      is_active: true,
      plan_key: "annual",
      plan_name: "星火年度会员",
      expires_at: inDays(365),
    })
    let done = false
    const service = renderMembership({
      service: fakeMembership({
        ensureReaderAccount: vi.fn(async () => (done ? redeemed : snapshot())),
        redeemMembershipCode: vi.fn(async () => {
          done = true
          return {
            order: order({ status: "paid", channel: "redemption_code" }),
            membership: redeemed,
          }
        }),
      }),
    })

    await user.type(await screen.findByLabelText("激活码"), "abcd-efgh")
    await user.click(screen.getByRole("button", { name: "兑换" }))

    expect(await screen.findByText("兑换成功")).toBeVisible()
    expect(service.redeemMembershipCode).toHaveBeenCalledWith("abcd-efgh")
    expect(screen.getByText("当前方案：星火年度会员")).toBeInTheDocument()
    await waitFor(() =>
      expect(service.listOwnOrders.mock.calls.length).toBeGreaterThan(1),
    )
  })

  it.each([
    ["MB101", "激活码无效，请核对后重试"],
    ["MB102", "该激活码已停用"],
    ["MB103", "该激活码已过期"],
    ["MB104", "该激活码已被使用"],
    ["MB105", "你已使用过这个激活码"],
  ])("explains redemption error %s", async (code, message) => {
    const user = userEvent.setup()
    const service = renderMembership({
      service: fakeMembership({
        redeemMembershipCode: vi.fn(async () => {
          throw new MembershipError(code, message)
        }),
      }),
    })

    await user.type(await screen.findByLabelText("激活码"), "CODE")
    await waitFor(() =>
      expect(service.ensureReaderAccount).toHaveBeenCalledTimes(1),
    )
    await user.click(screen.getByRole("button", { name: "兑换" }))

    expect(await screen.findByText(message)).toBeVisible()
    // Only "already used by you" means the page may be behind the database.
    await waitFor(() =>
      expect(service.ensureReaderAccount).toHaveBeenCalledTimes(
        code === "MB105" ? 2 : 1,
      ),
    )
  })

  it("creates a real order and shows the placeholder only while payment is not configured", async () => {
    const user = userEvent.setup()
    const service = renderMembership()
    const sheet = await openAnnual(user)

    expect(await within(sheet).findByText("微信支付收款码占位")).toBeVisible()
    expect(within(sheet).getByText(order().order_no)).toBeVisible()
    expect(within(sheet).getByText("收款主体：速睿森视")).toBeVisible()
    expect(within(sheet).getByText(/请勿付款/)).toBeVisible()
    expect(within(sheet).getByRole("timer").textContent).toMatch(/^1[45]:\d\d$/)
    expect(service.createMembershipOrder).toHaveBeenCalledTimes(1)
    expect(service.createMembershipOrder).toHaveBeenCalledWith(
      "annual",
      "wechat_pay",
      expect.stringMatching(/^[0-9a-f]{32}$/),
    )
    expect(service.initiateMembershipPayment).toHaveBeenCalledWith(
      "o-1",
      "create",
    )

    await user.click(within(sheet).getByRole("button", { name: "支付宝" }))
    await waitFor(() =>
      expect(service.createMembershipOrder).toHaveBeenLastCalledWith(
        "annual",
        "alipay",
        expect.any(String),
      ),
    )
    const [first, second] = service.createMembershipOrder.mock
      .calls as unknown as string[][]
    expect(second[2]).not.toBe(first[2])
  })

  it("shows a retry, never the placeholder, when the payment service fails", async () => {
    const user = userEvent.setup()
    const service = renderMembership({
      service: fakeMembership({
        initiateMembershipPayment: vi.fn(async () => {
          throw new MembershipError("PAYMENT", "支付服务暂时不可用")
        }),
      }),
    })
    const sheet = await openAnnual(user)

    expect(await within(sheet).findByText("支付服务暂时不可用")).toBeVisible()
    expect(within(sheet).queryByText(/收款码占位/)).toBeNull()
    await user.click(within(sheet).getByRole("button", { name: "重试" }))
    await waitFor(() =>
      expect(service.initiateMembershipPayment).toHaveBeenCalledTimes(2),
    )
  })

  it("shows the provider content and syncs on request", async () => {
    const user = userEvent.setup()
    const service = renderMembership({
      service: fakeMembership({
        initiateMembershipPayment: vi.fn(async () => ({
          configured: true as const,
          qrContent: "weixin://wxpay/bizpayurl?pr=abc",
          paid: false,
        })),
      }),
    })
    const sheet = await openAnnual(user)

    expect(await within(sheet).findByTestId("payment-qr")).toHaveTextContent(
      "weixin://wxpay/bizpayurl?pr=abc",
    )
    expect(within(sheet).queryByText(/请勿付款/)).toBeNull()
    await user.click(
      within(sheet).getByRole("button", { name: "我已完成支付，刷新状态" }),
    )
    await waitFor(() =>
      expect(service.initiateMembershipPayment).toHaveBeenLastCalledWith(
        "o-1",
        "sync",
      ),
    )
  })

  it("polls every 4 seconds and on focus, and shows the activation once paid", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    let paid = false
    const expires = inDays(365)
    const service = renderMembership({
      service: fakeMembership({
        fetchOwnOrder: vi.fn(async () =>
          paid ? order({ status: "paid", period_ends_at: expires }) : order(),
        ),
        ensureReaderAccount: vi.fn(async () =>
          paid
            ? snapshot({
                is_active: true,
                plan_key: "annual",
                plan_name: "星火年度会员",
                expires_at: expires,
              })
            : snapshot(),
        ),
      }),
    })
    const sheet = await openAnnual(user)
    await within(sheet).findByText("微信支付收款码占位")

    const before = service.fetchOwnOrder.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(4100))
    expect(service.fetchOwnOrder.mock.calls.length).toBeGreaterThan(before)

    const polled = service.fetchOwnOrder.mock.calls.length
    act(() => void window.dispatchEvent(new Event("focus")))
    await waitFor(() =>
      expect(service.fetchOwnOrder.mock.calls.length).toBeGreaterThan(polled),
    )
    expect(service.fetchOwnOrder).toHaveBeenLastCalledWith("u-1", "o-1")

    paid = true
    await act(() => vi.advanceTimersByTimeAsync(4100))
    expect(await within(sheet).findByText("已开通")).toBeVisible()
    expect(within(sheet).getByText(/有效期至/)).toHaveTextContent(
      new Date(expires).toLocaleDateString("zh-CN"),
    )
    await waitFor(() =>
      expect(service.ensureReaderAccount.mock.calls.length).toBeGreaterThan(1),
    )

    const settled = service.fetchOwnOrder.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(9000))
    act(() => void window.dispatchEvent(new Event("focus")))
    expect(service.fetchOwnOrder).toHaveBeenCalledTimes(settled)
  })

  it("uses the server clock, stops polling on timeout and can cancel or reorder", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // The database is an hour ahead of this browser and the order has 10 seconds left.
    const serverNow = at(3_600_000)
    const expiring = order({ expires_at: at(3_610_000) })
    const service = renderMembership({
      service: fakeMembership({
        createMembershipOrder: vi.fn(async () => ({
          order: expiring,
          server_now: serverNow,
        })),
        fetchOwnOrder: vi.fn(async () => expiring),
        cancelMembershipOrder: vi.fn(async () => ({
          order: { ...expiring, status: "expired" as const },
          server_now: serverNow,
        })),
      }),
    })
    const sheet = await openAnnual(user)
    expect((await within(sheet).findByRole("timer")).textContent).toMatch(
      /^00:(0\d|10)$/,
    )

    await act(() => vi.advanceTimersByTimeAsync(12_000))
    expect(within(sheet).getByText(/订单已超时，可重新下单/)).toBeVisible()
    expect(within(sheet).queryByText(/收款码占位/)).toBeNull()
    const stopped = service.fetchOwnOrder.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(12_000))
    act(() => void window.dispatchEvent(new Event("focus")))
    expect(service.fetchOwnOrder).toHaveBeenCalledTimes(stopped)

    await user.click(within(sheet).getByRole("button", { name: "取消订单" }))
    expect(service.cancelMembershipOrder).toHaveBeenCalledWith("o-1")
    await waitFor(() =>
      expect(
        within(sheet).queryByRole("button", { name: "取消订单" }),
      ).toBeNull(),
    )
    await user.click(within(sheet).getByRole("button", { name: "重新下单" }))
    await waitFor(() =>
      expect(service.createMembershipOrder).toHaveBeenCalledTimes(2),
    )
  })

  it("refreshes the order when the server already counts it as paid", async () => {
    const user = userEvent.setup()
    let asked = false
    renderMembership({
      service: fakeMembership({
        initiateMembershipPayment: vi.fn(async () => {
          asked = true
          return { configured: true as const, qrContent: null, paid: true }
        }),
        fetchOwnOrder: vi.fn(async () =>
          asked
            ? order({ status: "paid", period_ends_at: inDays(365) })
            : order(),
        ),
      }),
    })
    const sheet = await openAnnual(user)

    expect(await within(sheet).findByText("已开通")).toBeVisible()
    expect(within(sheet).queryByText(/未返回收款二维码/)).toBeNull()
  })

  it("resumes an unexpired pending order without creating another", async () => {
    const user = userEvent.setup()
    const pending = order({ id: "o-9", channel: "alipay" })
    const service = renderMembership({
      service: fakeMembership({
        listOwnOrders: vi.fn(async () => [pending]),
        fetchOwnOrder: vi.fn(async () => pending),
      }),
    })

    await user.click(await screen.findByRole("button", { name: "继续处理" }))
    const sheet = await screen.findByRole("dialog")

    expect(await within(sheet).findByText("支付宝收款码占位")).toBeVisible()
    expect(service.createMembershipOrder).not.toHaveBeenCalled()
    expect(service.initiateMembershipPayment).toHaveBeenCalledWith(
      "o-9",
      "create",
    )
  })

  it("does not offer to resume an order that has already expired", async () => {
    const service = renderMembership({
      service: fakeMembership({
        listOwnOrders: vi.fn(async () => [order({ expires_at: at(-1000) })]),
      }),
    })
    await waitFor(() => expect(service.listOwnOrders).toHaveBeenCalled())
    expect(screen.queryByRole("button", { name: "继续处理" })).toBeNull()
  })

  it("stays offline in demo mode, including the SPARK code", async () => {
    const user = userEvent.setup()
    const request = vi.spyOn(globalThis, "fetch")
    const service = renderMembership({ live: false, auth: makeAuth() })

    await user.type(screen.getByLabelText("激活码"), "SPARK")
    await user.click(screen.getByRole("button", { name: "兑换" }))
    expect(screen.getByText(/兑换成功（离线演示）/)).toBeVisible()

    await user.click(screen.getByRole("button", { name: "开通星火月度会员" }))
    expect(await screen.findByText("微信支付收款码占位")).toBeVisible()
    expect(screen.getByText(/收款主体：速睿森视/)).toBeVisible()

    for (const method of Object.values(service satisfies MembershipService))
      expect(method).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
  })
})

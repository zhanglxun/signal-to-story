import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AppProviders } from "@/app/providers"
import { sanitizeRedirectPath } from "@/features/auth/reader-auth-context"
import { getReaderAuthErrorMessage } from "@/features/auth/reader-auth-errors"
import { AccountPage } from "@/reader/account-page"
import { ReaderShell } from "@/reader/shell"
import { MembershipError } from "@/features/membership/contracts"
import { setMembershipServiceForTests } from "@/features/membership/service"

import {
  at,
  fakeMembership,
  inDays,
  makeAuth,
  order,
  reader,
  snapshot,
  testQueryClient,
} from "./membership-fake"

afterEach(() => {
  setMembershipServiceForTests(null)
  vi.restoreAllMocks()
})

function openAccount(
  service = fakeMembership(),
  auth = makeAuth({ user: reader }),
) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
  setMembershipServiceForTests(service)
  render(
    <MemoryRouter initialEntries={["/account"]}>
      <AppProviders auth={auth} client={testQueryClient()}>
        <ReaderShell page="个人中心" live>
          <AccountPage />
        </ReaderShell>
      </AppProviders>
    </MemoryRouter>,
  )
  return { service, auth, user: userEvent.setup() }
}

describe("reader auth helpers", () => {
  it("sanitizes redirect paths to prevent open redirects", () => {
    expect(sanitizeRedirectPath("/content/foo?a=1")).toBe("/content/foo?a=1")
    expect(sanitizeRedirectPath("//evil.com")).toBe("/account")
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/account")
    expect(sanitizeRedirectPath("/\\evil")).toBe("/account")
    expect(sanitizeRedirectPath("", "/home")).toBe("/home")
  })

  it("maps Supabase auth errors to helpful Chinese messages", () => {
    expect(
      getReaderAuthErrorMessage({ code: "signup_disabled" }, "fallback"),
    ).toContain("Authentication → Providers")
    expect(getReaderAuthErrorMessage({ code: "otp_expired" }, "fallback")).toBe(
      "验证码无效或已过期，请重新发送。",
    )
    expect(getReaderAuthErrorMessage({ status: 429 }, "fallback")).toBe(
      "发送过于频繁，请稍后再试。",
    )
  })
})

describe("AccountPage Email OTP flow", () => {
  it("sends an OTP code and verifies a 6-digit token", async () => {
    const auth = makeAuth()
    const user = userEvent.setup()

    vi.spyOn(window, "scrollTo").mockImplementation(() => {})
    render(
      <MemoryRouter initialEntries={["/account"]}>
        <AppProviders auth={auth}>
          <Routes>
            <Route path="/account" element={<AccountPage />} />
          </Routes>
        </AppProviders>
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText("邮箱地址"), "reader@example.com")
    await user.click(screen.getByRole("button", { name: "发送登录验证码" }))

    await waitFor(() =>
      expect(auth.sendEmailOtp).toHaveBeenCalledWith(
        "reader@example.com",
        "/account",
      ),
    )

    const otpInput = await screen.findByLabelText("6 位数字验证码")
    await user.type(otpInput, "123456")
    await user.click(screen.getByRole("button", { name: "验证并登录" }))

    await waitFor(() =>
      expect(auth.verifyEmailOtp).toHaveBeenCalledWith(
        "reader@example.com",
        "123456",
      ),
    )
  })
})

describe("signed-in account", () => {
  it("creates the reader account and saves the nickname through it", async () => {
    const { service, auth, user } = openAccount()

    expect(await screen.findAllByText("免费读者")).not.toHaveLength(0)
    expect(service.ensureReaderAccount).toHaveBeenCalledWith()

    const nicknameInput = screen.getByLabelText("读者昵称")
    await waitFor(() => expect(nicknameInput).toHaveValue("星火读者"))
    await user.clear(nicknameInput)
    await user.type(nicknameInput, "阿明")
    await user.click(screen.getByRole("button", { name: "保存昵称" }))

    await waitFor(() =>
      expect(service.ensureReaderAccount).toHaveBeenLastCalledWith("阿明"),
    )
    expect(await screen.findByText("昵称已保存。")).toBeVisible()

    // The lower-left account button shows the saved nickname and real tier.
    await user.click(screen.getByRole("button", { name: /阿明\s*免费读者/ }))
    const signOutButtons = await screen.findAllByRole("button", {
      name: "退出登录",
    })
    await user.click(signOutButtons[signOutButtons.length - 1])
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled())
  })

  it("stays signed in when account sync fails and can retry", async () => {
    let fail = true
    const { user } = openAccount(
      fakeMembership({
        ensureReaderAccount: vi.fn(async () => {
          if (fail) throw new MembershipError("", "请求失败，请稍后重试。")
          return snapshot()
        }),
      }),
    )

    expect(await screen.findByText("账号同步失败")).toBeVisible()
    expect(screen.getByText("身份待同步")).toBeVisible()
    expect(screen.getByRole("button", { name: "退出登录" })).toBeVisible()
    expect(screen.queryByText(/邮箱验证码登录 \/ 注册/)).toBeNull()

    fail = false
    await user.click(screen.getByRole("button", { name: "重试同步账号" }))
    await waitFor(() => expect(screen.queryByText("账号同步失败")).toBeNull())
    expect(await screen.findAllByText("免费读者")).not.toHaveLength(0)
  })

  it.each([
    ["monthly", "星火月度会员", 3, true],
    ["annual", "星火年度会员", 200, false],
  ] as const)(
    "shows the %s tier, remaining days and a reminder only near expiry",
    async (plan_key, plan_name, days, reminds) => {
      openAccount(
        fakeMembership({
          // The database clock is two days ahead of this browser.
          ensureReaderAccount: vi.fn(async () =>
            snapshot({
              is_active: true,
              plan_key,
              plan_name,
              // Half a day inside the last day, so rounding up gives `days`.
              expires_at: inDays(days + 1.5),
              server_now: inDays(2),
            }),
          ),
        }),
      )

      expect(
        await screen.findByText(new RegExp(`剩余 ${days} 天`)),
      ).toBeVisible()
      expect(screen.getAllByText(plan_name)).toHaveLength(2)
      expect(Boolean(screen.queryByText("会员即将到期"))).toBe(reminds)
      if (reminds)
        expect(
          screen.getByRole("link", { name: /去会员中心续费/ }),
        ).toHaveAttribute(
          "href",
          "/browse/%E4%BC%9A%E5%91%98%E4%B8%AD%E5%BF%83",
        )
    },
  )

  it("names a configured tier from the database, whatever its key", async () => {
    openAccount(
      fakeMembership({
        ensureReaderAccount: vi.fn(async () =>
          snapshot({
            is_active: true,
            plan_key: "quarterly",
            plan_name: "星火季度会员",
            expires_at: inDays(79.5),
          }),
        ),
      }),
    )
    expect(await screen.findByText(/剩余 80 天/)).toBeVisible()
    // Account card badge and the lower-left account button.
    expect(screen.getAllByText("星火季度会员")).toHaveLength(2)
  })

  it("lists recent orders and redemptions with honest statuses", async () => {
    const { service } = openAccount(
      fakeMembership({
        listOwnOrders: vi.fn(async () => [
          order({ id: "1", expires_at: at(-1000) }),
          order({
            id: "2",
            channel: "redemption_code",
            status: "paid",
            amount_cents: 0,
            period_starts_at: inDays(0),
            period_ends_at: inDays(30),
          }),
          order({
            id: "3",
            channel: "manual",
            status: "refunded",
            amount_cents: 0,
          }),
          order({ id: "4", channel: "alipay", status: "refunded" }),
        ]),
      }),
    )

    const list = await screen.findByRole("list", { name: "订单记录" })
    const rows = within(list).getAllByRole("listitem")
    expect(rows[0]).toHaveTextContent("¥269")
    expect(rows[0]).toHaveTextContent("微信支付")
    expect(rows[0]).toHaveTextContent("已过期")
    expect(rows[1]).toHaveTextContent("激活码兑换")
    expect(rows[1]).toHaveTextContent("生效周期")
    expect(rows[2]).toHaveTextContent("人工开通")
    expect(rows[2]).toHaveTextContent("已撤销")
    expect(rows[3]).toHaveTextContent("支付宝")
    expect(rows[3]).toHaveTextContent("已退款")
    expect(service.listOwnOrders).toHaveBeenCalledWith("u-1", 10)
  })
})

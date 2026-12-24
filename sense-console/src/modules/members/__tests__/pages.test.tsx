import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { TooltipProvider } from "@/components/ui/tooltip"
import { OrganizationAccountsPage } from "@/pages/organization-accounts-page"
import { MembershipPlansPage } from "../membership-plans-page"
import { MemberOrdersPage } from "../member-orders-page"
import { RedemptionCodesPage } from "../redemption-codes-page"

const svc = vi.hoisted(() => ({
  listOrganizationAccounts: vi.fn(),
  listMembershipOrders: vi.fn(),
  listRedemptionCodes: vi.fn(),
  listMembershipPlans: vi.fn(),
  listRevocableOrders: vi.fn(),
  listCodeBatches: vi.fn(),
  listUnusedBatchCodes: vi.fn(),
  adminGrantMembership: vi.fn(),
  adminRevokeMembership: vi.fn(),
  adminConfirmMembershipOrder: vi.fn(),
  adminCloseMembershipOrder: vi.fn(),
  adminUpsertMembershipPlan: vi.fn(),
  adminDeleteMembershipPlan: vi.fn(),
  adminCreateRedemptionCodes: vi.fn(),
  adminDisableRedemptionCodes: vi.fn(),
}))
const orgSvc = vi.hoisted(() => ({
  getOrganizationAccountsWorkspace: vi.fn(),
  createOrganizationAccount: vi.fn(),
}))
const mocks = vi.hoisted(() => ({ workspace: vi.fn(), success: vi.fn(), writeText: vi.fn() }))
vi.mock("../service", () => svc)
vi.mock("@/services/organization-service", () => orgSvc)
vi.mock("@/services/content-workspace-service", () => ({ getContentWorkspace: mocks.workspace }))
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: vi.fn(), info: vi.fn() } }))

const organization = { id: "org", name: "星火工厂", slug: "spark-factory", domain: "susense.cn" }
const roles = [
  {
    key: "owner",
    name: "所有者",
    description: "",
    permissions: ["account.manage", "organization.manage", "content.view"],
    assignmentPermission: "organization.manage",
    isSystem: true,
    isAssignable: false,
    sortOrder: 10,
  },
  {
    key: "admin",
    name: "管理员",
    description: "",
    permissions: ["account.manage", "content.view"],
    assignmentPermission: "organization.manage",
    isSystem: true,
    isAssignable: true,
    sortOrder: 20,
  },
  {
    key: "member",
    name: "编辑",
    description: "",
    permissions: ["content.view"],
    assignmentPermission: "account.manage",
    isSystem: true,
    isAssignable: true,
    sortOrder: 30,
  },
  {
    key: "reader",
    name: "读者",
    description: "",
    permissions: ["site.read"],
    assignmentPermission: "account.manage",
    isSystem: true,
    isAssignable: false,
    sortOrder: 50,
  },
]
const past = "2025-01-01T00:00:00Z"
const future = "2100-01-01T00:00:00Z"
const ownerAccount = {
  organization_id: "org",
  user_id: "u-owner",
  role: "owner",
  created_at: past,
  last_seen_at: past,
  membership_expires_at: null,
  profiles: { display_name: "主理人", email: "owner@example.com", status: "active" as const },
  current_orders: [],
}
const staffAccount = {
  organization_id: "org",
  user_id: "u-staff",
  role: "member",
  created_at: past,
  last_seen_at: past,
  membership_expires_at: null,
  profiles: { display_name: "编辑小王", email: "editor@example.com", status: "active" as const },
  current_orders: [],
}
const readerAccount = {
  organization_id: "org",
  user_id: "u1",
  role: "reader",
  created_at: past,
  last_seen_at: past,
  membership_expires_at: future,
  profiles: { display_name: "小明", email: "ming@example.com", status: "active" as const },
  current_orders: [{ plan_name: "星火月度会员" }],
}
const freePlan = {
  organization_id: "org",
  plan_key: "free",
  name: "免费读者",
  tagline: "注册即享基础内容",
  badge: "基础方案",
  amount_cents: 0,
  duration_days: null,
  billing_label: "/ 永久",
  benefits: ["浏览公开日报"],
  entitlements: { renewal_note: "无需付费" },
  sort_order: 10,
  is_highlighted: false,
  is_active: true,
  updated_at: past,
}
const monthlyPlan = {
  organization_id: "org",
  plan_key: "monthly",
  name: "星火月度会员",
  tagline: "按月灵活开通",
  badge: "",
  amount_cents: 2900,
  duration_days: 30,
  billing_label: "/ 月",
  benefits: ["包含免费权益", "深度复盘"],
  entitlements: { renewal_note: "手动续费", ask_daily_limit: "30 次 / 天" },
  sort_order: 20,
  is_highlighted: false,
  is_active: true,
  updated_at: past,
}
const quarterlyPlan = {
  organization_id: "org",
  plan_key: "quarterly",
  name: "星火季度会员",
  tagline: "按季陪伴",
  badge: "尝鲜",
  amount_cents: 7900,
  duration_days: 90,
  billing_label: "/ 季",
  benefits: ["季度特供复盘"],
  entitlements: { ask_daily_limit: "30 次 / 天" },
  sort_order: 25,
  is_highlighted: true,
  is_active: true,
  updated_at: past,
}
const order = {
  id: "o1",
  reader: { display_name: "小明", email: "ming@example.com" },
  order_no: "S01",
  channel: "alipay",
  status: "pending",
  plan_name: "星火月度会员",
  amount_cents: 2900,
  created_at: past,
  expires_at: future,
}
const paid = {
  ...order,
  id: "o2",
  order_no: "S02",
  status: "paid",
  paid_at: past,
  period_starts_at: past,
  period_ends_at: future,
}
const code = {
  id: "c1",
  code: "ABCDEFGHJKMNPQRS",
  batch_id: "batch1",
  batch_name: "冬季",
  plan_key: "quarterly",
  duration_days: 90,
  redeemed_count: 0,
  max_redemptions: 1,
  starts_at: past,
}
const codes = [code, { ...code, id: "c2", code: "1234567890123456" }]
const full = "ABCD-EFGH-JKMN-PQRS\n1234-5678-9012-3456"

function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation(mocks.writeText)
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/system/accounts" element={<OrganizationAccountsPage />} />
            <Route path="/readers/plans" element={<MembershipPlansPage />} />
            <Route path="/readers/orders" element={<MemberOrdersPage />} />
            <Route path="/readers/codes" element={<RedemptionCodesPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
  return user
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
async function choose(user: ReturnType<typeof userEvent.setup>, name: string, option: string) {
  await user.click(await screen.findByRole("combobox", { name }))
  await user.click(await screen.findByRole("option", { name: option }))
}
const button = (name: string) => screen.findByRole("button", { name })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.workspace.mockResolvedValue({ organization, canManageAccounts: true, canManageOrganization: false })
  orgSvc.getOrganizationAccountsWorkspace.mockResolvedValue({
    organization,
    roles,
    currentAccount: { id: "u-owner", email: "owner@example.com", displayName: "主理人", role: "owner", status: "active", createdAt: past },
  })
  svc.listOrganizationAccounts.mockResolvedValue({
    rows: [
      ownerAccount,
      staffAccount,
      readerAccount,
      {
        ...readerAccount,
        user_id: "u2",
        profiles: { display_name: "小李", email: "li@example.com", status: "active" },
        membership_expires_at: null,
        current_orders: [],
      },
    ],
    totalCount: 21,
  })
  svc.listMembershipPlans.mockResolvedValue({
    rows: [freePlan, monthlyPlan, quarterlyPlan],
    totalCount: 3,
  })
  svc.listMembershipOrders.mockResolvedValue({
    rows: [
      order,
      paid,
      { ...order, id: "o3", order_no: "S03", expires_at: past },
      { ...order, id: "o4", order_no: "S04", status: "cancelled" },
    ],
    totalCount: 4,
  })
  svc.listRevocableOrders.mockResolvedValue([paid, { ...paid, id: "o5", order_no: "S05", amount_cents: 100 }])
  svc.listRedemptionCodes.mockResolvedValue({ rows: codes, totalCount: 2 })
  svc.listCodeBatches.mockResolvedValue([code])
  svc.listUnusedBatchCodes.mockResolvedValue(codes)
  svc.adminCreateRedemptionCodes.mockResolvedValue(codes)
  svc.adminConfirmMembershipOrder.mockResolvedValue({ order: paid })
  svc.adminRevokeMembership.mockResolvedValue({ revoked_orders: 3, refund_due_cents: 3100 })
  svc.adminUpsertMembershipPlan.mockResolvedValue(quarterlyPlan)
  svc.adminDeleteMembershipPlan.mockResolvedValue(undefined)
})

describe("统一组织与账号（含管理员标识与读者会员操作）", () => {
  it("区分展示管理员、后台成员与读者身份徽章，支持按 ?group=reader 初始化并筛选翻页", async () => {
    const user = mount("/system/accounts?group=reader")
    expect(await screen.findByText("管理员 · 所有者")).toBeVisible()
    expect(screen.getByText("后台 · 编辑")).toBeVisible()
    expect(screen.getAllByText("读者").length).toBeGreaterThanOrEqual(2)
    expect(svc.listOrganizationAccounts).toHaveBeenCalledWith(
      expect.objectContaining({ accountGroup: "reader", includeOrders: true })
    )
    expect(screen.getAllByText("从未开通")).toHaveLength(3)
    expect(screen.getByText("星火月度会员")).toBeVisible()
    expect(screen.getByText(/剩余 .* 天/)).toBeVisible()

    await user.click(screen.getByText("下一页"))
    await waitFor(() =>
      expect(svc.listOrganizationAccounts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    )
    fill("搜索邮箱或昵称", "小明")
    await choose(user, "账号身份", "管理员")
    await choose(user, "会员状态", "7 天内到期")
    await waitFor(() =>
      expect(svc.listOrganizationAccounts).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 1,
          accountGroup: "admin",
          status: "expiring",
          search: "小明",
        })
      )
    )
    await user.click(await screen.findByLabelText("查看订单 ming@example.com"))
    await waitFor(() =>
      expect(svc.listMembershipOrders).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }))
    )
  })

  it("创建后台账号下拉不包含 reader 角色", async () => {
    const user = mount("/system/accounts")
    await user.click(await button("创建账号"))
    const select = await screen.findByLabelText("角色")
    expect(within(select).getByRole("option", { name: "管理员" })).toBeInTheDocument()
    expect(within(select).getByRole("option", { name: "编辑" })).toBeInTheDocument()
    expect(within(select).queryByRole("option", { name: "读者" })).toBeNull()
  })

  it("一次弹窗重试使用同一幂等键，换账号或重新打开时更换，且不含 0 元永久免费档", async () => {
    svc.adminGrantMembership.mockRejectedValueOnce(new Error("请求超时"))
    const user = mount("/system/accounts")
    for (const email of ["ming@example.com", "li@example.com", "li@example.com"]) {
      await user.click(await button("开通 / 延期 " + email))
      await screen.findByLabelText("天数")
      if (email === "ming@example.com") {
        await user.click(await screen.findByRole("combobox", { name: "套餐" }))
        expect(screen.queryByRole("option", { name: "免费读者" })).toBeNull()
        await user.click(await screen.findByRole("option", { name: "星火月度会员" }))
      }
      fill("实收金额（元）", "19.99")
      await user.click(await button("确认开通 / 延期"))
      if (email === "ming@example.com") {
        expect(await screen.findByRole("alert")).toHaveTextContent("请求超时")
        await user.click(await button("确认开通 / 延期"))
      }
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    }
    const calls = svc.adminGrantMembership.mock.calls.map(([args]) => args)
    expect(calls[0]).toMatchObject({
      userId: "u1",
      planKey: "monthly",
      amountCents: 1999,
      days: 30,
      idempotencyKey: expect.any(String),
    })
    expect(calls[1]).toEqual(calls[0])
    expect(calls[2].userId).toBe("u2")
    expect(new Set(calls.map((v) => v.idempotencyKey)).size).toBe(3)
  })

  it("撤销前显示受影响订单和待退金额，要求填写原因", async () => {
    const user = mount("/system/accounts")
    await user.click(await button("撤销会员 ming@example.com"))
    expect(await screen.findByText(/2 笔 · 待退 ¥30.00/)).toBeVisible()
    expect(screen.getByText(/S05/)).toBeVisible()
    fill("撤销原因", "  ")
    expect(await button("确认撤销")).toBeDisabled()
    fill("撤销原因", "  重复购买 ")
    await user.click(await button("确认撤销"))
    await waitFor(() => expect(svc.adminRevokeMembership).toHaveBeenCalledWith("org", "u1", "重复购买"))
    expect(mocks.success).toHaveBeenCalledWith(expect.stringMatching(/3 笔订单，待退 ¥31.00.*人工退款/))
  })

  it("无 account.manage 时仅看后台同事，不显示创建与会员操作", async () => {
    orgSvc.getOrganizationAccountsWorkspace.mockResolvedValue({
      organization,
      roles,
      currentAccount: { id: "u-staff", email: "editor@example.com", displayName: "编辑小王", role: "member", status: "active", createdAt: past },
    })
    svc.listOrganizationAccounts.mockResolvedValue({ rows: [ownerAccount, staffAccount], totalCount: 2 })
    mount("/system/accounts?group=reader")
    expect(await screen.findByText("管理员 · 所有者")).toBeVisible()
    expect(svc.listOrganizationAccounts).toHaveBeenCalledWith(
      expect.objectContaining({ accountGroup: "all", includeOrders: false })
    )
    expect(screen.queryByRole("button", { name: "创建账号" })).toBeNull()
    expect(screen.queryByLabelText("会员状态")).toBeNull()
    expect(screen.queryByText("操作")).toBeNull()
  })
})

describe("会员管理权限与套餐配置", () => {
  it.each(["/readers/plans", "/readers/orders", "/readers/codes"])(
    "无 account.manage 时不发出 %s 数据请求",
    async (path) => {
      mocks.workspace.mockResolvedValue({ organization, canManage: true, canManageAccounts: false })
      mount(path)
      expect(await screen.findByRole("alert")).toHaveTextContent("无权限")
      for (const fn of Object.values(svc)) expect(fn).not.toHaveBeenCalled()
    }
  )

  it("Admin 只读查看套餐与权益，不能新建、编辑或删除", async () => {
    mount("/readers/plans")
    expect(await screen.findByText("免费读者")).toBeVisible()
    expect(screen.getByText("¥0（免费）")).toBeVisible()
    expect(screen.getByText("星火季度会员")).toBeVisible()
    expect(screen.getByText(/仅组织所有者/)).toBeVisible()
    expect(screen.queryByRole("button", { name: "新建套餐" })).toBeNull()
    expect(screen.queryByRole("button", { name: /编辑套餐/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /删除套餐/ })).toBeNull()
  })

  it("Owner 可新建自定义多档套餐、编辑权益清单与对比字段，并删除未引用套餐", async () => {
    mocks.workspace.mockResolvedValue({ organization, canManageAccounts: true, canManageOrganization: true })
    const user = mount("/readers/plans")
    await user.click(await button("新建套餐"))
    fill("套餐标识", "semiannual")
    fill("套餐名称", "半年会员")
    fill("价格（元）", "149")
    await user.click(await button("创建套餐"))
    expect(await screen.findByRole("alert")).toHaveTextContent("付费套餐必须设置有效天数")

    fill("有效天数", "180")
    fill("计费单位文案", "/ 半年")
    await user.click(await button("添加权益项"))
    fill("权益项 1", "半年专属合集")
    fill("问星火问答额度", "50 次 / 天")
    await user.click(await button("创建套餐"))
    await waitFor(() =>
      expect(svc.adminUpsertMembershipPlan).toHaveBeenCalledWith(
        expect.objectContaining({
          organization_id: "org",
          plan_key: "semiannual",
          name: "半年会员",
          amount_cents: 14900,
          duration_days: 180,
          billing_label: "/ 半年",
          benefits: ["半年专属合集"],
          entitlements: { ask_daily_limit: "50 次 / 天" },
          is_active: true,
        })
      )
    )

    await user.click(await button("编辑套餐 免费读者"))
    expect(screen.getByLabelText("套餐标识")).toBeDisabled()
    fill("角标文案", "永久免费")
    await user.click(await button("保存套餐"))
    await waitFor(() =>
      expect(svc.adminUpsertMembershipPlan).toHaveBeenLastCalledWith(
        expect.objectContaining({
          plan_key: "free",
          amount_cents: 0,
          duration_days: null,
          badge: "永久免费",
          entitlements: { renewal_note: "无需付费" },
        })
      )
    )

    await user.click(await button("删除套餐 星火季度会员"))
    const dialog = await screen.findByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "确认删除" }))
    await waitFor(() => expect(svc.adminDeleteMembershipPlan).toHaveBeenCalledWith("org", "quarterly"))
  })

  it("Admin 在订单页不显示套餐与权益入口，Owner 显示链接跳转", async () => {
    const first = mount("/readers/orders")
    expect(await button("标记已收款 S01")).toBeEnabled()
    expect(screen.queryByRole("link", { name: "套餐与权益" })).toBeNull()
    void first
  })

  it("Owner 在订单页看到指向套餐与权益页面的入口", async () => {
    mocks.workspace.mockResolvedValue({ organization, canManageAccounts: true, canManageOrganization: true })
    mount("/readers/orders")
    expect(await screen.findByRole("link", { name: "套餐与权益" })).toHaveAttribute("href", "/readers/plans")
  })
})

describe("会员订单", () => {
  it("可清除 URL 账号筛选，按状态、渠道与订单号查询", async () => {
    const user = mount("/readers/orders?userId=u1")
    await user.click(await button("清除账号筛选"))
    await choose(user, "订单状态", "已过期")
    await choose(user, "订单渠道", "微信支付")
    fill("搜索订单号或外部交易单号", "S01")
    await waitFor(() =>
      expect(svc.listMembershipOrders).toHaveBeenLastCalledWith(
        expect.objectContaining({
          userId: undefined,
          channel: "wechat_pay",
          status: "expired",
          search: "S01",
        })
      )
    )
  })
  it("超时和已取消订单仍可补确认，提示先核对到账", async () => {
    const user = mount("/readers/orders")
    expect(await screen.findByText("已过期")).toBeVisible()
    expect(await button("标记已收款 S04")).toBeEnabled()
    await user.click(await button("标记已收款 S03"))
    expect(screen.getByText("应收金额 ¥29.00")).toBeVisible()
    expect(screen.getByText("请先在速睿森视微信/支付宝商户后台核对已到账")).toBeVisible()
    fill("外部交易单号（选填）", "trade9")
    fill("备注（选填）", "已核对")
    await user.click(await button("确认已收款"))
    await waitFor(() =>
      expect(svc.adminConfirmMembershipOrder).toHaveBeenCalledWith("o3", "trade9", "已核对")
    )
  })
  it.each([
    ["取消订单", "S01", "o1"],
    ["撤销退款", "S02", "o2"],
  ])("%s 的二次确认不出现删除文案", async (action, no, id) => {
    const user = mount("/readers/orders")
    await user.click(await button(action + " " + no))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).not.toHaveTextContent("确认删除")
    if (id === "o2") expect(dialog).toHaveTextContent("仅收回站内权益，系统不会自动退钱")
    await user.click(within(dialog).getByText("确认" + action))
    await waitFor(() => expect(svc.adminCloseMembershipOrder).toHaveBeenCalledWith(id))
  })
})

describe("激活码", () => {
  it("列表动态显示套餐名并仅显示掩码，支持复制完整码、筛选批次和复制整批剩余码", async () => {
    const user = mount("/readers/codes")
    expect(await screen.findByText("ABCD-****-****-PQRS")).toBeVisible()
    expect(await screen.findAllByText(/星火季度会员 · 90 天/)).toHaveLength(2)
    expect(document.body).not.toHaveTextContent("EFGH")
    await user.click(await button("复制完整码 ABCD-****-****-PQRS"))
    expect(mocks.writeText).toHaveBeenCalledWith(full.split("\n")[0])
    await choose(user, "激活码批次", "冬季 · batch1")
    await choose(user, "激活码状态", "部分使用")
    fill("搜索批次名或码段", "ABCD")
    await waitFor(() =>
      expect(svc.listRedemptionCodes).toHaveBeenLastCalledWith(
        expect.objectContaining({ batchId: "batch1", status: "partial", search: "ABCD" })
      )
    )
    await user.click(await button("复制本批未核销码"))
    expect(svc.listUnusedBatchCodes).toHaveBeenCalledWith("org", "batch1")
    expect(mocks.writeText).toHaveBeenCalledWith(full)
  })
  it("批量生成支持选择自定义套餐并原地显示明文码", async () => {
    const user = mount("/readers/codes")
    await user.click(await button("批量生成激活码"))
    fill("批次名", "冬季")
    await choose(user, "套餐", "星火季度会员")
    fill("数量（1–500）", "2")
    await user.click(await button("确认生成"))
    expect(await screen.findByLabelText("本批激活码")).toHaveValue(full)
    expect(svc.adminCreateRedemptionCodes).toHaveBeenCalledWith({
      organizationId: "org",
      batchName: "冬季",
      quantity: 2,
      maxRedemptions: 1,
      planKey: "quarterly",
      durationDays: null,
      startsAt: null,
      expiresAt: null,
    })
    await user.click(await button("复制全部"))
    expect(mocks.writeText).toHaveBeenCalledWith(full)
  })
  it.each([true, false])("单条与批量停用均需确认，批量模式 %s", async (bulk) => {
    const user = mount("/readers/codes")
    if (bulk) {
      await user.click(await screen.findByRole("checkbox", { name: "选择本页" }))
      await user.click(await button("批量停用"))
    } else await user.click(await button("停用 ABCD-****-****-PQRS"))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveTextContent("停用不影响已兑换的会员")
    expect(dialog).not.toHaveTextContent("确认删除")
    await user.click(await button("确认停用"))
    await waitFor(() =>
      expect(svc.adminDisableRedemptionCodes).toHaveBeenCalledWith("org", bulk ? ["c1", "c2"] : ["c1"])
    )
  })
})

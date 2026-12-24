import { useState } from "react"
import { Link } from "react-router"
import { ArrowRight, Building2, Check, Crown, User } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DEFAULT_MEMBERSHIP_PLANS,
  MEMBERSHIP_COMPARISON,
  MEMBERSHIP_FAQ,
  PAYMENT_CONFIG,
  SUBSCRIPTION_FLOW_STEPS,
} from "@/config/membership"
import { useReaderAuth } from "@/features/auth/reader-auth-context"
import {
  newCheckout,
  type CheckoutRequest,
} from "@/features/membership/checkout"
import {
  isPurchasablePlan,
  type MembershipOrderRow,
  type MembershipPlanRow,
  type PaymentChannel,
} from "@/features/membership/contracts"
import {
  billingLabel,
  entitlementText,
  formatDay,
  formatYuan,
  isPayable,
  tierLabel,
} from "@/features/membership/format"
import {
  useNow,
  useOwnMembershipOrders,
  usePublicMembershipPlans,
  useReaderMembership,
} from "@/features/membership/queries"
import { cn } from "@/lib/utils"
import { ChannelSwitch, CheckoutPanel, SummaryRow } from "./checkout-panel"
import { path } from "./navigation"
import { PlaceholderQr } from "./payment-qr"
import { DemoRedeemCard, RedeemCard } from "./redeem-card"

const MEMBERSHIP_REDIRECT = encodeURIComponent(path("会员中心"))
const LOGIN_TO_MEMBERSHIP = `/account?redirect=${MEMBERSHIP_REDIRECT}`

function gridColumns(count: number) {
  if (count === 2) return "md:grid-cols-2"
  if (count === 4) return "sm:grid-cols-2 xl:grid-cols-4"
  if (count > 4) return "sm:grid-cols-2 xl:grid-cols-3"
  return "md:grid-cols-3"
}

function PendingOrderBar({
  orders,
  clockOffsetMs,
  onResume,
}: {
  orders: MembershipOrderRow[]
  clockOffsetMs: number
  onResume: (order: MembershipOrderRow) => void
}) {
  const now = useNow()
  const order = orders.find((item) => isPayable(item, now + clockOffsetMs))
  if (!order) return null
  return (
    <Alert>
      <AlertTitle>有待支付订单</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>
          {order.plan_name} · {formatYuan(order.amount_cents)}
        </span>
        <Button type="button" size="sm" onClick={() => onResume(order)}>
          继续处理
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** Offline preview of the drawer: no order, no request. */
function DemoCheckout({ plan }: { plan: MembershipPlanRow }) {
  const [channel, setChannel] = useState<PaymentChannel>("wechat_pay")
  const label = PAYMENT_CONFIG.channels.find((c) => c.id === channel)!.label
  return (
    <div className="space-y-5">
      <div className="bg-muted/30 space-y-2 rounded-xl border p-4 text-sm">
        <SummaryRow label="订阅方案">{plan.name}</SummaryRow>
        <SummaryRow label="应付金额">
          {formatYuan(plan.amount_cents)}
        </SummaryRow>
        <SummaryRow label="有效时长">
          {plan.duration_days} 天（手动续费）
        </SummaryRow>
      </div>
      <ChannelSwitch channel={channel} onChange={setChannel} />
      <PlaceholderQr label={`${label}收款码占位`} />
      <p className="text-muted-foreground text-xs leading-5">
        收款主体：{PAYMENT_CONFIG.merchantName}。离线演示，不会生成订单或扣款。
      </p>
    </div>
  )
}

export function MembershipPage({ live = false }: { live?: boolean }) {
  const { user, isLoading } = useReaderAuth()
  const plans = usePublicMembershipPlans(live)
  const account = useReaderMembership(live)
  const orders = useOwnMembershipOrders(live)
  const membership = account.data
  const active = Boolean(live && membership?.is_active)
  const [demoPlan, setDemoPlan] = useState<MembershipPlanRow | null>(null)
  const [checkout, setCheckout] = useState<CheckoutRequest | null>(null)

  // Live: the database decides which tiers exist. The default three are the offline demo,
  // and a read-only reference when the database cannot be read.
  const fallback = live && !plans.data && plans.isError
  const loading = live && !plans.data && !plans.isError
  const tiers =
    !live || fallback ? DEFAULT_MEMBERSHIP_PLANS : (plans.data ?? [])
  const selected =
    checkout?.kind === "new"
      ? tiers.find((plan) => plan.plan_key === checkout.planKey)
      : tiers.find((plan) => plan.plan_key === checkout?.order.plan_key)

  function planAction(plan: MembershipPlanRow) {
    const variant = plan.is_highlighted ? "default" : "outline"
    const className = cn(
      "h-auto min-h-8 w-full py-1.5 whitespace-normal",
      plan.is_highlighted &&
        "bg-[var(--spark)] text-white hover:bg-[var(--spark)]/90",
    )
    const outline = cn(buttonVariants({ variant: "outline" }), "w-full")
    if (!isPurchasablePlan(plan)) {
      if (!live)
        return (
          <Link to="/explore" className={outline}>
            浏览免费内容
          </Link>
        )
      if (!user)
        return (
          <Link to={LOGIN_TO_MEMBERSHIP} className={outline}>
            免费注册
          </Link>
        )
      return (
        <Button variant="outline" className="w-full" disabled>
          {/* Never claim a tier before the database has answered. */}
          {membership && !membership.is_active ? "当前基础方案" : "免费读者"}
        </Button>
      )
    }
    const label = active ? "续费 / 延长" : `开通${plan.name}`
    const button = (onClick?: () => void) => (
      <Button
        variant={variant}
        className={className}
        disabled={!onClick}
        onClick={onClick}
      >
        {label}
      </Button>
    )
    if (!live) return button(() => setDemoPlan(plan))
    if (fallback || isLoading) return button()
    if (!user)
      return (
        <Link
          to={LOGIN_TO_MEMBERSHIP}
          className={cn(buttonVariants({ variant }), className)}
        >
          {label}
        </Link>
      )
    return button(() => setCheckout(newCheckout(plan.plan_key)))
  }

  const sheetPlanName =
    demoPlan?.name ??
    (checkout?.kind === "resume" ? checkout.order.plan_name : selected?.name)

  return (
    <div className="max-w-5xl space-y-10 pb-8">
      {/* 顶部账号与当前状态 */}
      <div className="space-y-4">
        <Card size="sm">
          <CardContent className="flex flex-col gap-3 py-1 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--glow)] text-[var(--spark)]">
                {live && user ? (
                  <User className="size-4" />
                ) : (
                  <Crown className="size-4" />
                )}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">
                    {live
                      ? user
                        ? `${membership?.display_name || user.displayName}（${user.email}）`
                        : "登录后可将订阅权益绑定至你的读者账号"
                      : "离线演示模式 · 预览会员档位与订阅流程"}
                  </p>
                  {membership && live && (
                    <Badge variant="secondary">
                      当前方案：{tierLabel(membership)}
                    </Badge>
                  )}
                </div>
                <p className="text-muted-foreground text-xs">
                  {!live
                    ? "离线演示不发起任何请求，收款码为占位图。"
                    : active && membership?.expires_at
                      ? `有效期至 ${formatDay(membership.expires_at)}，续费时新时长将从当前到期日往后叠加。`
                      : "会员权益以服务端确认的订单为准，不自动扣款。"}
                </p>
              </div>
            </div>
            {live && !user && (
              <Link
                to={LOGIN_TO_MEMBERSHIP}
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "shrink-0",
                )}
              >
                登录 / 免费注册
              </Link>
            )}
          </CardContent>
        </Card>

        {live && account.isError && (
          <Alert variant="destructive">
            <AlertTitle>账号同步失败</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{account.error.message}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void account.refetch()}
              >
                重试同步账号
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {live && user && orders.data && (
          <PendingOrderBar
            orders={orders.data}
            clockOffsetMs={membership?.clockOffsetMs ?? 0}
            onResume={(order) => setCheckout({ kind: "resume", order })}
          />
        )}
      </div>

      {live ? (
        <RedeemCard loginHref={LOGIN_TO_MEMBERSHIP} />
      ) : (
        <DemoRedeemCard />
      )}

      {/* 价格卡 */}
      <section aria-label="会员档位" className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight">
            选择适合你的方案
          </h2>
          <p className="text-muted-foreground text-sm">
            初始测试定价，付费会员均采用手动续费、不自动扣款。会员专属内容仍在筹备中。
          </p>
          {active && <p className="text-sm">新时长将从当前到期日往后叠加。</p>}
        </div>

        {fallback && (
          <Alert variant="destructive">
            <AlertDescription className="space-y-2">
              <p>价格读取失败，以下为参考价格，暂时无法下单。</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void plans.refetch()}
              >
                重新读取价格
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div
            role="status"
            aria-label="正在读取会员方案"
            className="grid gap-5 md:grid-cols-3"
          >
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-96 w-full rounded-xl" />
            ))}
          </div>
        ) : !tiers.length ? (
          <p className="text-muted-foreground text-sm">
            暂无可开通的会员方案。
          </p>
        ) : (
          <div className={cn("grid gap-5", gridColumns(tiers.length))}>
            {tiers.map((plan) => (
              <Card
                key={plan.plan_key}
                className={cn(
                  "flex flex-col justify-between",
                  plan.is_highlighted &&
                    "bg-[var(--glow)]/20 ring-2 ring-[var(--spark)]",
                )}
              >
                <CardHeader className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-lg">{plan.name}</CardTitle>
                    {plan.badge && (
                      <Badge
                        variant={plan.is_highlighted ? "default" : "secondary"}
                        className={
                          plan.is_highlighted
                            ? "bg-[var(--spark)] text-white hover:bg-[var(--spark)]"
                            : undefined
                        }
                      >
                        {plan.badge}
                      </Badge>
                    )}
                  </div>
                  <CardDescription>{plan.tagline}</CardDescription>
                  <div className="flex items-baseline gap-1 pt-1">
                    <span className="text-3xl font-bold tracking-tight tabular-nums">
                      {formatYuan(plan.amount_cents)}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {billingLabel(plan)}
                    </span>
                  </div>
                  <p className="text-muted-foreground min-h-4 text-xs">
                    {[
                      isPurchasablePlan(plan) &&
                        `有效期 ${plan.duration_days} 天`,
                      entitlementText(plan, "equivalent_monthly"),
                      entitlementText(plan, "renewal_note"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </CardHeader>

                <CardContent className="flex-1">
                  <Separator className="mb-4" />
                  <ul className="space-y-2.5 text-sm">
                    {plan.benefits.map((benefit, index) => (
                      <li
                        key={`${index}-${benefit}`}
                        className="flex items-start gap-2"
                      >
                        <Check className="mt-0.5 size-4 shrink-0 text-[var(--spark)]" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>

                <CardFooter className="bg-transparent">
                  {planAction(plan)}
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* 企业与团队采购条 */}
      <Card size="sm">
        <CardContent className="flex flex-col gap-3 py-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Building2 className="size-5 shrink-0 text-[var(--spark)]" />
            <div>
              <p className="text-sm font-medium">
                需要企业 AI 咨询、内训或团队多席位采购？
              </p>
              <p className="text-muted-foreground text-xs">
                提供场景评估、工程咨询与内容合作方案，支持人工对接与报价。
              </p>
            </div>
          </div>
          <Link
            to={path("联系合作")}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "shrink-0",
            )}
          >
            联系合作 <ArrowRight />
          </Link>
        </CardContent>
      </Card>

      {/* 订阅流程 */}
      <section aria-label="订阅流程" className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight">订阅流程</h2>
          <p className="text-muted-foreground text-sm">
            支持激活码与人工开通；接入商户后即可在线扫码支付。
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SUBSCRIPTION_FLOW_STEPS.map((item) => (
            <Card key={item.step} size="sm">
              <CardHeader>
                <span className="font-mono text-xs font-semibold text-[var(--spark)]">
                  STEP {item.step}
                </span>
                <CardTitle className="text-sm">{item.title}</CardTitle>
                <CardDescription className="text-xs leading-5">
                  {item.detail}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      {/* 权益对比表：列随套餐生成 */}
      {tiers.length > 0 && (
        <section aria-label="权益对比" className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">权益对比</h2>
          <Card className="gap-0 py-0">
            <div className="overflow-x-auto">
              <table
                className="w-full border-collapse text-left text-sm"
                style={{ minWidth: 180 + tiers.length * 120 }}
              >
                <thead>
                  <tr className="bg-muted/40 border-b">
                    <th className="px-4 py-3 font-medium">权益项</th>
                    {tiers.map((plan) => (
                      <th
                        key={plan.plan_key}
                        className={cn(
                          "px-4 py-3 font-medium",
                          plan.is_highlighted &&
                            "font-semibold text-[var(--spark)]",
                        )}
                      >
                        {plan.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {MEMBERSHIP_COMPARISON.map((row) => (
                    <tr key={row.entitlement}>
                      <td className="px-4 py-3 font-medium">{row.item}</td>
                      {tiers.map((plan) => (
                        <td
                          key={plan.plan_key}
                          className={cn(
                            "px-4 py-3",
                            plan.is_highlighted
                              ? "font-medium"
                              : "text-muted-foreground",
                          )}
                        >
                          {entitlementText(plan, row.entitlement) ??
                            row.fallback ??
                            "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      )}

      {/* 常见问题 */}
      <section aria-label="常见问题" className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight">常见问题</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {MEMBERSHIP_FAQ.map((faq) => (
            <Card key={faq.q} size="sm">
              <CardHeader>
                <CardTitle className="text-sm">{faq.q}</CardTitle>
                <CardDescription className="text-xs leading-6">
                  {faq.a}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      {/* 订阅确认抽屉 */}
      <Sheet
        open={Boolean(demoPlan || (checkout && user))}
        onOpenChange={(open) => {
          if (open) return
          setDemoPlan(null)
          setCheckout(null)
        }}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-md"
        >
          <SheetHeader className="border-b">
            <SheetTitle>
              {active ? "续费" : "订阅"}
              {sheetPlanName}
            </SheetTitle>
            <SheetDescription>
              {active
                ? "新时长将从当前到期日往后叠加"
                : "手动续费，不会自动扣款"}
            </SheetDescription>
          </SheetHeader>
          <div className="p-4">
            {demoPlan && <DemoCheckout plan={demoPlan} />}
            {checkout && user && (
              <CheckoutPanel
                key={checkout.kind === "new" ? checkout.key : checkout.order.id}
                userId={user.id}
                request={checkout}
                plan={selected}
                membership={membership}
                onRequest={setCheckout}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

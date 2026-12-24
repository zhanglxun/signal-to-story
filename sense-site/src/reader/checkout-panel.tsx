import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, type ReactNode } from "react"
import { CheckCircle2, Clock3, ShieldAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { PAYMENT_CONFIG } from "@/config/membership"
import type {
  MembershipPlanRow,
  PaymentChannel,
} from "@/features/membership/contracts"
import {
  CHANNEL_LABELS,
  formatCountdown,
  formatDay,
  formatYuan,
  isPayable,
} from "@/features/membership/format"
import {
  newCheckout,
  type CheckoutRequest,
} from "@/features/membership/checkout"
import {
  clockOffset,
  membershipKeys,
  useNow,
  type ReaderMembership,
} from "@/features/membership/queries"
import { getMembershipService } from "@/features/membership/service"
import { PaymentQr, PlaceholderQr } from "./payment-qr"

const POLL_MS = 4000

export function ChannelSwitch({
  channel,
  disabled,
  onChange,
}: {
  channel: PaymentChannel
  disabled?: boolean
  onChange: (channel: PaymentChannel) => void
}) {
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-xs font-medium">选择支付方式</p>
      <div className="grid grid-cols-2 gap-2">
        {PAYMENT_CONFIG.channels.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={channel === item.id ? "default" : "outline"}
            aria-pressed={channel === item.id}
            disabled={disabled}
            onClick={() => channel !== item.id && onChange(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

export function SummaryRow({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  )
}

export function CheckoutPanel({
  userId,
  request,
  plan,
  membership,
  onRequest,
}: {
  userId: string
  request: CheckoutRequest
  /** The selected tier, shown until the order exists. A resumed order's plan may no longer be on sale. */
  plan?: MembershipPlanRow
  membership: ReaderMembership | undefined
  onRequest: (next: CheckoutRequest) => void
}) {
  const client = useQueryClient()

  const creation = useQuery({
    queryKey: membershipKeys.checkout(
      userId,
      request.kind === "new" ? request.key : request.order.id,
    ),
    queryFn: async () => {
      if (request.kind !== "new") throw new Error("unreachable")
      const result = await getMembershipService().createMembershipOrder(
        request.planKey,
        request.channel,
        request.key,
      )
      void client.invalidateQueries({
        queryKey: membershipKeys.orders(userId),
      })
      return {
        order: result.order,
        clockOffsetMs: clockOffset(result.server_now),
      }
    },
    enabled: request.kind === "new",
    staleTime: Infinity,
    retry: false,
  })

  const initial =
    request.kind === "resume" ? request.order : creation.data?.order
  // A resumed order comes from a table read without server_now; use the offset learnt from the account sync.
  const offset = creation.data?.clockOffsetMs ?? membership?.clockOffsetMs ?? 0

  const tracked = useQuery({
    queryKey: membershipKeys.order(userId, initial?.id),
    queryFn: async () =>
      (await getMembershipService().fetchOwnOrder(userId, initial!.id)) ??
      initial!,
    enabled: Boolean(initial),
    initialData: initial,
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data && isPayable(query.state.data, Date.now() + offset)
        ? POLL_MS
        : false,
  })
  const order = tracked.data ?? initial
  const now = useNow()
  const serverNow = now + offset
  const payable = Boolean(order && isPayable(order, serverNow))
  const status = order?.status
  const refetchOrder = tracked.refetch

  useEffect(() => {
    if (!payable) return
    const onFocus = () => void refetchOrder()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [payable, refetchOrder])

  useEffect(() => {
    if (!status || status === "pending") return
    void client.invalidateQueries({ queryKey: membershipKeys.orders(userId) })
    if (status === "paid")
      void client.invalidateQueries({
        queryKey: membershipKeys.account(userId),
      })
  }, [client, status, userId])

  const payment = useQuery({
    queryKey: membershipKeys.payment(userId, order?.id),
    queryFn: () =>
      getMembershipService().initiateMembershipPayment(order!.id, "create"),
    enabled: payable,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnReconnect: false,
    retry: false,
  })

  const providerSaysPaid = Boolean(
    payment.data?.configured && payment.data.paid,
  )
  useEffect(() => {
    if (providerSaysPaid) void refetchOrder()
  }, [providerSaysPaid, refetchOrder])

  const sync = useMutation({
    mutationFn: async () => {
      const result = await getMembershipService().initiateMembershipPayment(
        order!.id,
        "sync",
      )
      await refetchOrder()
      return result
    },
  })

  const cancel = useMutation({
    mutationFn: (orderId: string) =>
      getMembershipService().cancelMembershipOrder(orderId),
    onSuccess: (result) => {
      client.setQueryData(
        membershipKeys.order(userId, result.order.id),
        result.order,
      )
      void client.invalidateQueries({ queryKey: membershipKeys.orders(userId) })
    },
    // Already paid or closed elsewhere: show what the database says.
    onError: () => void refetchOrder(),
  })

  if (!order) {
    if (creation.isError)
      return (
        <Alert variant="destructive">
          <AlertTitle>订单创建失败</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{creation.error.message}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void creation.refetch()}
            >
              重试
            </Button>
          </AlertDescription>
        </Alert>
      )
    return (
      <div className="space-y-3">
        {plan && (
          <div className="bg-muted/30 space-y-2 rounded-xl border p-4 text-sm">
            <SummaryRow label="订阅方案">{plan.name}</SummaryRow>
            <SummaryRow label="应付金额">
              {formatYuan(plan.amount_cents)}
            </SummaryRow>
            <SummaryRow label="有效时长">
              {plan.duration_days} 天（手动续费）
            </SummaryRow>
          </div>
        )}
        <p>正在创建订单…</p>
      </div>
    )
  }

  const channel = order.channel as PaymentChannel
  const reorder = () => onRequest(newCheckout(order.plan_key, channel))
  const timedOut = (status === "pending" && !payable) || status === "expired"

  return (
    <div className="space-y-5">
      <div className="bg-muted/30 space-y-2 rounded-xl border p-4 text-sm">
        <SummaryRow label="订阅方案">{order.plan_name}</SummaryRow>
        <SummaryRow label="应付金额">
          <span className="text-lg font-bold tabular-nums">
            {formatYuan(order.amount_cents)}
          </span>
        </SummaryRow>
        <SummaryRow label="有效时长">
          {order.duration_days} 天（手动续费）
        </SummaryRow>
        <SummaryRow label="支付方式">{CHANNEL_LABELS[channel]}</SummaryRow>
        <SummaryRow label="订单号">
          <span className="font-mono text-xs break-all">{order.order_no}</span>
        </SummaryRow>
      </div>

      {status === "paid" ? (
        <Alert>
          <CheckCircle2 className="size-4 text-[var(--spark)]" />
          <AlertTitle>已开通</AlertTitle>
          <AlertDescription>
            {order.plan_name}已生效，有效期至{" "}
            {formatDay(
              membership?.expires_at ??
                order.period_ends_at ??
                order.created_at,
            )}
            。
          </AlertDescription>
        </Alert>
      ) : timedOut ? (
        <Alert>
          <Clock3 className="size-4" />
          <AlertTitle>订单已超时</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>订单已超时，可重新下单；如已完成付款请联系主理人核对。</p>
            <div className="flex flex-wrap gap-2">
              {status === "pending" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cancel.isPending}
                  onClick={() => cancel.mutate(order.id)}
                >
                  取消订单
                </Button>
              )}
              <Button type="button" size="sm" onClick={reorder}>
                重新下单
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : status !== "pending" ? (
        <Alert>
          <AlertTitle>订单已关闭</AlertTitle>
          <AlertDescription>
            <Button type="button" size="sm" onClick={reorder}>
              重新下单
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <ChannelSwitch
            channel={channel}
            onChange={(next) => onRequest(newCheckout(order.plan_key, next))}
          />
          <p className="text-sm">
            请在{" "}
            <span role="timer" className="font-mono font-semibold tabular-nums">
              {formatCountdown(Date.parse(order.expires_at!) - serverNow)}
            </span>{" "}
            内完成支付
          </p>
          {payment.isPending ? (
            <p>正在获取收款信息…</p>
          ) : providerSaysPaid ? (
            <p>支付已确认，正在刷新订单…</p>
          ) : payment.isError ||
            (payment.data.configured && !payment.data.qrContent) ? (
            <Alert variant="destructive">
              <AlertDescription className="space-y-2">
                <p>
                  {payment.error?.message ??
                    "支付服务未返回收款二维码，请重试。"}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={payment.isFetching}
                  onClick={() => void payment.refetch()}
                >
                  重试
                </Button>
              </AlertDescription>
            </Alert>
          ) : payment.data.configured ? (
            <div className="space-y-3">
              <PaymentQr content={payment.data.qrContent!} />
              <p className="text-muted-foreground text-xs">
                收款主体：{PAYMENT_CONFIG.merchantName}
              </p>
              <Button
                type="button"
                className="w-full"
                disabled={sync.isPending}
                onClick={() => sync.mutate()}
              >
                我已完成支付，刷新状态
              </Button>
              {sync.isError && (
                <p role="alert" className="text-destructive text-xs">
                  {sync.error.message}
                </p>
              )}
              {sync.isSuccess && (
                <p className="text-muted-foreground text-xs">
                  暂未确认到账，页面会继续自动检查。
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <PlaceholderQr label={`${CHANNEL_LABELS[channel]}收款码占位`} />
              <p className="text-muted-foreground text-xs">
                收款主体：{PAYMENT_CONFIG.merchantName}
              </p>
              <Alert>
                <ShieldAlert className="size-4" />
                <AlertDescription>
                  {PAYMENT_CONFIG.notConfiguredNotice}
                </AlertDescription>
              </Alert>
            </div>
          )}
        </>
      )}
      {cancel.isError && (
        <p role="alert" className="text-destructive text-xs">
          {cancel.error.message}
        </p>
      )}
    </div>
  )
}

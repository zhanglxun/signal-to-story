import type { UseQueryResult } from "@tanstack/react-query"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { MembershipOrderRow } from "@/features/membership/contracts"
import {
  CHANNEL_LABELS,
  formatDay,
  formatTime,
  formatYuan,
  orderStatusLabel,
} from "@/features/membership/format"

export function OrderHistory({
  orders,
  serverNowMs,
}: {
  orders: UseQueryResult<MembershipOrderRow[]>
  serverNowMs: number
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>最近订单与核销记录</CardTitle>
      </CardHeader>
      <CardContent>
        {orders.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : orders.isError ? (
          <div role="alert" className="space-y-2 text-sm">
            <p className="text-destructive">{orders.error.message}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void orders.refetch()}
            >
              重新加载记录
            </Button>
          </div>
        ) : !orders.data.length ? (
          <p className="text-muted-foreground text-sm">
            还没有订单或核销记录。
          </p>
        ) : (
          <ul aria-label="订单记录" className="divide-y">
            {orders.data.map((order) => (
              <li
                key={order.id}
                className="space-y-1 py-3 first:pt-0 last:pb-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {order.plan_name} · {formatYuan(order.amount_cents)}
                  </span>
                  <Badge variant="outline">
                    {orderStatusLabel(order, serverNowMs)}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs">
                  <span className="font-mono break-all">{order.order_no}</span>
                  {" · "}
                  {CHANNEL_LABELS[order.channel]} ·{" "}
                  {formatTime(order.created_at)}
                </p>
                {order.status === "paid" &&
                  order.period_starts_at &&
                  order.period_ends_at && (
                    <p className="text-muted-foreground text-xs">
                      生效周期 {formatDay(order.period_starts_at)} 至{" "}
                      {formatDay(order.period_ends_at)}
                    </p>
                  )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

import { useState } from "react"
import { Link, useSearchParams } from "react-router"
import { useQuery } from "@tanstack/react-query"
import { BadgeCheckIcon, CircleXIcon, RotateCcwIcon, Settings2Icon, XIcon } from "lucide-react"

import { PageHeader } from "@/components/page-header"
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog"
import { IconAction } from "@/components/shared/icon-action"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { TableRow, TableCell } from "@/components/ui/table"
import {
  channels,
  money,
  orderLabel,
  orderStatuses,
  orderStatus,
  time,
  type MembershipOrder,
} from "./contracts"
import {
  adminCloseMembershipOrder,
  adminConfirmMembershipOrder,
  listMembershipOrders,
} from "./service"
import { ActionForm, Choice, FormInput, MemberTable, MembershipAccess, Search } from "./shared"

export function MemberOrdersPage() {
  return (
    <MembershipAccess title="会员订单">
      {(id, owner) => <Orders organizationId={id} owner={owner} />}
    </MembershipAccess>
  )
}

function Orders({ organizationId, owner }: { organizationId: string; owner: boolean }) {
  const [params, setParams] = useSearchParams()
  const userId = params.get("userId") || undefined
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<MembershipOrder["status"] | "all">("all")
  const [channel, setChannel] = useState<MembershipOrder["channel"] | "all">("all")
  const [confirm, setConfirm] = useState<MembershipOrder>()
  const filters = { organizationId, page, search, status, channel, userId }
  const query = useQuery({
    queryKey: ["members", "orders", filters],
    queryFn: () => listMembershipOrders(filters),
    refetchInterval: 60_000,
  })
  return (
    <div className="space-y-4">
      <PageHeader
        title="会员订单"
        description="核对支付记录与会员区间，处理到账、取消和退款。"
        actions={
          owner ? (
            <Link to="/readers/plans" className={buttonVariants({ variant: "outline" })}>
              <Settings2Icon data-icon="inline-start" />
              套餐与权益
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Search
          label="搜索订单号或外部交易单号"
          value={search}
          onChange={(v) => {
            setSearch(v)
            setPage(1)
          }}
        />
        <Choice
          label="订单状态"
          items={{ all: "全部状态", ...orderStatuses }}
          value={status}
          onChange={(v) => {
            setStatus(v)
            setPage(1)
          }}
        />
        <Choice
          label="订单渠道"
          items={{ all: "全部渠道", ...channels }}
          value={channel}
          onChange={(v) => {
            setChannel(v)
            setPage(1)
          }}
        />
        {userId && (
          <Button
            variant="secondary"
            aria-label="清除账号筛选"
            onClick={() => {
              setPage(1)
              setParams((previous) => {
                previous.delete("userId")
                return previous
              })
            }}
          >
            账号：{query.data?.rows[0]?.reader?.email ?? userId.slice(0, 8)}
            <XIcon data-icon="inline-end" />
          </Button>
        )}
      </div>
      <MemberTable
        query={query}
        page={page}
        setPage={setPage}
        columns={[
          "订单号",
          "账号",
          "套餐",
          "金额",
          "渠道",
          "状态",
          "创建 / 支付时间",
          "会员区间",
          "外部交易单号",
        ]}
      >
        {query.data?.rows.map((o) => {
          const state = orderStatus(o, query.dataUpdatedAt)
          const paid = state === "paid"
          const action = paid ? "撤销退款" : "取消订单"
          return (
            <TableRow key={o.id}>
              <TableCell className="font-mono text-xs">{o.order_no}</TableCell>
              <TableCell>
                {o.reader?.display_name}
                <p className="text-xs text-muted-foreground">{o.reader?.email ?? o.user_id}</p>
              </TableCell>
              <TableCell>
                {o.plan_name}
                <p className="text-xs text-muted-foreground">{o.duration_days} 天</p>
              </TableCell>
              <TableCell className="tabular-nums">{money(o.amount_cents)}</TableCell>
              <TableCell>{channels[o.channel]}</TableCell>
              <TableCell>
                <Badge variant={paid ? "default" : "secondary"}>{orderLabel(o, query.dataUpdatedAt)}</Badge>
              </TableCell>
              <TableCell className="text-xs">
                {time(o.created_at)}
                <p className="text-muted-foreground">{time(o.paid_at)}</p>
              </TableCell>
              <TableCell className="text-xs">
                {time(o.period_starts_at)}
                {o.period_ends_at && <p>至 {time(o.period_ends_at)}</p>}
              </TableCell>
              <TableCell className="font-mono text-xs">{o.external_trade_no ?? "—"}</TableCell>
              <TableCell className="sticky right-0 bg-background text-right">
                {["pending", "expired", "cancelled"].includes(state) && (
                  <IconAction
                    tip="标记已收款"
                    label={"标记已收款 " + o.order_no}
                    onClick={() => setConfirm(o)}
                  >
                    <BadgeCheckIcon />
                  </IconAction>
                )}
                {(paid || state === "pending") && (
                  <ConfirmDeleteDialog
                    trigger={
                      <IconAction tip={action} destructive label={action + " " + o.order_no}>
                        {paid ? <RotateCcwIcon /> : <CircleXIcon />}
                      </IconAction>
                    }
                    title={action + "？"}
                    description={
                      `订单 ${o.order_no} · ${money(o.amount_cents)}。` +
                      (paid
                        ? "仅收回站内权益，系统不会自动退钱。请在支付商户后台人工退款。"
                        : "取消前请确认商户后台未收到款项。")
                    }
                    confirmLabel={paid ? "确认撤销退款" : "确认取消订单"}
                    pendingLabel="处理中…"
                    mutationFn={() => adminCloseMembershipOrder(o.id)}
                    invalidateKeys={[["members"]]}
                    successMessage={paid ? "已收回站内权益，请核对人工退款。" : "订单已取消。"}
                  />
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </MemberTable>
      {confirm && <ConfirmPayment order={confirm} close={() => setConfirm(undefined)} />}
    </div>
  )
}

function ConfirmPayment({ order, close }: { order: MembershipOrder; close: () => void }) {
  return (
    <ActionForm
      title="标记已收款"
      description={order.order_no + " · " + channels[order.channel]}
      close={close}
      confirm="确认已收款"
      submit={async (data) => {
        const result = await adminConfirmMembershipOrder(
          order.id,
          String(data.get("trade")),
          String(data.get("note"))
        )
        return result.order.status === "paid" ? "已确认收款。" : "该订单已撤销，未再次开通会员。"
      }}
    >
      <div className="space-y-2 rounded-md bg-muted p-3">
        <p className="text-lg font-semibold">应收金额 {money(order.amount_cents)}</p>
        <p>
          {order.reader?.email} · {order.plan_name}
        </p>
        <p className="text-destructive">请先在速睿森视微信/支付宝商户后台核对已到账</p>
      </div>
      <FormInput label="外部交易单号（选填）" name="trade" maxLength={128} />
      <FormInput label="备注（选填）" name="note" maxLength={500} />
    </ActionForm>
  )
}

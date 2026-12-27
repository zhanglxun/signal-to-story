import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRightIcon, CameraIcon, PlusIcon, SearchIcon, SparklesIcon, Trash2Icon } from "lucide-react"

import { PageHeader } from "@/components/page-header"
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { getContentWorkspace } from "@/services/content-workspace-service"
import {
  formatDateTime,
  formatYuan,
  PORTRAIT_ASPECT_RATIOS,
  PORTRAIT_CHANNEL_LABELS,
  PORTRAIT_FULFILLMENT_LABELS,
  PORTRAIT_PAY_STATUS_LABELS,
  type PortraitAspectRatio,
  type PortraitChannel,
  type PortraitFulfillmentStatus,
  type PortraitPayStatus,
} from "./contracts"
import { createPortraitOrder, deletePortraitOrder, listPortraitOrders, listPortraitStyles } from "./service"

function fulfillmentVariant(status: PortraitFulfillmentStatus): "default" | "secondary" | "outline" | "destructive" {
  if (status === "delivered") return "default"
  if (status === "cancelled") return "destructive"
  if (status === "in_review" || status === "planning" || status === "generating") return "secondary"
  return "outline"
}

export function PortraitOrdersPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const workspaceQuery = useQuery({ queryKey: ["content-workspace"], queryFn: getContentWorkspace })
  const organizationId = workspaceQuery.data?.organization?.id

  const [search, setSearch] = useState("")
  const [channel, setChannel] = useState<PortraitChannel | "all">("all")
  const [fulfillmentStatus, setFulfillmentStatus] = useState<PortraitFulfillmentStatus | "all">("all")
  const [createOpen, setCreateOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [planName, setPlanName] = useState("")
  const [customerName, setCustomerName] = useState("")
  const [customerContact, setCustomerContact] = useState("")
  const [customerEmail, setCustomerEmail] = useState("")
  const [newChannel, setNewChannel] = useState<PortraitChannel>("xianyu")
  const [payStatus, setPayStatus] = useState<PortraitPayStatus>("paid")
  const [amountYuan, setAmountYuan] = useState("99")
  const [externalTradeNo, setExternalTradeNo] = useState("")
  const [styleId, setStyleId] = useState<string>("")
  const [frameCount, setFrameCount] = useState(9)
  const [aspectRatio, setAspectRatio] = useState<PortraitAspectRatio>("3:4")
  const [requirements, setRequirements] = useState("")

  const ordersQuery = useQuery({
    queryKey: ["portrait", "orders", organizationId, search, channel, fulfillmentStatus],
    queryFn: () => listPortraitOrders({ organizationId: organizationId!, search, channel, fulfillmentStatus }),
    enabled: Boolean(organizationId),
  })

  const stylesQuery = useQuery({
    queryKey: ["portrait", "styles", organizationId],
    queryFn: () => listPortraitStyles(organizationId!),
    enabled: Boolean(organizationId),
  })

  const styles = stylesQuery.data ?? []

  const createMutation = useMutation({
    mutationFn: () => {
      const selectedStyle = styles.find((s) => String(s.id) === styleId)
      const cents = Math.max(0, Math.round((Number(amountYuan) || 0) * 100))
      const computedName =
        planName.trim() || `${customerName.trim() || "客片"}-${selectedStyle?.title ?? "定制写真"}${frameCount}张`
      return createPortraitOrder({
        organizationId: organizationId!,
        planName: computedName,
        amountCents: cents,
        channel: newChannel,
        status: payStatus,
        externalTradeNo,
        payload: {
          customer_name: customerName.trim() || undefined,
          customer_contact: customerContact.trim() || undefined,
          customer_email: customerEmail.trim() || undefined,
          style_example_id: selectedStyle?.id ?? null,
          style_key: selectedStyle?.styleKey ?? null,
          style_title: selectedStyle?.title ?? null,
          frame_count: frameCount,
          aspect_ratio: aspectRatio,
          cli_key: "gemini",
          requirements: requirements.trim() || undefined,
          subjects: [
            { id: "sub_1", role: "新娘", note: "", assets: [] },
            { id: "sub_2", role: "新郎", note: "", assets: [] },
          ],
          frames: [],
        },
      })
    },
    onSuccess: (created) => {
      setCreateOpen(false)
      setErrorMsg(null)
      void queryClient.invalidateQueries({ queryKey: ["portrait", "orders", organizationId] })
      navigate(`/portrait/orders/${created.id}`)
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "创建订单失败。"),
  })

  const orders = ordersQuery.data ?? []

  return (
    <div className="space-y-4">
      <PageHeader
        title="人物写真客片订单"
        description="统一复用订单表（order_kind = portrait，与会员订阅完全隔离）。点击订单进入详情页即进入写真制作台。"
        actions={
          <div className="flex items-center gap-2">
            <Link to="/portrait/styles" className={buttonVariants({ variant: "outline" })}>
              <SparklesIcon data-icon="inline-start" />
              风格库
            </Link>
            <Button
              disabled={!organizationId}
              onClick={() => {
                setPlanName("")
                setCustomerName("")
                setCustomerContact("")
                setCustomerEmail("")
                setExternalTradeNo("")
                setRequirements("")
                setErrorMsg(null)
                setCreateOpen(true)
              }}
            >
              <PlusIcon data-icon="inline-start" />
              新建客片订单
            </Button>
          </div>
        }
      />

      {(errorMsg || ordersQuery.error) && (
        <Alert variant="destructive">
          <AlertTitle>加载或操作失败</AlertTitle>
          <AlertDescription>{errorMsg ?? (ordersQuery.error instanceof Error ? ordersQuery.error.message : "出错了")}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索订单号 / 标题 / 闲鱼单号"
            className="pl-9"
          />
        </div>
        <NativeSelect
          aria-label="接单渠道筛选"
          value={channel}
          onChange={(e) => setChannel(e.target.value as PortraitChannel | "all")}
        >
          <NativeSelectOption value="all">全部渠道</NativeSelectOption>
          {(Object.keys(PORTRAIT_CHANNEL_LABELS) as PortraitChannel[]).map((k) => (
            <NativeSelectOption key={k} value={k}>
              {PORTRAIT_CHANNEL_LABELS[k]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="履约状态筛选"
          value={fulfillmentStatus}
          onChange={(e) => setFulfillmentStatus(e.target.value as PortraitFulfillmentStatus | "all")}
        >
          <NativeSelectOption value="all">全部制作进度</NativeSelectOption>
          {(Object.keys(PORTRAIT_FULFILLMENT_LABELS) as PortraitFulfillmentStatus[]).map((k) => (
            <NativeSelectOption key={k} value={k}>
              {PORTRAIT_FULFILLMENT_LABELS[k]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {orders.length === 0 && !ordersQuery.isLoading ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CameraIcon />
            </EmptyMedia>
            <EmptyTitle>还没有人物写真客单</EmptyTitle>
            <EmptyDescription>在闲鱼、淘宝或微信接单后，点击「新建客片订单」，直接进入订单制作台上传客户原图并调度本地 CLI 出图。</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button disabled={!organizationId} onClick={() => setCreateOpen(true)}>
              <PlusIcon data-icon="inline-start" />
              新建首笔客单
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>订单 / 客户</TableHead>
                <TableHead>风格与规格</TableHead>
                <TableHead>渠道 / 金额</TableHead>
                <TableHead>制作进度</TableHead>
                <TableHead>素材 / 成片</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => {
                const refCount = (order.payload.subjects ?? []).reduce((sum, s) => sum + (s.assets?.length ?? 0), 0)
                const frames = order.payload.frames ?? []
                const readyCount = frames.filter((f) => (f.outputs?.length ?? 0) > 0).length
                const targetCount = order.payload.frame_count ?? 9
                return (
                  <TableRow key={order.id}>
                    <TableCell>
                      <div className="flex flex-col">
                        <Link to={`/portrait/orders/${order.id}`} className="font-medium hover:underline">
                          {order.planName}
                        </Link>
                        <span className="font-mono text-xs text-muted-foreground">
                          {order.orderNo}
                          {order.externalTradeNo ? ` · 外部单号 ${order.externalTradeNo}` : ""}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col text-sm">
                        <span>{order.payload.style_title ?? "未选风格"}</span>
                        <span className="text-xs text-muted-foreground">
                          {order.payload.aspect_ratio ?? "3:4"} · 目标 {targetCount} 帧
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col text-sm">
                        <span>
                          {PORTRAIT_CHANNEL_LABELS[order.channel]} · {formatYuan(order.amountCents)}
                        </span>
                        <span className="text-xs text-muted-foreground">{PORTRAIT_PAY_STATUS_LABELS[order.status]}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={fulfillmentVariant(order.fulfillmentStatus)}>
                        {PORTRAIT_FULFILLMENT_LABELS[order.fulfillmentStatus]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      原图 {refCount} 张 · 成片 {readyCount}/{frames.length || targetCount}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDateTime(order.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/portrait/orders/${order.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          制作台
                          <ArrowRightIcon data-icon="inline-end" />
                        </Link>
                        {(order.fulfillmentStatus === "pending_input" || order.fulfillmentStatus === "cancelled") && (
                          <ConfirmDeleteDialog
                            trigger={
                              <Button variant="ghost" size="icon-sm" aria-label="删除订单" className="text-destructive">
                                <Trash2Icon className="size-4" />
                              </Button>
                            }
                            title="删除客片订单"
                            description={`确认删除订单「${order.planName}（${order.orderNo}）」吗？仅待上传或已取消订单支持删除。`}
                            mutationFn={() => deletePortraitOrder(order.id)}
                            invalidateKeys={[["portrait", "orders", organizationId]]}
                            successMessage="客片订单已删除。"
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>新建人物写真客片订单</DialogTitle>
            <DialogDescription>创建后直接进入该订单的「写真制作台」上传客户原图并调度本机 CLI 生产。</DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>客户称呼</FieldLabel>
                <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="例如：张小姐" />
              </Field>
              <Field>
                <FieldLabel>订单标题（留空自动生成）</FieldLabel>
                <Input value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="例如：张小姐-日系胶片9张" />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel>接单渠道</FieldLabel>
                <NativeSelect value={newChannel} onChange={(e) => setNewChannel(e.target.value as PortraitChannel)}>
                  <NativeSelectOption value="xianyu">闲鱼</NativeSelectOption>
                  <NativeSelectOption value="taobao">淘宝</NativeSelectOption>
                  <NativeSelectOption value="wechat">微信</NativeSelectOption>
                  <NativeSelectOption value="manual">手动建单</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel>实付金额（元）</FieldLabel>
                <Input type="number" min={0} step="0.01" value={amountYuan} onChange={(e) => setAmountYuan(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel>付款状态</FieldLabel>
                <NativeSelect value={payStatus} onChange={(e) => setPayStatus(e.target.value as PortraitPayStatus)}>
                  <NativeSelectOption value="paid">已付款</NativeSelectOption>
                  <NativeSelectOption value="pending">待付款</NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>外部平台单号</FieldLabel>
                <Input value={externalTradeNo} onChange={(e) => setExternalTradeNo(e.target.value)} placeholder="闲鱼/淘宝单号（选填）" />
              </Field>
              <Field>
                <FieldLabel>客户联系方式 / 邮箱</FieldLabel>
                <Input
                  value={customerEmail || customerContact}
                  onChange={(e) => {
                    const val = e.target.value
                    if (val.includes("@")) {
                      setCustomerEmail(val)
                      setCustomerContact(val)
                    } else {
                      setCustomerContact(val)
                      setCustomerEmail("")
                    }
                  }}
                  placeholder="闲鱼ID / 微信号 / 收件邮箱"
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field className="sm:col-span-1">
                <FieldLabel>初始风格</FieldLabel>
                <NativeSelect value={styleId} onChange={(e) => setStyleId(e.target.value)}>
                  <NativeSelectOption value="">稍后在制作台选</NativeSelectOption>
                  {styles.map((s) => (
                    <NativeSelectOption key={s.id} value={String(s.id)}>
                      {s.title}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel>画幅比例</FieldLabel>
                <NativeSelect value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value as PortraitAspectRatio)}>
                  {PORTRAIT_ASPECT_RATIOS.map((r) => (
                    <NativeSelectOption key={r} value={r}>
                      {r}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel>目标张数</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={frameCount}
                  onChange={(e) => setFrameCount(Math.max(1, Math.min(12, Number(e.target.value) || 9)))}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel>客户特殊要求</FieldLabel>
              <Textarea
                rows={2}
                value={requirements}
                onChange={(e) => setRequirements(e.target.value)}
                placeholder="例如：保留男方眼镜、有橘猫入镜、不要过度磨皮瘦脸"
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? "创建中…" : "创建并进入制作台"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

import { useState, type ReactElement } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { BanIcon, CopyIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { PageHeader } from "@/components/page-header"
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog"
import { IconAction } from "@/components/shared/icon-action"
import { SelectionBar } from "@/components/shared/selection-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogFooter } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { TableRow, TableCell } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import {
  codeStatus,
  codeStatuses,
  formatCode,
  isGrantablePlan,
  maskCode,
  time,
  type RedemptionCode,
} from "./contracts"
import {
  adminCreateRedemptionCodes,
  adminDisableRedemptionCodes,
  listCodeBatches,
  listMembershipPlans,
  listRedemptionCodes,
  listUnusedBatchCodes,
} from "./service"
import { ActionForm, Choice, FormInput, MemberDialog, MemberTable, MembershipAccess, Search } from "./shared"

function plaintext(rows: RedemptionCode[]) {
  return rows.map((row) => formatCode(row.code)).join("\n")
}
async function copyCodes(rows: RedemptionCode[]) {
  if (!rows.length) return toast.info("本批没有未用完且未停用的激活码。")
  try {
    await navigator.clipboard.writeText(plaintext(rows))
    toast.success(`已复制 ${rows.length} 个激活码。`)
  } catch {
    toast.error("复制失败，请允许浏览器访问剪贴板。")
  }
}

export function RedemptionCodesPage() {
  return <MembershipAccess title="激活码">{(id) => <Codes organizationId={id} />}</MembershipAccess>
}

function Codes({ organizationId }: { organizationId: string }) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [batch, setBatch] = useState("all")
  const [status, setStatus] = useState<keyof typeof codeStatuses | "all">("all")
  const [picked, setPicked] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const plans = useQuery({
    queryKey: ["members", "plans", organizationId],
    queryFn: () => listMembershipPlans(organizationId),
  })
  const batches = useQuery({
    queryKey: ["members", "batches", organizationId],
    queryFn: () => listCodeBatches(organizationId),
  })
  const filters = { organizationId, page, search, status, batchId: batch === "all" ? undefined : batch }
  const query = useQuery({
    queryKey: ["members", "codes", filters],
    queryFn: () => listRedemptionCodes(filters),
    refetchInterval: 60_000,
  })
  const copyBatch = useMutation({
    mutationFn: async (id: string) => copyCodes(await listUnusedBatchCodes(organizationId, id)),
    onError: (error) => toast.error(error.message),
  })
  const planNameByKey = new Map((plans.data?.rows ?? []).map((plan) => [plan.plan_key, plan.name]))
  const rows = query.data?.rows ?? []
  const available = rows.filter((row) => !row.disabled_at).map((row) => row.id)
  const selected = available.filter((id) => picked.includes(id))
  function changePage(value = 1) {
    setPage(value)
    setPicked([])
  }
  const batchItems: Record<string, string> = { all: "全部批次" }
  for (const b of batches.data ?? []) batchItems[b.batch_id] = b.batch_name + " · " + b.batch_id.slice(0, 6)
  return (
    <div className="space-y-4">
      <PageHeader
        title="激活码"
        description="按批次生成和分发激活码，查看兑换次数与有效期。"
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon data-icon="inline-start" />
            批量生成激活码
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Search
          label="搜索批次名或码段"
          value={search}
          onChange={(v) => {
            setSearch(v)
            changePage()
          }}
        />
        <Choice
          label="激活码批次"
          items={batchItems}
          value={batch}
          onChange={(v) => {
            setBatch(v)
            changePage()
          }}
        />
        <Choice
          label="激活码状态"
          items={{ all: "全部状态", ...codeStatuses }}
          value={status}
          onChange={(v) => {
            setStatus(v)
            changePage()
          }}
        />
        {batch !== "all" && (
          <Button variant="outline" disabled={copyBatch.isPending} onClick={() => copyBatch.mutate(batch)}>
            <CopyIcon data-icon="inline-start" />
            复制本批未核销码
          </Button>
        )}
        {batches.error && <p role="alert">{batches.error.message}</p>}
      </div>
      <SelectionBar
        count={selected.length}
        total={available.length}
        busy={false}
        onClear={() => setPicked([])}
      >
        <DisableCodes
          organizationId={organizationId}
          ids={selected}
          clear={() => setPicked([])}
          trigger={
            <Button size="sm" variant="destructive" disabled={!selected.length}>
              <BanIcon data-icon="inline-start" />
              批量停用
            </Button>
          }
        />
      </SelectionBar>
      <MemberTable
        query={query}
        page={page}
        setPage={changePage}
        columns={["激活码", "批次名", "套餐 / 天数", "已用 / 上限", "有效期", "状态"]}
        select={
          <Checkbox
            aria-label="选择本页"
            checked={!!available.length && available.length === selected.length}
            disabled={!available.length}
            indeterminate={selected.length > 0 && selected.length < available.length}
            onCheckedChange={(checked) => setPicked(checked ? available : [])}
          />
        }
      >
        {rows.map((row) => {
          const masked = maskCode(row.code)
          const checked = selected.includes(row.id)
          const state = codeStatus(row, query.dataUpdatedAt)
          return (
            <TableRow key={row.id} data-state={checked ? "selected" : undefined}>
              <TableCell className="pl-3">
                <Checkbox
                  aria-label={"选择 " + masked}
                  checked={checked}
                  disabled={!!row.disabled_at}
                  onCheckedChange={(on) =>
                    setPicked(on ? [...selected, row.id] : selected.filter((id) => id !== row.id))
                  }
                />
              </TableCell>
              <TableCell className="font-mono">{masked}</TableCell>
              <TableCell>
                {row.batch_name}
                <p className="text-xs text-muted-foreground">{row.batch_id.slice(0, 6)}</p>
              </TableCell>
              <TableCell>
                {planNameByKey.get(row.plan_key) ?? row.plan_key} · {row.duration_days} 天
              </TableCell>
              <TableCell>
                {row.redeemed_count} / {row.max_redemptions}
              </TableCell>
              <TableCell className="text-xs">
                {time(row.starts_at)}
                <p className="text-muted-foreground">
                  至 {row.expires_at ? time(row.expires_at) : "长期有效"}
                </p>
              </TableCell>
              <TableCell>
                <Badge variant={state === "disabled" ? "outline" : "secondary"}>{codeStatuses[state]}</Badge>
              </TableCell>
              <TableCell className="sticky right-0 bg-background text-right">
                <IconAction
                  tip="复制完整码"
                  label={"复制完整码 " + masked}
                  onClick={() => void copyCodes([row])}
                >
                  <CopyIcon />
                </IconAction>
                {!row.disabled_at && (
                  <DisableCodes
                    organizationId={organizationId}
                    ids={[row.id]}
                    trigger={
                      <IconAction tip="停用" label={"停用 " + masked} destructive>
                        <BanIcon />
                      </IconAction>
                    }
                  />
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </MemberTable>
      {creating && <GenerateCodes organizationId={organizationId} close={() => setCreating(false)} />}
    </div>
  )
}

function DisableCodes({
  organizationId,
  ids,
  trigger,
  clear,
}: {
  organizationId: string
  ids: string[]
  trigger: ReactElement
  clear?: () => void
}) {
  return (
    <ConfirmDeleteDialog
      trigger={trigger}
      title={`停用 ${ids.length} 个激活码？`}
      description="停用后将无法继续兑换。停用不影响已兑换的会员。"
      confirmLabel="确认停用"
      pendingLabel="停用中…"
      successMessage="激活码已停用。"
      mutationFn={async () => {
        await adminDisableRedemptionCodes(organizationId, ids)
        clear?.()
      }}
      invalidateKeys={[["members", "codes"]]}
    />
  )
}

function GenerateCodes({ organizationId, close }: { organizationId: string; close: () => void }) {
  const [pickedPlanKey, setPickedPlanKey] = useState("")
  const [generated, setGenerated] = useState<RedemptionCode[]>()
  const plans = useQuery({
    queryKey: ["members", "plans", organizationId],
    queryFn: () => listMembershipPlans(organizationId),
  })
  const grantablePlans = (plans.data?.rows ?? []).filter(isGrantablePlan)
  const effectivePlan =
    grantablePlans.find((plan) => plan.plan_key === pickedPlanKey) ??
    grantablePlans.find((plan) => plan.plan_key === "monthly") ??
    grantablePlans[0]
  const planItems = Object.fromEntries(
    grantablePlans.map((plan) => [
      plan.plan_key,
      plan.is_active ? plan.name : `${plan.name}（已停用）`,
    ])
  )

  if (generated)
    return (
      <MemberDialog
        title={`已生成 ${generated.length} 个激活码`}
        description="请妥善保管以下明文码，每行一个。"
        close={close}
      >
        <Textarea
          aria-label="本批激活码"
          className="max-h-64 font-mono"
          readOnly
          value={plaintext(generated)}
        />
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            完成
          </Button>
          <Button onClick={() => void copyCodes(generated)}>
            <CopyIcon data-icon="inline-start" />
            复制全部
          </Button>
        </DialogFooter>
      </MemberDialog>
    )
  return (
    <ActionForm
      title="批量生成激活码"
      description="留空时使用套餐天数，即时生效且长期有效。"
      close={close}
      confirm="确认生成"
      disabled={!effectivePlan}
      submit={async (data) => {
        if (!effectivePlan) throw new Error("请先在「套餐与权益」中配置可兑换的套餐。")
        const startsAt = data.get("start") ? new Date(String(data.get("start"))).toISOString() : null
        const expiresAt = data.get("end") ? new Date(String(data.get("end"))).toISOString() : null
        const batchName = String(data.get("name")).trim()
        if (!batchName) throw new Error("请填写批次名。")
        if (expiresAt && Date.parse(expiresAt) <= Math.max(Date.now(), startsAt ? Date.parse(startsAt) : 0))
          throw new Error("过期时间需晚于生效时间和当前时间。")
        const result = await adminCreateRedemptionCodes({
          organizationId,
          batchName,
          planKey: effectivePlan.plan_key,
          quantity: Number(data.get("quantity")),
          maxRedemptions: Number(data.get("limit")),
          durationDays: data.get("days") ? Number(data.get("days")) : null,
          startsAt,
          expiresAt,
        })
        setGenerated(result)
      }}
    >
      <FormInput label="批次名" name="name" maxLength={60} required />
      {plans.error && <p role="alert" className="text-sm text-destructive">{plans.error.message}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel>套餐</FieldLabel>
          {grantablePlans.length > 0 && effectivePlan ? (
            <Choice
              label="套餐"
              value={effectivePlan.plan_key}
              items={planItems}
              onChange={setPickedPlanKey}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              {plans.isPending ? "正在读取套餐…" : "暂无可生成激活码的套餐。"}
            </p>
          )}
        </Field>
        <FormInput
          label="自定义天数（选填）"
          name="days"
          type="number"
          min={1}
          max={3660}
          placeholder={effectivePlan?.duration_days ? `默认 ${effectivePlan.duration_days} 天` : undefined}
        />
        <FormInput
          label="数量（1–500）"
          name="quantity"
          type="number"
          min={1}
          max={500}
          defaultValue={1}
          required
        />
        <FormInput
          label="每码可用次数"
          name="limit"
          type="number"
          min={1}
          max={10000}
          defaultValue={1}
          required
        />
      </div>
      <FormInput label="生效时间（选填）" name="start" type="datetime-local" />
      <FormInput label="过期时间（选填）" name="end" type="datetime-local" />
    </ActionForm>
  )
}

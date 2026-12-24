import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"

import { PageHeader } from "@/components/page-header"
import { ConfirmDeleteDialog } from "@/components/shared/confirm-delete-dialog"
import { IconAction } from "@/components/shared/icon-action"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  STANDARD_ENTITLEMENT_FIELDS,
  money,
  time,
  toCents,
  type MembershipPlan,
} from "./contracts"
import { adminDeleteMembershipPlan, adminUpsertMembershipPlan, listMembershipPlans } from "./service"
import { ActionForm, FormInput, MembershipAccess } from "./shared"

type EditingState = { mode: "create" } | { mode: "edit"; plan: MembershipPlan }

const PLAN_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const STANDARD_ENTITLEMENT_KEYS = new Set<string>(STANDARD_ENTITLEMENT_FIELDS.map((field) => field.key))

export function MembershipPlansPage() {
  return (
    <MembershipAccess title="套餐与权益">
      {(organizationId, owner) => <Plans organizationId={organizationId} owner={owner} />}
    </MembershipAccess>
  )
}

function Plans({ organizationId, owner }: { organizationId: string; owner: boolean }) {
  const [editing, setEditing] = useState<EditingState>()
  const query = useQuery({
    queryKey: ["members", "plans", organizationId],
    queryFn: () => listMembershipPlans(organizationId),
  })
  const rows = query.data?.rows ?? []
  const nextSortOrder = Math.min(9999, rows.reduce((max, item) => Math.max(max, item.sort_order), 0) + 10)

  return (
    <div className="space-y-4">
      <PageHeader
        title="套餐与权益"
        description="配置读者站展示的多档套餐（如免费 0 元、月度 29 元、年度 269 元或自定义档位）、权益清单与上架状态。"
        actions={
          owner ? (
            <Button onClick={() => setEditing({ mode: "create" })}>
              <PlusIcon data-icon="inline-start" />
              新建套餐
            </Button>
          ) : undefined
        }
      />

      {!owner && (
        <Alert>
          <AlertDescription>
            当前账号为只读查看；仅组织所有者（Owner）可新增、修改或删除套餐与权益。
          </AlertDescription>
        </Alert>
      )}

      {query.error ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          {query.error.message}
          <Button variant="outline" onClick={() => void query.refetch()}>
            重试
          </Button>
        </div>
      ) : query.isPending ? (
        <Spinner />
      ) : (
        <div className="overflow-hidden rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">排序</TableHead>
                <TableHead>套餐名称 / 标识</TableHead>
                <TableHead>价格 / 周期</TableHead>
                <TableHead>权益摘要</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>更新时间</TableHead>
                {owner && <TableHead className="sticky right-0 bg-background pr-3 text-right">操作</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((plan) => {
                const comparisonCount = Object.values(plan.entitlements ?? {}).filter((value) =>
                  typeof value === "number" ? true : typeof value === "string" && value.trim().length > 0
                ).length
                const preview = plan.benefits.slice(0, 2).join("；")
                return (
                  <TableRow key={plan.plan_key}>
                    <TableCell className="tabular-nums text-muted-foreground">{plan.sort_order}</TableCell>
                    <TableCell className="max-w-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{plan.name}</span>
                        {plan.is_highlighted && <Badge variant="default">推荐</Badge>}
                        {plan.badge && <Badge variant="secondary">{plan.badge}</Badge>}
                      </div>
                      <code className="text-xs text-muted-foreground">{plan.plan_key}</code>
                      {plan.tagline && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{plan.tagline}</p>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="tabular-nums font-medium">
                        {plan.amount_cents === 0 ? "¥0（免费）" : money(plan.amount_cents)}
                        {plan.billing_label && (
                          <span className="ml-1 font-normal text-muted-foreground">{plan.billing_label}</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {plan.duration_days ? `${plan.duration_days} 天` : "永久"}
                      </p>
                    </TableCell>
                    <TableCell className="max-w-sm">
                      <p className="text-sm">
                        {plan.benefits.length} 项卡片权益
                        <span className="ml-2 text-xs text-muted-foreground">对比字段 {comparisonCount} 项</span>
                      </p>
                      {preview && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{preview}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={plan.is_active ? "default" : "outline"}>
                        {plan.is_active ? "已上架" : "已停用"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {time(plan.updated_at)}
                    </TableCell>
                    {owner && (
                      <TableCell className="sticky right-0 bg-background text-right whitespace-nowrap">
                        <IconAction
                          tip="编辑套餐"
                          label={`编辑套餐 ${plan.name}`}
                          onClick={() => setEditing({ mode: "edit", plan })}
                        >
                          <PencilIcon />
                        </IconAction>
                        <ConfirmDeleteDialog
                          trigger={
                            <IconAction tip="删除套餐" destructive label={`删除套餐 ${plan.name}`}>
                              <Trash2Icon />
                            </IconAction>
                          }
                          title={`删除套餐「${plan.name}」？`}
                          description="仅无订单和激活码引用的套餐可删除；若已有历史记录请取消删除，改为编辑并关闭「上架」。"
                          mutationFn={() => adminDeleteMembershipPlan(organizationId, plan.plan_key)}
                          invalidateKeys={[["members"]]}
                          successMessage="套餐已删除。"
                        />
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {rows.length === 0 && (
            <Empty>
              <EmptyTitle>暂未配置套餐</EmptyTitle>
              <EmptyDescription>点击右上角「新建套餐」添加读者站展示的会员方案。</EmptyDescription>
            </Empty>
          )}
        </div>
      )}

      {editing && owner && (
        <PlanEditorDialog
          key={editing.mode === "edit" ? editing.plan.plan_key : "create"}
          organizationId={organizationId}
          mode={editing.mode}
          plan={editing.mode === "edit" ? editing.plan : undefined}
          defaultSortOrder={nextSortOrder}
          close={() => setEditing(undefined)}
        />
      )}
    </div>
  )
}

function parseOptionalDuration(raw: string, amountCents: number): number | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    if (amountCents > 0) throw new Error("付费套餐必须设置有效天数（1 到 3660 天）。")
    return null
  }
  const days = Number(trimmed)
  if (!Number.isInteger(days) || days < 1 || days > 3660) {
    throw new Error("有效天数需为 1 到 3660 之间的整数。")
  }
  return days
}

function parseSortOrder(raw: string): number {
  const value = Number(raw.trim())
  if (!raw.trim() || !Number.isInteger(value) || value < 0 || value > 9999) {
    throw new Error("排序号需为 0 到 9999 之间的整数。")
  }
  return value
}

function PlanEditorDialog({
  organizationId,
  mode,
  plan,
  defaultSortOrder,
  close,
}: {
  organizationId: string
  mode: "create" | "edit"
  plan?: MembershipPlan
  defaultSortOrder: number
  close: () => void
}) {
  const [planKey, setPlanKey] = useState(plan?.plan_key ?? "")
  const [name, setName] = useState(plan?.name ?? "")
  const [sortOrder, setSortOrder] = useState(String(plan?.sort_order ?? defaultSortOrder))
  const [amount, setAmount] = useState(plan ? (plan.amount_cents / 100).toFixed(2) : "0.00")
  const [durationDays, setDurationDays] = useState(plan?.duration_days != null ? String(plan.duration_days) : "")
  const [billingLabel, setBillingLabel] = useState(plan?.billing_label ?? "")
  const [badge, setBadge] = useState(plan?.badge ?? "")
  const [tagline, setTagline] = useState(plan?.tagline ?? "")
  const [isHighlighted, setIsHighlighted] = useState(plan?.is_highlighted ?? false)
  const [isActive, setIsActive] = useState(plan?.is_active ?? true)
  const [benefits, setBenefits] = useState<string[]>(plan?.benefits ?? [])
  const [entitlements, setEntitlements] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      STANDARD_ENTITLEMENT_FIELDS.map((field) => {
        const value = plan?.entitlements?.[field.key]
        return [
          field.key,
          typeof value === "number" ? String(value) : typeof value === "string" ? value : "",
        ]
      })
    )
  )

  function moveBenefit(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= benefits.length) return
    const next = [...benefits]
    ;[next[index], next[target]] = [next[target], next[index]]
    setBenefits(next)
  }

  return (
    <ActionForm
      title={mode === "create" ? "新建套餐" : `编辑套餐：${plan?.name ?? ""}`}
      description="保存后即时同步读者站展示。新价格仅影响后续新创建的订单，不会修改历史订单。"
      close={close}
      confirm={mode === "create" ? "创建套餐" : "保存套餐"}
      contentClassName="sm:max-w-2xl"
      submit={async () => {
        const normalizedKey = planKey.trim()
        if (normalizedKey.length < 1 || normalizedKey.length > 40 || !PLAN_KEY_PATTERN.test(normalizedKey)) {
          throw new Error("套餐标识需为 1 到 40 位小写字母、数字或连字符。")
        }
        const normalizedName = name.trim()
        if (normalizedName.length < 1 || normalizedName.length > 40) {
          throw new Error("套餐名称需为 1 到 40 个字符。")
        }
        const amountCents = toCents(amount)
        const parsedDays = parseOptionalDuration(durationDays, amountCents)
        const parsedSort = parseSortOrder(sortOrder)
        const cleanedBenefits = benefits.map((item) => item.trim()).filter(Boolean)
        if (cleanedBenefits.length > 20) throw new Error("权益列表最多 20 项。")
        if (cleanedBenefits.some((item) => item.length > 160)) {
          throw new Error("每项权益不能超过 160 个字符。")
        }

        const nextEntitlements: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(plan?.entitlements ?? {})) {
          if (!STANDARD_ENTITLEMENT_KEYS.has(key)) nextEntitlements[key] = value
        }
        for (const field of STANDARD_ENTITLEMENT_FIELDS) {
          const text = (entitlements[field.key] ?? "").trim()
          if (text) nextEntitlements[field.key] = text
        }

        await adminUpsertMembershipPlan({
          organization_id: organizationId,
          plan_key: normalizedKey,
          name: normalizedName,
          amount_cents: amountCents,
          duration_days: parsedDays,
          billing_label: billingLabel.trim(),
          tagline: tagline.trim(),
          badge: badge.trim(),
          benefits: cleanedBenefits,
          entitlements: nextEntitlements,
          sort_order: parsedSort,
          is_highlighted: isHighlighted,
          is_active: isActive,
        })
        return "套餐与权益已保存。"
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="plan-key-input">套餐标识</FieldLabel>
          <Input
            id="plan-key-input"
            value={planKey}
            onChange={(event) => setPlanKey(event.target.value)}
            placeholder="例如 quarterly"
            maxLength={40}
            disabled={mode === "edit"}
            required
          />
          <FieldDescription>小写字母、数字和连字符，例如 free / monthly / quarterly</FieldDescription>
        </Field>
        <FormInput
          label="套餐名称"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="例如 星火季度会员"
          maxLength={40}
          required
        />
        <FormInput
          label="价格（元）"
          type="number"
          min={0}
          max={100000}
          step="0.01"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
        <Field>
          <FieldLabel htmlFor="plan-duration-input">有效天数</FieldLabel>
          <Input
            id="plan-duration-input"
            type="number"
            min={1}
            max={3660}
            value={durationDays}
            onChange={(event) => setDurationDays(event.target.value)}
            placeholder="0 元档可留空表示永久"
          />
          <FieldDescription>留空表示永久有效；付费套餐必填</FieldDescription>
        </Field>
        <FormInput
          label="计费单位文案"
          value={billingLabel}
          onChange={(event) => setBillingLabel(event.target.value)}
          placeholder="例如 / 月、/ 季、/ 永久"
          maxLength={30}
        />
        <FormInput
          label="排序号"
          type="number"
          min={0}
          max={9999}
          value={sortOrder}
          onChange={(event) => setSortOrder(event.target.value)}
          required
        />
        <FormInput
          label="角标文案"
          value={badge}
          onChange={(event) => setBadge(event.target.value)}
          placeholder="例如 推荐 · 省 ¥79"
          maxLength={40}
        />
        <FormInput
          label="一句话定位"
          value={tagline}
          onChange={(event) => setTagline(event.target.value)}
          placeholder="展示在读者站套餐标题下方"
          maxLength={160}
        />
      </div>

      <div className="flex flex-wrap gap-6 pt-1">
        <Field orientation="horizontal">
          <Switch
            id="plan-highlighted"
            checked={isHighlighted}
            onCheckedChange={setIsHighlighted}
          />
          <FieldLabel htmlFor="plan-highlighted">推荐高亮</FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <Switch id="plan-active" checked={isActive} onCheckedChange={setIsActive} />
          <FieldLabel htmlFor="plan-active">上架到读者站</FieldLabel>
        </Field>
      </div>

      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">卡片权益清单（最多 20 项）</p>
            <p className="text-xs text-muted-foreground">按顺序展示在读者站会员价格卡中。</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={benefits.length >= 20}
            onClick={() => setBenefits((prev) => [...prev, ""])}
          >
            <PlusIcon data-icon="inline-start" />
            添加权益项
          </Button>
        </div>
        {benefits.length === 0 ? (
          <p className="text-xs text-muted-foreground">暂未添加卡片权益项。</p>
        ) : (
          <div className="space-y-2">
            {benefits.map((item, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  aria-label={`权益项 ${index + 1}`}
                  value={item}
                  onChange={(event) =>
                    setBenefits((prev) =>
                      prev.map((current, idx) => (idx === index ? event.target.value : current))
                    )
                  }
                  placeholder={`输入第 ${index + 1} 项权益说明`}
                  maxLength={160}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`上移权益项 ${index + 1}`}
                  disabled={index === 0}
                  onClick={() => moveBenefit(index, -1)}
                >
                  <ArrowUpIcon />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`下移权益项 ${index + 1}`}
                  disabled={index === benefits.length - 1}
                  onClick={() => moveBenefit(index, 1)}
                >
                  <ArrowDownIcon />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`删除权益项 ${index + 1}`}
                  onClick={() => setBenefits((prev) => prev.filter((_, idx) => idx !== index))}
                >
                  <Trash2Icon />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3 border-t pt-4">
        <div>
          <p className="text-sm font-medium">读者站对比表与权益说明</p>
          <p className="text-xs text-muted-foreground">留空的字段在对比表中显示为「—」，不影响原有自定义扩展字段。</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {STANDARD_ENTITLEMENT_FIELDS.map((field) => (
            <FormInput
              key={field.key}
              label={field.label}
              value={entitlements[field.key] ?? ""}
              onChange={(event) =>
                setEntitlements((prev) => ({ ...prev, [field.key]: event.target.value }))
              }
              placeholder={field.placeholder}
            />
          ))}
        </div>
      </div>
    </ActionForm>
  )
}

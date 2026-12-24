import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { Field, FieldLabel } from "@/components/ui/field"
import {
  isGrantablePlan,
  money,
  toCents,
  type OrganizationMemberAccount,
} from "./contracts"
import {
  adminGrantMembership,
  adminRevokeMembership,
  listMembershipPlans,
  listRevocableOrders,
} from "./service"
import { ActionForm, Choice, FormInput } from "./shared"

function accountDescription(account: OrganizationMemberAccount) {
  const name = account.profiles?.display_name ?? account.user_id.slice(0, 8)
  const email = account.profiles?.email ?? "—"
  return `${name} · ${email}`
}

export function GrantMembershipDialog({
  account,
  idempotencyKey,
  close,
}: {
  account: OrganizationMemberAccount
  idempotencyKey: string
  close: () => void
}) {
  const [pickedPlanKey, setPickedPlanKey] = useState<string>("")
  const plans = useQuery({
    queryKey: ["members", "plans", account.organization_id],
    queryFn: () => listMembershipPlans(account.organization_id),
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

  return (
    <ActionForm
      title="开通 / 延期"
      description={accountDescription(account)}
      close={close}
      confirm="确认开通 / 延期"
      disabled={!effectivePlan}
      submit={async (data) => {
        if (!effectivePlan) throw new Error("当前没有可用于开通或延期的会员套餐。")
        await adminGrantMembership({
          organizationId: account.organization_id,
          userId: account.user_id,
          planKey: effectivePlan.plan_key,
          idempotencyKey,
          days: Number(data.get("days")),
          amountCents: toCents(String(data.get("amount"))),
          note: String(data.get("note")),
        })
        return "会员期限已更新。"
      }}
    >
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
            {plans.isPending ? "正在读取套餐…" : "暂无可开通的套餐（需为付费套餐或设置有效天数）。"}
          </p>
        )}
      </Field>
      {plans.error && <p role="alert" className="text-sm text-destructive">{plans.error.message}</p>}
      {effectivePlan && (
        <FormInput
          key={effectivePlan.plan_key}
          label="天数"
          type="number"
          name="days"
          min={1}
          max={3660}
          required
          defaultValue={effectivePlan.duration_days ?? 30}
        />
      )}
      <FormInput
        label="实收金额（元）"
        name="amount"
        type="number"
        min={0}
        max={100000}
        step="0.01"
        defaultValue="0"
        required
      />
      <FormInput label="备注" name="note" maxLength={500} />
    </ActionForm>
  )
}

export function RevokeMembershipDialog({
  account,
  close,
}: {
  account: OrganizationMemberAccount
  close: () => void
}) {
  const [note, setNote] = useState("")
  const orders = useQuery({
    queryKey: ["members", "revocable", account.organization_id, account.user_id],
    queryFn: () => listRevocableOrders(account.organization_id, account.user_id),
    gcTime: 0,
    staleTime: 0,
  })
  const rows = orders.data ?? []
  const total = rows.reduce((sum, o) => sum + o.amount_cents, 0)

  return (
    <ActionForm
      title="撤销会员"
      description={accountDescription(account)}
      close={close}
      confirm="确认撤销"
      destructive
      disabled={!note.trim() || !rows.length || orders.isFetching || orders.isError}
      submit={async () => {
        const result = await adminRevokeMembership(account.organization_id, account.user_id, note.trim())
        return `已撤销 ${result.revoked_orders} 笔订单，待退 ${money(result.refund_due_cents)}。请在支付商户后台人工退款。`
      }}
    >
      {orders.isPending ? (
        <p>正在核对订单…</p>
      ) : orders.error ? (
        <p role="alert" className="text-sm text-destructive">{orders.error.message}</p>
      ) : (
        <div className="space-y-2">
          <p className="font-medium">
            受影响的订单 {rows.length} 笔 · 待退 {money(total)}
          </p>
          <ul className="max-h-44 overflow-auto text-xs">
            {rows.map((o) => (
              <li className="flex justify-between py-1" key={o.id}>
                <span>
                  {o.order_no} · {o.plan_name}
                </span>
                {money(o.amount_cents)}
              </li>
            ))}
          </ul>
          <p className="text-destructive">将收回所有未到期权益（含续期），请在支付商户后台人工退款。</p>
        </div>
      )}
      <FormInput
        label="撤销原因"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        required
        maxLength={500}
      />
    </ActionForm>
  )
}

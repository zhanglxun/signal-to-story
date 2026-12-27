import { getSupabaseClient } from "@/lib/supabase"
import {
  DAY,
  PAGE_SIZE,
  membershipError,
  type AccountGroup,
  type OrganizationMemberAccount,
  type MembershipPlan,
  type UpsertMembershipPlanInput,
  type MembershipOrder,
  type RedemptionCode,
  type PlanKey,
  type OrderResult,
  type Revocation,
  type readerStatuses,
  type codeStatuses,
} from "./contracts"

function db() {
  const client = getSupabaseClient()
  if (!client) throw new Error("Supabase 尚未配置。")
  return client
}

type Page<T> = { rows: T[]; totalCount: number }
type Filters<S> = { organizationId: string; page: number; search?: string; status?: S | "all" }
type Response = { data: unknown; count: number | null; error: { code: string; message: string } | null }
async function readPage<T>(query: PromiseLike<Response>): Promise<Page<T>> {
  const { data, count, error } = await query
  if (error) throw new Error(membershipError(error))
  return { rows: (data ?? []) as T[], totalCount: count ?? 0 }
}
function range(page: number): [number, number] {
  const first = (page - 1) * PAGE_SIZE
  return [first, first + PAGE_SIZE - 1]
}
// PostgREST's or() accepts raw syntax. Quote values so punctuation cannot add another predicate.
function contains(value: string) {
  return JSON.stringify("%" + value.trim().replace(/[\\%_]/g, "\\$&") + "%")
}

export type OrganizationAccountFilters = Filters<keyof typeof readerStatuses> & {
  accountGroup?: AccountGroup | "all"
  includeOrders?: boolean
}
export function listOrganizationAccounts({
  organizationId,
  page,
  search,
  status,
  accountGroup,
  includeOrders = true,
}: OrganizationAccountFilters) {
  const now = new Date()
  const instant = now.toISOString()
  const select = includeOrders
    ? "organization_id, user_id, role, created_at, membership_expires_at, last_seen_at, profiles!inner(email, display_name, status), current_orders:membership_orders(plan_name)"
    : "organization_id, user_id, role, created_at, membership_expires_at, last_seen_at, profiles!inner(email, display_name, status)"
  const q = db()
    .from("organization_members")
    .select(select, { count: "exact" })
    .eq("organization_id", organizationId)
  if (includeOrders) {
    q.eq("current_orders.status", "paid")
      .lte("current_orders.period_starts_at", instant)
      .gt("current_orders.period_ends_at", instant)
  }
  if (accountGroup === "admin") q.in("role", ["owner", "admin"])
  else if (accountGroup === "staff") q.neq("role", "reader")
  else if (accountGroup === "reader") q.eq("role", "reader")
  if (status === "never") q.is("membership_expires_at", null)
  if (status === "expired") q.lte("membership_expires_at", instant)
  if (status === "active" || status === "expiring") q.gt("membership_expires_at", instant)
  if (status === "expiring") q.lte("membership_expires_at", new Date(now.getTime() + 7 * DAY).toISOString())
  if (search?.trim()) {
    q.or("email.ilike." + contains(search) + ",display_name.ilike." + contains(search), {
      referencedTable: "profiles",
    })
  }
  return readPage<OrganizationMemberAccount>(
    q
      .order("created_at", { ascending: false })
      .order("user_id")
      .range(...range(page))
  )
}

type OrderFilters = Filters<MembershipOrder["status"]> & {
  channel?: MembershipOrder["channel"] | "all"
  userId?: string
  endsAfter?: string
}
export function listMembershipOrders({
  organizationId,
  page,
  search,
  status,
  channel,
  userId,
  endsAfter,
}: OrderFilters) {
  const now = new Date().toISOString()
  const q = db()
    .from("membership_orders")
    .select("*, reader:profiles(display_name,email)", { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("order_kind", "subscription")
  if (userId) q.eq("user_id", userId)
  if (channel && channel !== "all") q.eq("channel", channel)
  if (endsAfter) q.gt("period_ends_at", endsAfter)
  if (status === "expired") q.or("status.eq.expired,and(status.eq.pending,expires_at.lte." + now + ")")
  else if (status && status !== "all") {
    q.eq("status", status)
    if (status === "pending") q.gt("expires_at", now)
  }
  if (search?.trim())
    q.or("order_no.ilike." + contains(search) + ",external_trade_no.ilike." + contains(search))
  return readPage<MembershipOrder>(
    q
      .order("created_at", { ascending: false })
      .order("id")
      .range(...range(page))
  )
}

export function listMembershipPlans(organizationId: string) {
  return readPage<MembershipPlan>(
    db()
      .from("membership_plans")
      .select("*", { count: "exact" })
      .eq("organization_id", organizationId)
      .order("sort_order", { ascending: true })
      .order("plan_key", { ascending: true })
      .range(0, 99)
  )
}

const codeTable = "membership_redemption_codes"
type Batch = Pick<RedemptionCode, "batch_id" | "batch_name" | "created_at">
// All codes in one batch share these fields. Seek past the last batch, skipping duplicates
// without loading the plaintext codes (or every page of a large batch).
export async function listCodeBatches(organizationId: string) {
  const batches = new Map<string, Batch>()
  let cursor: string | undefined
  for (;;) {
    const q = db()
      .from(codeTable)
      .select("batch_id,batch_name,created_at", { count: "exact" })
      .eq("organization_id", organizationId)
      .order("batch_id")
    if (cursor) q.gt("batch_id", cursor)
    const { rows, totalCount } = await readPage<Batch>(q.range(...range(1)))
    for (const batch of rows) batches.set(batch.batch_id, batch)
    if (!rows.length || totalCount <= rows.length) break
    cursor = rows.at(-1)?.batch_id
  }
  return [...batches.values()].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

type CodeFilters = Filters<keyof typeof codeStatuses> & { batchId?: string }
export async function listRedemptionCodes({ organizationId, page, search, status, batchId }: CodeFilters) {
  const now = new Date().toISOString()
  function baseQuery(head = false) {
    const q = db().from(codeTable).select("*", { count: "exact", head }).eq("organization_id", organizationId)
    if (batchId) q.eq("batch_id", batchId)
    if (search?.trim()) {
      const segment = search.replace(/[-\s]/g, "")
      q.or("batch_name.ilike." + contains(search) + (segment ? ",code.ilike." + contains(segment) : ""))
    }
    if (status === "disabled") q.not("disabled_at", "is", null)
    else if (status && status !== "all") {
      q.is("disabled_at", null)
      if (status === "scheduled") q.gt("starts_at", now)
      else if (status === "expired") q.lte("expires_at", now)
      else {
        q.lte("starts_at", now).or("expires_at.is.null,expires_at.gt." + now)
        if (status === "unused") q.eq("redeemed_count", 0)
      }
    }
    return q.order("created_at", { ascending: false }).order("id")
  }
  if (status !== "partial" && status !== "exhausted")
    return readPage<RedemptionCode>(baseQuery().range(...range(page)))

  // PostgREST cannot compare two columns. Look up distinct limits, then match
  // each limit on the server before range/count. Bound the size of each OR.
  const rows: RedemptionCode[] = []
  let totalCount = 0
  let after = 0
  for (;;) {
    const q = db()
      .from(codeTable)
      .select("max_redemptions", { count: "exact" })
      .eq("organization_id", organizationId)
      .gt("max_redemptions", after)
      .order("max_redemptions")
    if (batchId) q.eq("batch_id", batchId)
    const limits = await readPage<Pick<RedemptionCode, "max_redemptions">>(q.range(...range(1)))
    if (!limits.rows.length) break
    const distinct = [...new Set(limits.rows.map((row) => row.max_redemptions))]
    const operator = status === "partial" ? "lt" : "eq"
    const predicates = distinct.map((n) => `and(max_redemptions.eq.${n},redeemed_count.${operator}.${n})`)
    const filtered = (head = false) => baseQuery(head).gt("redeemed_count", 0).or(predicates.join(","))
    const offset = Math.max(0, (page - 1) * PAGE_SIZE - totalCount)
    // A range beyond a group's last row returns HTTP 416. Count skipped groups
    // before requesting an offset, and never fetch plaintext past the visible page.
    const count =
      offset || rows.length === PAGE_SIZE
        ? (await readPage<never>(filtered(true).range(...range(1)))).totalCount
        : undefined
    if (count !== undefined && (offset >= count || rows.length === PAGE_SIZE)) {
      totalCount += count
    } else {
      const next = await readPage<RedemptionCode>(
        filtered().range(offset, offset + PAGE_SIZE - rows.length - 1)
      )
      totalCount += next.totalCount
      rows.push(...next.rows)
    }
    if (limits.totalCount <= limits.rows.length) break
    after = distinct[distinct.length - 1]
  }
  return { rows, totalCount }
}

async function collect<T>(read: (page: number) => Promise<Page<T>>) {
  const result: T[] = []
  for (let page = 1; ; page++) {
    const { rows, totalCount } = await read(page)
    result.push(...rows)
    if (!rows.length || result.length >= totalCount) return result
  }
}
export function listRevocableOrders(organizationId: string, userId: string) {
  const endsAfter = new Date().toISOString()
  return collect((page) => listMembershipOrders({ organizationId, userId, status: "paid", endsAfter, page }))
}
export async function listUnusedBatchCodes(organizationId: string, batchId: string) {
  const rows = await collect((page) => listRedemptionCodes({ organizationId, batchId, page }))
  return rows.filter((row) => !row.disabled_at && row.redeemed_count < row.max_redemptions)
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args)
  if (error) throw new Error(membershipError(error))
  return data as T
}
export function adminGrantMembership(input: {
  organizationId: string
  userId: string
  planKey: PlanKey
  days: number
  idempotencyKey: string
  amountCents: number
  note: string
}) {
  return rpc<OrderResult>("admin_grant_membership", {
    p_organization_id: input.organizationId,
    p_user_id: input.userId,
    p_plan_key: input.planKey,
    p_days: input.days,
    p_idempotency_key: input.idempotencyKey,
    p_amount_cents: input.amountCents,
    p_note: input.note.trim(),
  })
}
export function adminConfirmMembershipOrder(orderId: string, externalTradeNo: string, note: string) {
  return rpc<OrderResult>("admin_confirm_membership_order", {
    p_order_id: orderId,
    p_external_trade_no: externalTradeNo.trim() || null,
    p_note: note.trim(),
  })
}
export function adminCloseMembershipOrder(orderId: string, note = "") {
  return rpc<OrderResult>("admin_close_membership_order", { p_order_id: orderId, p_note: note })
}
export function adminRevokeMembership(organizationId: string, userId: string, note: string) {
  return rpc<Revocation>("admin_revoke_membership", {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_note: note.trim(),
  })
}
export function adminCreateRedemptionCodes(input: {
  organizationId: string
  batchName: string
  planKey: PlanKey
  quantity: number
  maxRedemptions: number
  startsAt: string | null
  expiresAt: string | null
  durationDays: number | null
}) {
  return rpc<RedemptionCode[]>("admin_create_redemption_codes", {
    p_organization_id: input.organizationId,
    p_batch_name: input.batchName.trim(),
    p_plan_key: input.planKey,
    p_quantity: input.quantity,
    p_max_redemptions: input.maxRedemptions,
    p_starts_at: input.startsAt,
    p_expires_at: input.expiresAt,
    p_duration_days: input.durationDays,
  })
}
export function adminDisableRedemptionCodes(organizationId: string, ids: string[]) {
  return rpc<number>("admin_disable_redemption_codes", { p_organization_id: organizationId, p_code_ids: ids })
}
export function adminUpsertMembershipPlan(plan: UpsertMembershipPlanInput) {
  return rpc<MembershipPlan>("admin_upsert_membership_plan", {
    p_organization_id: plan.organization_id,
    p_plan_key: plan.plan_key.trim(),
    p_name: plan.name.trim(),
    p_amount_cents: plan.amount_cents,
    p_duration_days: plan.duration_days,
    p_billing_label: plan.billing_label.trim(),
    p_tagline: plan.tagline.trim(),
    p_badge: plan.badge.trim(),
    p_benefits: plan.benefits,
    p_entitlements: plan.entitlements,
    p_sort_order: plan.sort_order,
    p_is_highlighted: plan.is_highlighted,
    p_is_active: plan.is_active,
  })
}
export function adminDeleteMembershipPlan(organizationId: string, planKey: string) {
  return rpc<void>("admin_delete_membership_plan", {
    p_organization_id: organizationId,
    p_plan_key: planKey,
  })
}

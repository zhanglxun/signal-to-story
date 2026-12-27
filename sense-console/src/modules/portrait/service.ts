import { getSupabaseClient } from "@/lib/supabase"
import { uploadManagedImage } from "@/services/object-storage-service"
import type {
  PortraitAssetRef,
  PortraitChannel,
  PortraitCliKey,
  PortraitFulfillmentStatus,
  PortraitJobSummary,
  PortraitOrder,
  PortraitOrderPayload,
  PortraitPayStatus,
  PortraitStyle,
  PortraitStyleMeta,
} from "./contracts"

function db() {
  const client = getSupabaseClient()
  if (!client) throw new Error("Supabase 尚未配置。")
  return client
}

type StyleRow = {
  id: number
  organization_id: string
  style_key: string | null
  title: string
  prompt_text: string
  negative_prompt: string | null
  example_image_url: string | null
  example_asset_id: number | null
  status: "inbox" | "curated" | "archived"
  notes: string | null
  style_meta: PortraitStyleMeta | null
  updated_at: string
}

type OrderRow = {
  id: string
  organization_id: string
  order_no: string
  plan_name: string
  amount_cents: number
  channel: PortraitChannel
  status: PortraitPayStatus
  external_trade_no: string | null
  fulfillment_status: PortraitFulfillmentStatus | null
  fulfillment_payload: PortraitOrderPayload | null
  paid_at: string | null
  created_at: string
  updated_at: string
}

function mapStyle(row: StyleRow): PortraitStyle {
  return {
    id: row.id,
    organizationId: row.organization_id,
    styleKey: row.style_key,
    title: row.title,
    promptText: row.prompt_text,
    negativePrompt: row.negative_prompt,
    exampleImageUrl: row.example_image_url,
    exampleAssetId: row.example_asset_id,
    status: row.status,
    notes: row.notes,
    styleMeta: row.style_meta ?? {},
    updatedAt: row.updated_at,
  }
}

function mapOrder(row: OrderRow): PortraitOrder {
  return {
    id: row.id,
    organizationId: row.organization_id,
    orderNo: row.order_no,
    planName: row.plan_name,
    amountCents: row.amount_cents,
    channel: row.channel,
    status: row.status,
    externalTradeNo: row.external_trade_no,
    fulfillmentStatus: row.fulfillment_status ?? "pending_input",
    payload: row.fulfillment_payload ?? {},
    paidAt: row.paid_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// ── Style Library (prompt_examples with usage_type = 'portrait_style') ───────────────────────────

const STYLE_COLUMNS =
  "id, organization_id, style_key, title, prompt_text, negative_prompt, example_image_url, example_asset_id, status, notes, style_meta, updated_at"

export async function listPortraitStyles(organizationId: string): Promise<PortraitStyle[]> {
  const { data, error } = await db()
    .from("prompt_examples")
    .select(STYLE_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("usage_type", "portrait_style")
    .order("updated_at", { ascending: false })
    .limit(100)
  if (error) throw new Error(error.message || "无法读取风格库。")
  return ((data ?? []) as unknown as StyleRow[]).map(mapStyle)
}

export async function seedPortraitStyles(organizationId: string): Promise<number> {
  const { data, error } = await db().rpc("seed_portrait_styles", { p_organization_id: organizationId })
  if (error) throw new Error(error.message || "初始化内置风格失败。")
  return Number(data ?? 0)
}

export interface UpsertPortraitStyleInput {
  id?: number
  organizationId: string
  styleKey: string
  title: string
  promptText: string
  negativePrompt?: string
  exampleImageUrl?: string
  status: "inbox" | "curated" | "archived"
  notes?: string
  styleMeta: PortraitStyleMeta
}

export async function savePortraitStyle(input: UpsertPortraitStyleInput): Promise<PortraitStyle> {
  const supabase = db()
  const key = input.styleKey.trim().toLowerCase()
  const base = {
    title: input.title.trim(),
    prompt_text: input.promptText.trim(),
    negative_prompt: input.negativePrompt?.trim() || null,
    example_image_url: input.exampleImageUrl?.trim() || null,
    status: input.status,
    notes: input.notes?.trim() || null,
    usage_type: "portrait_style",
    style_key: key || null,
    style_meta: input.styleMeta,
    tags: ["portrait-style", ...(key ? [key] : [])],
    visibility: "shared",
    origin_type: "self_created",
  }

  if (input.id) {
    const { data, error } = await supabase
      .from("prompt_examples")
      .update(base)
      .eq("id", input.id)
      .eq("organization_id", input.organizationId)
      .eq("usage_type", "portrait_style")
      .select(STYLE_COLUMNS)
      .single()
    if (error) throw new Error(error.message || "更新风格失败。")
    return mapStyle(data as unknown as StyleRow)
  }

  const { data: userRes } = await supabase.auth.getUser()
  if (!userRes.user) throw new Error("登录会话已失效，请重新登录。")
  const { data, error } = await supabase
    .from("prompt_examples")
    .insert({
      ...base,
      organization_id: input.organizationId,
      created_by: userRes.user.id,
      updated_by: userRes.user.id,
    })
    .select(STYLE_COLUMNS)
    .single()
  if (error) throw new Error(error.message || "创建风格失败。")
  return mapStyle(data as unknown as StyleRow)
}

export async function deletePortraitStyle(organizationId: string, styleId: number): Promise<void> {
  const { error } = await db()
    .from("prompt_examples")
    .delete()
    .eq("id", styleId)
    .eq("organization_id", organizationId)
    .eq("usage_type", "portrait_style")
  if (error) throw new Error(error.message || "删除风格失败。")
}

export async function uploadPortraitStyleCover(organizationId: string, file: File): Promise<string> {
  const stored = await uploadManagedImage({ organizationId, purpose: "portrait_style", file })
  if (!stored.publicUrl) throw new Error("七牛云未返回公开访问地址，请检查 QINIU_PUBLIC_DOMAIN 配置。")
  return stored.publicUrl
}

// ── Portrait Orders (membership_orders with order_kind = 'portrait') ─────────────────────────────

const ORDER_COLUMNS =
  "id, organization_id, order_no, plan_name, amount_cents, channel, status, external_trade_no, fulfillment_status, fulfillment_payload, paid_at, created_at, updated_at"

export async function listPortraitOrders(filters: {
  organizationId: string
  search?: string
  channel?: PortraitChannel | "all"
  fulfillmentStatus?: PortraitFulfillmentStatus | "all"
}): Promise<PortraitOrder[]> {
  let q = db()
    .from("membership_orders")
    .select(ORDER_COLUMNS)
    .eq("organization_id", filters.organizationId)
    .eq("order_kind", "portrait")
    .order("created_at", { ascending: false })
    .limit(100)

  if (filters.channel && filters.channel !== "all") q = q.eq("channel", filters.channel)
  if (filters.fulfillmentStatus && filters.fulfillmentStatus !== "all") {
    q = q.eq("fulfillment_status", filters.fulfillmentStatus)
  }
  if (filters.search?.trim()) {
    const s = filters.search.trim().replace(/[\\%_]/g, "\\$&")
    q = q.or(`order_no.ilike.%${s}%,plan_name.ilike.%${s}%,external_trade_no.ilike.%${s}%`)
  }

  const { data, error } = await q
  if (error) throw new Error(error.message || "无法读取客片订单。")
  return ((data ?? []) as unknown as OrderRow[]).map(mapOrder)
}

export async function getPortraitOrder(orderId: string): Promise<PortraitOrder | null> {
  const { data, error } = await db()
    .from("membership_orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .eq("order_kind", "portrait")
    .maybeSingle()
  if (error) throw new Error(error.message || "无法读取订单详情。")
  return data ? mapOrder(data as unknown as OrderRow) : null
}

export async function createPortraitOrder(input: {
  organizationId: string
  planName: string
  amountCents: number
  channel: PortraitChannel
  status: PortraitPayStatus
  externalTradeNo?: string
  payload: PortraitOrderPayload
}): Promise<PortraitOrder> {
  const { data, error } = await db().rpc("create_portrait_order", {
    p_organization_id: input.organizationId,
    p_plan_name: input.planName,
    p_amount_cents: input.amountCents,
    p_channel: input.channel,
    p_status: input.status,
    p_external_trade_no: input.externalTradeNo?.trim() || null,
    p_payload: input.payload,
  })
  if (error) throw new Error(error.message || "新建客片订单失败。")
  return mapOrder(data as unknown as OrderRow)
}

export async function updatePortraitOrder(input: {
  orderId: string
  planName?: string
  amountCents?: number
  channel?: PortraitChannel
  status?: PortraitPayStatus
  externalTradeNo?: string | null
  fulfillmentStatus?: PortraitFulfillmentStatus
  payload?: PortraitOrderPayload
}): Promise<PortraitOrder> {
  const { data, error } = await db().rpc("update_portrait_order", {
    p_order_id: input.orderId,
    p_plan_name: input.planName ?? null,
    p_amount_cents: input.amountCents ?? null,
    p_channel: input.channel ?? null,
    p_status: input.status ?? null,
    p_external_trade_no: input.externalTradeNo === undefined ? null : input.externalTradeNo,
    p_fulfillment_status: input.fulfillmentStatus ?? null,
    p_payload: input.payload ?? null,
  })
  if (error) throw new Error(error.message || "更新客片订单失败。")
  return mapOrder(data as unknown as OrderRow)
}

export async function deletePortraitOrder(orderId: string): Promise<void> {
  const { error } = await db().rpc("delete_portrait_order", { p_order_id: orderId })
  if (error) throw new Error(error.message || "删除客片订单失败。")
}

// ── Portrait Assets (Qiniu upload + public.assets with asset_type = 'portrait_studio') ───────────

export async function uploadAndRegisterPortraitAsset(input: {
  organizationId: string
  orderId: string
  category: "ref_photo" | "frame_output" | "contact_sheet"
  name: string
  file: File
  metadata?: Record<string, unknown>
}): Promise<PortraitAssetRef> {
  const purpose =
    input.category === "ref_photo"
      ? "portrait_ref"
      : input.category === "contact_sheet"
        ? "portrait_sheet"
        : "portrait_output"
  const stored = await uploadManagedImage({
    organizationId: input.organizationId,
    purpose,
    file: input.file,
  })
  if (!stored.publicUrl) throw new Error("七牛云未返回公开访问地址，请确认默认存储已设为七牛云且配置公开域名。")

  const qiniuKey = stored.path.startsWith("qiniu://") ? stored.path.replace(/^qiniu:\/\/[^/]+\//, "") : stored.path
  const { data, error } = await db().rpc("register_portrait_asset", {
    p_order_id: input.orderId,
    p_category: input.category,
    p_name: input.name,
    p_cloud_url: stored.publicUrl,
    p_local_path: stored.path,
    p_metadata: { ...(input.metadata ?? {}), qiniu_key: qiniuKey },
  })
  if (error) throw new Error(error.message || "登记写真资产失败。")
  const row = data as { id: number; cloud_url: string; local_path: string | null; created_at: string }
  return {
    asset_id: row.id,
    url: row.cloud_url,
    local_path: row.local_path,
    qiniu_key: qiniuKey,
    name: input.name,
    source: typeof input.metadata?.source === "string" ? input.metadata.source : "upload",
    created_at: row.created_at,
  }
}

// ── Portrait CLI Jobs (agent_jobs) ───────────────────────────────────────────────────────────────

export async function enqueuePortraitJob(input: {
  orderId: string
  jobKind: "portrait_plan" | "portrait_generate"
  cliKey: PortraitCliKey
  frameIndexes?: number[] | null
}): Promise<{ id: string }> {
  const { data, error } = await db().rpc("enqueue_portrait_job", {
    p_order_id: input.orderId,
    p_job_kind: input.jobKind,
    p_cli_key: input.cliKey,
    p_frame_indexes: input.frameIndexes ?? null,
    p_target_node_id: null,
  })
  if (error) throw new Error(error.message || "派发本地 CLI 任务失败。")
  return data as { id: string }
}

export async function listPortraitOrderJobs(organizationId: string, orderId: string): Promise<PortraitJobSummary[]> {
  const { data, error } = await db()
    .from("agent_jobs")
    .select("id, kind, status, error, result, payload, created_at, updated_at")
    .eq("organization_id", organizationId)
    .in("kind", ["portrait_plan", "portrait_generate"])
    .contains("payload", { order_id: orderId })
    .order("created_at", { ascending: false })
    .limit(15)
  if (error) throw new Error(error.message || "无法读取任务记录。")
  return (data ?? []).map((row) => ({
    id: String(row.id),
    kind: row.kind as "portrait_plan" | "portrait_generate",
    status: String(row.status),
    error: (row.error as string | null) ?? null,
    result: (row.result as Record<string, unknown> | null) ?? null,
    payload: (row.payload as Record<string, unknown>) ?? {},
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }))
}

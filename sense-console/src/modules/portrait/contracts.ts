export type PortraitChannel = "xianyu" | "taobao" | "wechat" | "manual" | "alipay" | "wechat_pay"
export type PortraitPayStatus = "pending" | "paid" | "cancelled" | "refunded"
export type PortraitFulfillmentStatus =
  | "pending_input"
  | "planning"
  | "generating"
  | "in_review"
  | "delivered"
  | "cancelled"
export type PortraitCliKey = "gemini" | "codex" | "agy"
export type PortraitCopyModel = "gemini" | "openai" | "midjourney" | "jimeng" | "doubao"
export type PortraitAspectRatio = "3:4" | "4:3" | "9:16" | "1:1"

export interface PortraitStyleMeta {
  mood?: string
  setting?: string
  palette?: string
  light?: string
  wardrobe?: string
  camera_language?: string
  default_aspect_ratio?: PortraitAspectRatio
  default_frame_count?: number
}

export interface PortraitStyle {
  id: number
  organizationId: string
  styleKey: string | null
  title: string
  promptText: string
  negativePrompt: string | null
  exampleImageUrl: string | null
  exampleAssetId: number | null
  status: "inbox" | "curated" | "archived"
  notes: string | null
  styleMeta: PortraitStyleMeta
  updatedAt: string
}

export interface PortraitAssetRef {
  asset_id: number
  url: string
  local_path?: string | null
  qiniu_key?: string
  name?: string
  source?: string
  cli_key?: string | null
  created_at?: string
}

export interface PortraitSubject {
  id: string
  role: string
  note?: string
  assets: PortraitAssetRef[]
}

export interface PortraitFrame {
  index: number
  story_beat: string
  shot_size: string
  composition: string
  action: string
  expression_gaze: string
  camera_foreground: string
  location_prop: string
  prompt: string
  negative_prompt?: string
  status?: "planned" | "generating" | "succeeded" | "failed"
  outputs: PortraitAssetRef[]
  selected_asset_id?: number | null
}

export interface PortraitDiversitySummary {
  passed?: boolean
  issues?: Array<{ code: string; message: string }>
}

export interface PortraitOrderPayload {
  customer_name?: string
  customer_contact?: string
  customer_email?: string
  style_example_id?: number | null
  style_key?: string | null
  style_title?: string | null
  frame_count?: number
  aspect_ratio?: PortraitAspectRatio
  cli_key?: PortraitCliKey
  requirements?: string
  creative_brief?: string
  diversity_check?: PortraitDiversitySummary
  subjects?: PortraitSubject[]
  frames?: PortraitFrame[]
  contact_sheet?: PortraitAssetRef | null
  delivery_note?: string
  delivered_at?: string | null
  planned_at?: string | null
}

export interface PortraitOrder {
  id: string
  organizationId: string
  orderNo: string
  planName: string
  amountCents: number
  channel: PortraitChannel
  status: PortraitPayStatus
  externalTradeNo: string | null
  fulfillmentStatus: PortraitFulfillmentStatus
  payload: PortraitOrderPayload
  paidAt: string | null
  createdAt: string
  updatedAt: string
}

export interface PortraitJobSummary {
  id: string
  kind: "portrait_plan" | "portrait_generate"
  status: string
  error: string | null
  result: Record<string, unknown> | null
  payload: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export const PORTRAIT_CHANNEL_LABELS: Record<PortraitChannel, string> = {
  xianyu: "闲鱼",
  taobao: "淘宝",
  wechat: "微信",
  manual: "手动建单",
  alipay: "支付宝",
  wechat_pay: "微信支付",
}

export const PORTRAIT_PAY_STATUS_LABELS: Record<PortraitPayStatus, string> = {
  pending: "待付款",
  paid: "已付款",
  cancelled: "已取消",
  refunded: "已退款",
}

export const PORTRAIT_FULFILLMENT_LABELS: Record<PortraitFulfillmentStatus, string> = {
  pending_input: "待上传原图",
  planning: "分镜规划中",
  generating: "AI 生图中",
  in_review: "待选片审核",
  delivered: "已交付",
  cancelled: "已取消",
}

export const PORTRAIT_CLI_LABELS: Record<PortraitCliKey, string> = {
  gemini: "Gemini CLI（本机 Pro）",
  codex: "Codex CLI（本机 Pro）",
  agy: "Antigravity CLI（本机）",
}

export const PORTRAIT_COPY_MODEL_LABELS: Record<PortraitCopyModel, string> = {
  gemini: "Gemini / Nano Banana",
  openai: "OpenAI / ChatGPT Images",
  midjourney: "Midjourney",
  jimeng: "即梦",
  doubao: "豆包",
}

export const PORTRAIT_ASPECT_RATIOS: PortraitAspectRatio[] = ["3:4", "4:3", "9:16", "1:1"]

export function formatYuan(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString("zh-CN", { hour12: false })
}

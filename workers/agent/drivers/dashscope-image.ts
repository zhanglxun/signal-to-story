/** Text-to-image through DashScope's synchronous qwen-image API. The key stays in this process. */
const PATH = "/api/v1/services/aigc/multimodal-generation/generation"
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export interface GeneratedImage {
  bytes: Uint8Array
  contentType: "image/png"
}
export interface ImageGenerator {
  readonly model: string
  generate(input: { prompt: string; negativePrompt: string; size: string; signal?: AbortSignal }): Promise<GeneratedImage>
}

export interface ImageConfig {
  baseUrl: string
  apiKey: string
  model: string
}

/**
 * SENSE_IMAGE_API_KEY / SENSE_IMAGE_BASE_URL / SENSE_IMAGE_MODEL. Without a key of its own it reuses the
 * generator's when that is Qwen on DashScope (same workspace, same key); otherwise covers are off.
 */
export function readImageConfig(env: NodeJS.ProcessEnv = process.env): ImageConfig | null {
  const get = (key: string) => env[key]?.trim() || undefined
  const shared = get("SENSE_LLM_PROVIDER") === "qwen" && get("SENSE_LLM_DRIVER") !== "cli"
  const apiKey = get("SENSE_IMAGE_API_KEY") ?? (shared ? get("SENSE_LLM_API_KEY") : undefined)
  if (!apiKey) return null
  const base = get("SENSE_IMAGE_BASE_URL") ?? (shared && !get("SENSE_IMAGE_API_KEY") ? get("SENSE_LLM_BASE_URL") : undefined) ?? "https://dashscope.aliyuncs.com"
  const url = new URL(base)
  if (url.protocol !== "https:") throw new Error("SENSE_IMAGE_BASE_URL 应为 https 地址")
  // Accepts the OpenAI-compatible base URL too: only its origin matters here.
  return { baseUrl: url.origin, apiKey, model: get("SENSE_IMAGE_MODEL") ?? "qwen-image-3.0" }
}

export class DashScopeImageGenerator implements ImageGenerator {
  readonly model: string
  private readonly config: ImageConfig
  private readonly fetchImpl: typeof fetch
  constructor(config: ImageConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config
    this.model = config.model
    this.fetchImpl = fetchImpl
  }

  /** Never retried: a failed or timed-out call may already have been billed. */
  async generate(input: { prompt: string; negativePrompt: string; size: string; signal?: AbortSignal }): Promise<GeneratedImage> {
    const response = await this.fetchImpl(`${this.config.baseUrl}${PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.config.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        input: { messages: [{ role: "user", content: [{ text: input.prompt }] }] },
        // prompt_extend off: rewriting the prompt would drift away from the house style.
        parameters: { size: input.size, n: 1, negative_prompt: input.negativePrompt, prompt_extend: false, watermark: false },
      }),
      signal: input.signal,
    })
    const body = (await response.json().catch(() => null)) as {
      code?: string
      message?: string
      output?: { choices?: Array<{ message?: { content?: Array<{ image?: string }> } }> }
    } | null
    if (!response.ok || body?.code) throw new Error(`生图失败（${body?.code ?? `HTTP ${response.status}`}）：${(body?.message ?? "").slice(0, 300)}`)
    const imageUrl = body?.output?.choices?.[0]?.message?.content?.find((part) => part.image)?.image
    if (!imageUrl) throw new Error("生图接口没有返回图片")
    return { bytes: await this.download(imageUrl, input.signal), contentType: "image/png" }
  }

  private async download(raw: string, signal?: AbortSignal): Promise<Uint8Array> {
    const url = new URL(raw)
    // The provider may answer with http; its storage serves both.
    if (url.protocol === "http:") url.protocol = "https:"
    if (url.protocol !== "https:" || !url.hostname.endsWith(".aliyuncs.com")) throw new Error("生图接口返回了意外的图片地址")
    const response = await this.fetchImpl(url, { signal, redirect: "error" })
    if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）`)
    if (Number(response.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) throw new Error("图片超过 5 MB")
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error("图片超过 5 MB")
    if (!PNG.every((byte, i) => bytes[i] === byte)) throw new Error("生图接口返回的不是 PNG 图片")
    return bytes
  }
}

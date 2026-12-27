/**
 * Uploads generated portrait images from a runner node to Qiniu Kodo via short-lived (300s) signed tokens
 * issued by `supabase/functions/storage-upload-token` using `x-node-token`. The node never holds Qiniu SK.
 */

export interface PortraitUploadResult {
  bucket: string
  key: string
  localPath: string
  publicUrl: string
}

export interface PortraitAssetUploader {
  upload(input: {
    organizationId: string
    purpose: "portrait_output" | "portrait_sheet"
    contentType: "image/png" | "image/jpeg" | "image/webp"
    bytes: Uint8Array
    filename: string
    signal?: AbortSignal
  }): Promise<PortraitUploadResult>
}

export class NodeQiniuUploader implements PortraitAssetUploader {
  private readonly supabaseUrl: string
  private readonly publishableKey: string
  private readonly nodeToken: string
  private readonly fetchImpl: typeof fetch

  constructor(options: {
    supabaseUrl: string
    publishableKey: string
    nodeToken: string
    fetchImpl?: typeof fetch
  }) {
    this.supabaseUrl = options.supabaseUrl.replace(/\/+$/, "")
    this.publishableKey = options.publishableKey
    this.nodeToken = options.nodeToken
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  async upload(input: {
    organizationId: string
    purpose: "portrait_output" | "portrait_sheet"
    contentType: "image/png" | "image/jpeg" | "image/webp"
    bytes: Uint8Array
    filename: string
    signal?: AbortSignal
  }): Promise<PortraitUploadResult> {
    const tokenRes = await this.fetchImpl(`${this.supabaseUrl}/functions/v1/storage-upload-token`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        apikey: this.publishableKey,
        "x-node-token": this.nodeToken,
      },
      body: JSON.stringify({
        organizationId: input.organizationId,
        purpose: input.purpose,
        contentType: input.contentType,
      }),
      signal: input.signal,
    })
    const tokenData = (await tokenRes.json().catch(() => null)) as {
      bucket?: string
      key?: string
      publicUrl?: string | null
      uploadUrl?: string
      uploadToken?: string
      message?: string
    } | null
    if (!tokenRes.ok || !tokenData?.uploadToken || !tokenData.uploadUrl || !tokenData.key || !tokenData.bucket) {
      throw new Error(`获取七牛云上传凭证失败：${tokenData?.message ?? `HTTP ${tokenRes.status}`}`)
    }

    const form = new FormData()
    form.set("token", tokenData.uploadToken)
    form.set("key", tokenData.key)
    const copy = new Uint8Array(input.bytes.byteLength)
    copy.set(input.bytes)
    form.set("file", new Blob([copy], { type: input.contentType }), input.filename)

    const uploadRes = await this.fetchImpl(tokenData.uploadUrl, {
      method: "POST",
      body: form,
      signal: input.signal,
    })
    if (!uploadRes.ok) {
      throw new Error(`七牛云上传失败（HTTP ${uploadRes.status}）`)
    }
    if (!tokenData.publicUrl) {
      throw new Error("七牛云未配置 QINIU_PUBLIC_DOMAIN，无法生成访问地址")
    }
    return {
      bucket: tokenData.bucket,
      key: tokenData.key,
      localPath: `qiniu://${tokenData.bucket}/${tokenData.key}`,
      publicUrl: tokenData.publicUrl,
    }
  }
}

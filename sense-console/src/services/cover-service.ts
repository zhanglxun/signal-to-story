import { z } from "zod"

import { getSupabaseClient } from "@/lib/supabase"
import {
  listRuntimeCatalog,
  nodeUnavailableReason,
} from "@/modules/chat/services/runtime-catalog-service"

const coverSchema = z.object({ cover_url: z.url(), cover_alt: z.string() })
export type GeneratedCover = z.infer<typeof coverSchema>

/** 让在线的执行节点按读者站画风生成一张封面（POST /v1/covers）。每次都会计费，失败不自动重试。 */
export async function generateCover(input: {
  organizationId: string
  documentId: string
  summary: string
  direction: string
}): Promise<GeneratedCover> {
  const client = getSupabaseClient()
  const token = (await client?.auth.getSession())?.data.session?.access_token
  if (!token) throw new Error("登录状态已失效，请重新登录后再试")
  const node = (await listRuntimeCatalog(input.organizationId)).find(
    (n) => nodeUnavailableReason(n) === null
  )
  if (!node)
    throw new Error("没有在线的执行节点。请先启动 worker（npm run node:start）")

  let response: Response
  try {
    response = await fetch(
      `${node.httpEndpointHint.trim().replace(/\/+$/, "")}/v1/covers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          document_id: input.documentId,
          summary: input.summary.slice(0, 500),
          direction: input.direction,
        }),
      }
    )
  } catch {
    throw new Error(
      `连接不上执行节点「${node.nodeName}」。封面可能仍在生成，请先到任务中心查看，不要立即重试`
    )
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = (body as { message?: unknown } | null)?.message
    throw new Error(
      response.status === 404 && message === "接口不存在"
        ? "执行节点版本过旧，请重启 worker 后再试"
        : typeof message === "string" && message
          ? message
          : `封面生成失败（HTTP ${response.status}）`
    )
  }
  return coverSchema.parse(body)
}

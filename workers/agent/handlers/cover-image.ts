/**
 * AI cover for one document (HTTP entry, architecture.md 6.5). The job is recorded first as the user, claimed
 * and closed with the node token, and the picture is uploaded with the user's JWT so storage RLS applies.
 * It only proposes a cover: a person puts it into the publish form and approves it there.
 */
import { randomUUID } from "node:crypto"

import type { NodeChatApi, UserDataApi } from "../backends/chat-db"
import { buildCoverPrompt, COVER_NEGATIVE_PROMPT, COVER_SIZE, coverAlt } from "../covers/style"
import type { GeneratedImage, ImageGenerator } from "../drivers/dashscope-image"
import { HttpError, mapDbError } from "../entry/errors"

export interface CoverRequest {
  documentId: string
  summary: string
  direction: string
}
export interface CoverResult {
  job_id: string
  cover_url: string
  cover_alt: string
}

export interface CoverDeps {
  images: ImageGenerator
  /** Uploads as the user; resolves with the public https URL. */
  upload(accessToken: string, path: string, image: GeneratedImage): Promise<string>
  /** node_complete with this node's token. */
  complete(jobId: string, leaseEpoch: number, status: "succeeded" | "failed", result: Record<string, unknown>, error: string | null): Promise<void>
}

const TIMEOUT_MS = 180_000
const LEASE_SECONDS = 300

export async function handleCoverImage(input: {
  request: CoverRequest
  accessToken: string
  nodeId: string
  user: UserDataApi
  node: NodeChatApi
  deps: CoverDeps
  shutdownSignal?: AbortSignal
  warn(message: string, fields: Record<string, unknown>): void
}): Promise<CoverResult> {
  const { request, user, node, deps } = input
  const document = await user.getDocument(request.documentId)
  if (!document) throw new HttpError("not_found", "稿件不存在或没有权限")

  const { data: job, error } = await user.rpc<{ id: string }>("enqueue_agent_job", {
    p_organization_id: document.organization_id,
    p_job_type: "cover_image",
    p_idempotency_key: `cover:${document.id}:${randomUUID()}`,
    p_payload: { document_id: document.id, title: document.title, direction: request.direction, target_node_id: input.nodeId },
  })
  if (error) throw mapDbError(error)
  if (!job) throw new HttpError("internal_error", "数据库没有返回封面任务")
  const claimed = await node.claimJob(job.id, LEASE_SECONDS).catch(() => null)
  if (!claimed) {
    await user.rpc("cancel_agent_job", { p_job_id: job.id })
    throw new HttpError("claim_failed", "本节点未能认领封面任务，请重试")
  }
  const epoch = Number(claimed.lease_epoch)

  try {
    const timeout = AbortSignal.timeout(TIMEOUT_MS)
    const image = await deps.images.generate({
      prompt: buildCoverPrompt({ documentId: document.id, title: document.title, summary: request.summary || (document.body ?? ""), direction: request.direction }),
      negativePrompt: COVER_NEGATIVE_PROMPT,
      size: COVER_SIZE,
      signal: input.shutdownSignal ? AbortSignal.any([timeout, input.shutdownSignal]) : timeout,
    })
    // Recorded before the upload: the picture is billed from here on, whatever happens next.
    await node.recordUsageStep(job.id, epoch, { model: deps.images.model, images: 1 }, { size: COVER_SIZE })
    const url = await deps.upload(input.accessToken, `${document.organization_id}/${document.id}-${randomUUID().slice(0, 8)}.png`, image)
    const result = { job_id: job.id, cover_url: url, cover_alt: coverAlt(document.title) }
    await deps.complete(job.id, epoch, "succeeded", { cover_url: result.cover_url, cover_alt: result.cover_alt }, null)
    return result
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    await deps.complete(job.id, epoch, "failed", {}, message.slice(0, 1000)).catch((e: unknown) =>
      input.warn("could not record the failed cover job", { job_id: job.id, error: e instanceof Error ? e.message : String(e) }))
    if (cause instanceof HttpError) throw cause
    throw new HttpError("upstream_failed", message.slice(0, 300))
  }
}

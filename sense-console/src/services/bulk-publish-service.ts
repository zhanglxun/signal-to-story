import type { ContentDocument } from "@/contracts/content"
import {
  isLiveOnSite,
  sitePublishMetaSchema,
  type SitePublishMeta,
} from "@/contracts/site-publish"
import type { WorkItem } from "@/contracts/work-item"
import {
  approveDocumentDirectly,
  saveDocument,
} from "@/services/content-service"
import {
  listSitePublishApprovals,
  publishWithApproval,
} from "@/services/site-publish-service"
import { createWorkItemDocument } from "@/services/work-item-service"

/** 事项自带成稿和发布信息（brief.text + brief.site_meta），人核对后可直接发布。 */
export type PreparedItem = {
  item: WorkItem
  document?: ContentDocument
  body: string
  /** related_ids 在这里是事项 id，发布时换成对应的已上线稿件。 */
  meta: SitePublishMeta
}

const dropEmpty = (value: unknown) =>
  value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== ""))
    : value

export function preparedItems(
  items: readonly WorkItem[],
  documents: readonly ContentDocument[]
): PreparedItem[] {
  return items.flatMap((item) => {
    const { site_meta, slug, text, target_channel } = item.brief
    if (item.status === "done" || item.status === "dropped") return []
    if (!site_meta || typeof site_meta !== "object") return []
    const document = documents.find(
      (d) => d.work_item_id === item.id && d.platform === "master"
    )
    if (document && isLiveOnSite(document)) return []
    const raw = site_meta as Record<string, unknown>
    const parsed = sitePublishMetaSchema.safeParse({
      tags: [],
      related_ids: [],
      ...raw,
      slug,
      channel: target_channel ?? raw.channel,
      media: Array.isArray(raw.media) ? raw.media.map(dropEmpty) : [],
    })
    // A reviewed document wins over the text the item was collected with.
    const body = document?.body.trim()
      ? document.body
      : typeof text === "string"
        ? text
        : ""
    return parsed.success && body.trim()
      ? [{ item, document, body, meta: parsed.data }]
      : []
  })
}

export type BulkResult = { id: string; error?: string }

/**
 * Publishes the items a signed-in person selected: draft → approved → publish approval → live, one by one.
 * Every step is the same RLS / RPC call as on the item page, so the database gates apply unchanged.
 * A failure stops only that item; running again continues from where it stopped.
 */
export async function publishPrepared(
  selected: readonly PreparedItem[],
  documents: readonly ContentDocument[],
  onProgress: (result: BulkResult) => void
): Promise<BulkResult[]> {
  const live = new Map(
    documents
      .filter((d) => d.platform === "master" && isLiveOnSite(d))
      .map((d) => [d.work_item_id, d.id])
  )
  const results: BulkResult[] = []
  // Issues and topics go last: they may only link to articles that are already live.
  const order = [...selected].sort(
    (a, b) =>
      Number(Boolean(a.meta.related_ids?.length)) -
      Number(Boolean(b.meta.related_ids?.length))
  )
  for (const { item, document, body, meta } of order) {
    const result: BulkResult = { id: item.id }
    try {
      let doc =
        document ??
        (await createWorkItemDocument(item, "master", {
          title: item.title,
          body,
        }))
      if (!doc.body.trim()) doc = await saveDocument(doc, item.title, body)
      if (doc.status !== "approved") doc = await approveDocumentDirectly(doc)
      const approvals = await listSitePublishApprovals(doc.id)
      await publishWithApproval({
        organizationId: item.organization_id,
        documentId: doc.id,
        revision: doc.revision,
        meta: {
          ...meta,
          related_ids: (meta.related_ids ?? []).flatMap(
            (id) => live.get(id) ?? []
          ),
        },
        existingApproval: approvals.find(
          (a) => a.targetRevision === doc.revision
        ),
      })
      live.set(item.id, doc.id)
    } catch (error) {
      result.error = error instanceof Error ? error.message : "发布失败"
    }
    results.push(result)
    onProgress(result)
  }
  return results
}

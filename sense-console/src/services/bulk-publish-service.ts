import { storyProblems } from "@/components/story/story-blocks"
import type { ContentDocument } from "@/contracts/content"
import {
  isLiveOnSite,
  sitePublishMetaSchema,
  type SitePublishMeta,
} from "@/contracts/site-publish"
import type { SourceCategory } from "@/contracts/source-category"
import type { WorkItem } from "@/contracts/work-item"
import { suggestChannel } from "@/lib/site-channel"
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

const masterOf = (item: WorkItem, documents: readonly ContentDocument[]) =>
  documents.find((d) => d.work_item_id === item.id && d.platform === "master")

/** 能直接「审核通过并发布」就返回成稿，否则返回给人看的原因。 */
export function checkPublishable(
  item: WorkItem,
  documents: readonly ContentDocument[],
  categories: readonly SourceCategory[]
): PreparedItem | string {
  const { site_meta, slug, text } = item.brief
  const document = masterOf(item, documents)
  if (item.status === "done" || (document && isLiveOnSite(document)))
    return "已在读者站上线"
  if (item.status === "dropped") return "已放弃，要发布请先恢复"
  // A reviewed document wins over the text the item was collected with.
  const body = document?.body.trim()
    ? document.body
    : typeof text === "string"
      ? text
      : ""
  if (!site_meta || typeof site_meta !== "object")
    return document?.body.trim()
      ? "还没有摘要等发布信息，请到详情页发布"
      : "还没有成稿"
  if (!body.trim()) return "还没有成稿"
  const [problem] = storyProblems(body)
  if (problem) return problem
  const channel = suggestChannel(categories, item)
  if (!channel) return "请先选读者站栏目"
  const raw = site_meta as Record<string, unknown>
  const parsed = sitePublishMetaSchema.safeParse({
    tags: [],
    related_ids: [],
    ...raw,
    slug,
    channel,
    media: Array.isArray(raw.media) ? raw.media.map(dropEmpty) : [],
  })
  return parsed.success
    ? { item, document, body, meta: parsed.data }
    : `发布信息不完整：${parsed.error.issues[0].message}`
}

/**
 * 改版稿件的新发布信息（brief.site_meta）。只在 brief.site_meta_revision 等于当前稿件版本时采用，
 * 否则是旧稿留下的，应以上次发布的信息为准。related_ids 存的是事项 id，这里不带出。
 */
export function preparedMetaFor(
  item: Pick<WorkItem, "brief">,
  revision: number
): Partial<SitePublishMeta> | undefined {
  const { site_meta, site_meta_revision, slug } = item.brief
  if (site_meta_revision !== revision) return undefined
  if (!site_meta || typeof site_meta !== "object") return undefined
  const parsed = sitePublishMetaSchema.safeParse({
    ...site_meta,
    slug,
    related_ids: [],
  })
  if (!parsed.success) return undefined
  const meta: Partial<SitePublishMeta> = { ...parsed.data }
  delete meta.slug
  delete meta.related_ids
  return meta
}

/** Agent 给已有母稿准备的改稿正文。版本号对不上（已载入，或稿件又被人改过）就不再提示。 */
export function preparedRevisionFor(
  item: Pick<WorkItem, "brief">,
  document: Pick<ContentDocument, "platform" | "revision" | "body">
): string | undefined {
  const { text, site_meta_revision } = item.brief
  if (document.platform !== "master") return undefined
  if (site_meta_revision !== document.revision + 1) return undefined
  if (typeof text !== "string" || !text.trim()) return undefined
  return text === document.body ? undefined : text
}

export function preparedItems(
  items: readonly WorkItem[],
  documents: readonly ContentDocument[],
  categories: readonly SourceCategory[]
): PreparedItem[] {
  return items.flatMap((item) => {
    const result = checkPublishable(item, documents, categories)
    return typeof result === "string" ? [] : [result]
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

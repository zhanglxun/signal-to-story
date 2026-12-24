import { beforeEach, expect, it, vi } from "vitest"

import type { ContentDocument } from "@/contracts/content"
import type { SourceCategory } from "@/contracts/source-category"
import type { WorkItem } from "@/contracts/work-item"
import {
  checkPublishable,
  preparedItems,
  publishPrepared,
} from "@/services/bulk-publish-service"

const calls = vi.hoisted(() => ({
  create: vi.fn(),
  approve: vi.fn(),
  save: vi.fn(),
  publish: vi.fn(),
  approvals: vi.fn(),
}))
vi.mock("@/services/work-item-service", () => ({
  createWorkItemDocument: calls.create,
}))
vi.mock("@/services/content-service", () => ({
  approveDocumentDirectly: calls.approve,
  saveDocument: calls.save,
}))
vi.mock("@/services/site-publish-service", () => ({
  publishWithApproval: calls.publish,
  listSitePublishApprovals: calls.approvals,
}))

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const item = (n: number, meta: object = {}, brief: object = {}) =>
  ({
    id: id(n),
    organization_id: "org",
    kind: "article",
    title: `稿件 ${n}`,
    status: "todo",
    category_id: null,
    brief: {
      text: `正文 ${n}`,
      slug: `item-${n}`,
      target_channel: "analysis",
      site_meta: { summary: "摘要", tags: ["AI"], ...meta },
      ...brief,
    },
  }) as unknown as WorkItem
const doc = (n: number, patch: Partial<ContentDocument> = {}) =>
  ({
    id: `doc-${id(n)}`,
    work_item_id: id(n),
    platform: "master",
    title: `稿件 ${n}`,
    body: `正文 ${n}`,
    status: "draft",
    revision: 1,
    ...patch,
  }) as ContentDocument

beforeEach(() => {
  vi.resetAllMocks()
  calls.create.mockImplementation(async (i: WorkItem, _p, s) => ({
    id: `doc-${i.id}`,
    work_item_id: i.id,
    status: "draft",
    revision: 1,
    ...s,
  }))
  calls.approve.mockImplementation(async (d) => ({ ...d, status: "approved" }))
  calls.approvals.mockResolvedValue([])
  calls.publish.mockResolvedValue({})
})

it("offers only finished, unpublished items with valid display data", () => {
  const live = doc(3, { published_at: "2026-12-22T00:00:00Z" })
  const rows = [
    item(1, {
      media: [{ kind: "audio", url: "https://a.b/c.mp3", poster: "" }],
    }),
    { ...item(2), status: "done" } as WorkItem,
    item(3),
    item(4, {}, { site_meta: undefined }),
    item(5, {}, { text: " " }),
    item(6, {}, { target_channel: "video" }),
  ]
  const found = preparedItems(rows, [live], [])
  expect(found.map((p) => p.item.id)).toEqual([id(1)])
  expect(found[0].meta.media).toEqual([
    { kind: "audio", url: "https://a.b/c.mp3" },
  ])
})

it("publishes issues last and links them to the documents that are live", async () => {
  const rows = [
    item(1, { related_ids: [id(2), id(3), id(9)] }),
    item(2),
    item(3),
  ]
  calls.publish.mockImplementation(async (input) => {
    if (input.documentId === `doc-${id(3)}`) throw new Error("被门禁拒绝")
  })
  const results = await publishPrepared(
    preparedItems(rows, [], []),
    [],
    vi.fn()
  )
  expect(results).toEqual([
    { id: id(2) },
    { id: id(3), error: "被门禁拒绝" },
    { id: id(1) },
  ])
  expect(calls.publish.mock.calls[2][0].meta.related_ids).toEqual([
    `doc-${id(2)}`,
  ])
})

it("continues an interrupted item instead of creating a second document", async () => {
  const approved = doc(1, { status: "approved", body: "人工改过的正文" })
  const rows = preparedItems([item(1)], [approved], [])
  expect(rows[0].body).toBe("人工改过的正文")
  await publishPrepared(rows, [approved], vi.fn())
  expect(calls.create).not.toHaveBeenCalled()
  expect(calls.approve).not.toHaveBeenCalled()
  expect(calls.publish).toHaveBeenCalledOnce()
})

it("says why an item cannot be published, and follows the category's channel", () => {
  const categories = [
    { id: 7, parentId: null, defaultChannel: "case" },
  ] as unknown as SourceCategory[]
  const reason = (row: WorkItem, docs: ContentDocument[] = []) =>
    checkPublishable(row, docs, categories)
  expect(reason(item(1, {}, { site_meta: undefined, text: "" }))).toBe(
    "还没有成稿"
  )
  expect(reason(item(1, {}, { target_channel: undefined }))).toBe(
    "请先选读者站栏目"
  )
  expect(reason(item(1, {}, { target_channel: "daily" }))).toBe(
    "发布信息不完整：请选择期刊日期"
  )
  expect(
    reason(item(1), [doc(1, { published_at: "2026-12-22T00:00:00Z" })])
  ).toBe("已在读者站上线")
  // The stale channel stored with the text must not win over what the list shows.
  const followed = {
    ...item(1, { channel: "analysis" }, { target_channel: undefined }),
    category_id: 7,
  }
  expect(reason(followed)).toMatchObject({ meta: { channel: "case" } })
})

it("holds back an article whose figures cannot be drawn", () => {
  const broken = item(1, {}, { text: "正文\n\n```story-bars\n{\n```" })
  expect(checkPublishable(broken, [], [])).toMatch(/图卡 bars/)
})

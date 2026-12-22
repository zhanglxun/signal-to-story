// @vitest-environment node
// 20261222154431_item_status_and_delete: people only drop and restore; done means live; deletion keeps the records.
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createSupabaseTestDb, seedOrganization, type SeededOrganization, type SupabaseTestDb } from "../../../testing/db/pglite-harness"

let db: SupabaseTestDb
let org: SeededOrganization
let owner: string
let category: number

const as = (user: string) => async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.asUser(user, async (tx) => (await tx.query<T>(sql, params)).rows)
const pg = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.asPostgres(async (tx) => (await tx.query<T>(sql, params)).rows)
let mine: ReturnType<typeof as>

beforeAll(async () => {
  db = await createSupabaseTestDb()
  org = await seedOrganization(db, { members: [{ role: "owner" }, { role: "viewer" }] })
  owner = org.members.owner
  mine = as(owner)
  category = (await mine<{ id: number }>("insert into public.source_categories(organization_id,name,default_channel,created_by,updated_by) values($1,'解读','analysis',$2,$2) returning id", [org.organizationId, owner]))[0].id
}, 60_000)
afterAll(async () => { await db?.close() })

const statusOf = async (id: string) => (await pg<{ status: string }>("select status from public.work_items where id=$1", [id]))[0]?.status
const brief = { text: "正文", slug: "prepared", site_meta: { summary: "摘要" } }
const newItem = async (value: unknown = {}, cat: number | null = null, status = "todo") =>
  (await mine<{ id: string }>("insert into public.work_items(organization_id,title,brief,category_id,status) values($1,'卡片',$2::jsonb,$3,$4) returning id", [org.organizationId, JSON.stringify(value), cat, status]))[0].id
const newDoc = async (item: string, body = "正文") =>
  (await mine<{ id: string }>("insert into public.content_documents(organization_id,work_item_id,platform,title,body) values($1,$2,'master','T',$3) returning id", [org.organizationId, item, body]))[0].id
const approve = async (doc: string) => {
  await mine("update public.content_documents set status='in_review' where id=$1", [doc])
  await mine("update public.content_documents set status='approved', review_note='ok' where id=$1", [doc])
}
const publish = async (doc: string, slug: string) => {
  const meta = { summary: "摘要", format: "article", cover_url: "", cover_alt: "", media: [], source_refs: [], slug, channel: "analysis", tags: [], related_ids: [] }
  const request = (await mine<{ id: string }>("select (public.create_approval_request($1,'publish_site','content_document',$2,1,'t',$3::jsonb)).id as id", [org.organizationId, doc, JSON.stringify({ site_meta: meta })]))[0].id
  await mine("select public.decide_approval_request($1,'approved')", [request])
  await mine("select public.publish_document($1,1,$2::jsonb)", [doc, JSON.stringify(meta)])
}
const enqueue = async (item: string, doc: string, key: string) =>
  (await mine<{ id: string }>("select id from public.enqueue_agent_job($1,'content_draft',$2,'{\"instruction\":\"x\"}'::jsonb,'content_document',$3,1,null,null,null,$4)",
    [org.organizationId, key, doc, item]))[0].id
const drop = (id: string) => mine("update public.work_items set status='dropped' where id=$1", [id])
const restore = (id: string) => mine("update public.work_items set status='todo' where id=$1", [id])
const remove = (id: string, user = owner) => as(user)("select public.delete_work_item($1)", [id])

describe("status", () => {
  it("is ready as soon as text, details and channel are complete, and stops being ready without them", async () => {
    const item = await newItem(brief, category)
    expect(await statusOf(item)).toBe("ready")
    await mine("update public.work_items set category_id=null where id=$1", [item])
    expect(await statusOf(item)).toBe("todo")
    await mine("update public.work_items set category_id=$2 where id=$1", [item, category])
    expect(await statusOf(item)).toBe("ready")
    expect(await statusOf(await newItem({ text: "只有正文" }, category))).toBe("todo")
  })

  it("cannot be set by hand, except to drop and restore", async () => {
    expect(await statusOf(await newItem({}, null, "done"))).toBe("todo")
    const item = await newItem()
    for (const status of ["done", "ready", "review"])
      await expect(mine("update public.work_items set status=$2 where id=$1", [item, status])).rejects.toThrow(/自动变化/)
    const doc = await newDoc(item)
    await approve(doc)
    await drop(item)
    expect(await statusOf(item)).toBe("dropped")
    await restore(item)
    expect(await statusOf(item)).toBe("ready")
  })

  it("stays done while live, even with a newer draft, and cannot be dropped or deleted until taken down", async () => {
    const item = await newItem()
    const doc = await newDoc(item)
    await approve(doc)
    await publish(doc, "live-one")
    await mine("update public.content_documents set body='新版本' where id=$1", [doc])
    expect(await statusOf(item)).toBe("done")
    await expect(drop(item)).rejects.toThrow(/先下线再放弃/)
    await expect(remove(item)).rejects.toThrow(/先下线再删除/)
    await mine("select public.unpublish_document($1)", [doc])
    expect(await statusOf(item)).toBe("doing")
    await remove(item)
    expect(await statusOf(item)).toBeUndefined()
  })
})

describe("delete", () => {
  it("is refused without permission or while AI is working, then keeps the job, the input and an audit record", async () => {
    const event = (await mine<{ id: string }>("select id from public.record_intake_event($1,'web','del-1','线索',null,'{}'::jsonb,null)", [org.organizationId]))[0].id
    const item = await newItem()
    await mine("update public.intake_events set work_item_id=$2 where id=$1", [event, item])
    const doc = await newDoc(item)
    const job = await enqueue(item, doc, "del-job")
    await mine("insert into public.chat_sessions(organization_id,title,work_item_id) values($1,'聊天',$2)", [org.organizationId, item])
    await mine("insert into public.video_plans(organization_id,title,work_item_id,source_document_id,source_document_revision,created_by) values($1,'分镜',$2,$3,1,$4)", [org.organizationId, item, doc, owner])
    await expect(remove(item, org.members.viewer)).rejects.toThrow(/没有删除权限/)
    await expect(remove(item)).rejects.toThrow(/AI 正在处理/)
    await mine("select public.cancel_agent_job($1)", [job])

    await remove(item)
    expect(await pg("select id from public.content_documents where id=$1", [doc])).toEqual([])
    expect(await pg("select status, work_item_id from public.agent_jobs where id=$1", [job])).toEqual([{ status: "cancelled", work_item_id: null }])
    expect(await pg("select work_item_id from public.chat_sessions where title='聊天'")).toEqual([{ work_item_id: null }])
    expect(await pg("select work_item_id, source_document_id from public.video_plans where title='分镜'")).toEqual([{ work_item_id: null, source_document_id: null }])
    expect(await pg("select work_item_id, ignored_at is not null as ignored from public.intake_events where id=$1", [event])).toEqual([{ work_item_id: null, ignored: true }])
    expect(await pg("select metadata->>'title' as title from public.audit_events where action='work_item.deleted' and target_id=$1", [item])).toEqual([{ title: "卡片" }])
  })

  it("closes a draft that was waiting for review", async () => {
    const item = await newItem()
    const doc = await newDoc(item)
    const job = await enqueue(item, doc, "del-review")
    await pg("update public.agent_jobs set status='running' where id=$1", [job])
    await pg("update public.agent_jobs set status='pending_review' where id=$1", [job])
    expect(await statusOf(item)).toBe("review")
    await remove(item)
    expect(await pg("select status from public.agent_jobs where id=$1", [job])).toEqual([{ status: "cancelled" }])
  })

  it("leaves direct table deletes and job identity closed", async () => {
    const item = await newItem()
    const doc = await newDoc(item)
    const job = await enqueue(item, doc, "del-identity")
    await expect(mine("delete from public.work_items where id=$1", [item])).rejects.toThrow(/permission denied/)
    await expect(pg("update public.agent_jobs set work_item_id=null where id=$1", [job])).rejects.toThrow(/不可修改/)
  })
})

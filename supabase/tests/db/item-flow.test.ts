// @vitest-environment node
// 20261222060604_item_flow: category → channel defaults, one status that follows the master document,
// the required channel, cover jobs and the public cover bucket.
import { readFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createSupabaseTestDb, listMigrationFiles, MIGRATIONS_DIR, seedOrganization, type SeededOrganization, type SupabaseTestDb } from "../../../testing/db/pglite-harness"

const FILE = "20261222060604_item_flow.sql"
let db: SupabaseTestDb
let org: SeededOrganization
let owner: string

beforeAll(async () => {
  db = await createSupabaseTestDb()
  org = await seedOrganization(db, { members: [{ role: "owner" }, { role: "member" }, { role: "viewer" }] })
  owner = org.members.owner
}, 60_000)
afterAll(async () => { await db?.close() })

const pg = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.asPostgres(async (tx) => (await tx.query<T>(sql, params)).rows)
const asOwner = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.asUser(owner, async (tx) => (await tx.query<T>(sql, params)).rows)
const newItem = async () => (await asOwner<{ id: string }>("insert into public.work_items(organization_id,title) values($1,'Card') returning id", [org.organizationId]))[0].id
const newDoc = async (item: string, platform = "master") =>
  (await asOwner<{ id: string }>("insert into public.content_documents(organization_id,work_item_id,platform,title,body) values($1,$2,$3,'T','Body') returning id", [org.organizationId, item, platform]))[0].id
const setDoc = (id: string, status: string) => asOwner("update public.content_documents set status=$2, review_note='ok' where id=$1", [id, status])
const statusOf = async (item: string) => (await pg<{ status: string }>("select status from public.work_items where id=$1", [item]))[0].status
const publish = async (doc: string, revision: number, meta: Record<string, unknown>) => {
  const snapshot = { summary: "摘要", format: "article", cover_url: "", cover_alt: "", media: [], source_refs: [], ...meta }
  const request = (await asOwner<{ id: string }>("select (public.create_approval_request($1,'publish_site','content_document',$2,$3,'t',$4::jsonb)).id as id",
    [org.organizationId, doc, revision, "channel" in meta ? JSON.stringify({ site_meta: snapshot }) : "{}"]))[0].id
  await asOwner("select public.decide_approval_request($1,'approved')", [request])
  await asOwner("select public.publish_document($1,$2,$3::jsonb)", [doc, revision, JSON.stringify(snapshot)])
}
const withChannel = (slug: string) => ({ slug, channel: "analysis", tags: [], related_ids: [] })

describe("one status that follows the master document", () => {
  it("moves through writing, review, ready, live and back to writing after an edit", async () => {
    const item = await newItem()
    expect(await statusOf(item)).toBe("todo")
    const doc = await newDoc(item)
    expect(await statusOf(item)).toBe("doing")
    await setDoc(doc, "in_review")
    expect(await statusOf(item)).toBe("review")
    await setDoc(doc, "changes_requested")
    expect(await statusOf(item)).toBe("waiting")
    await setDoc(doc, "in_review")
    await setDoc(doc, "approved")
    expect(await statusOf(item)).toBe("ready")
    await publish(doc, 1, withChannel("flow-one"))
    expect(await statusOf(item)).toBe("done")
    await asOwner("select public.unpublish_document($1)", [doc])
    expect(await statusOf(item)).toBe("ready")
    await asOwner("update public.content_documents set body='Changed' where id=$1", [doc])
    expect(await statusOf(item)).toBe("doing")
  })

  it("ignores platform versions and never reopens a dropped card", async () => {
    const item = await newItem()
    await newDoc(item, "x")
    expect(await statusOf(item)).toBe("todo")
    const master = await newDoc(item)
    await asOwner("update public.work_items set status='dropped' where id=$1", [item])
    await setDoc(master, "in_review")
    expect(await statusOf(item)).toBe("dropped")
  })
})

describe("channels", () => {
  it("refuses to go live without a channel", async () => {
    const item = await newItem()
    const doc = await newDoc(item)
    await setDoc(doc, "in_review")
    await setDoc(doc, "approved")
    await expect(publish(doc, 1, { slug: "no-channel" })).rejects.toThrow("发布前请选择读者站栏目")
    expect(await statusOf(item)).toBe("ready")
  })

  it("lets the console maintain a category's default channel, within the whitelist", async () => {
    const id = (await asOwner<{ id: number }>("insert into public.source_categories(organization_id,name,default_channel,created_by,updated_by) values($1,'默认栏目','tool',$2,$2) returning id", [org.organizationId, owner]))[0].id
    await asOwner("update public.source_categories set default_channel='tutorial' where id=$1", [id])
    expect(await asOwner("select default_channel from public.source_categories where id=$1", [id])).toEqual([{ default_channel: "tutorial" }])
    await expect(asOwner("update public.source_categories set default_channel='nope' where id=$1", [id])).rejects.toThrow(/default_channel_check/)
  })
})

describe("covers", () => {
  it("lets the node claim a cover job by id without touching the card", async () => {
    const item = await newItem()
    const doc = await newDoc(item)
    const node = (await asOwner<{ r: { token: string } }>("select public.create_runner_node($1,'cover') as r", [org.organizationId]))[0].r
    const job = (await asOwner<{ j: { id: string; work_item_id: string | null } }>(
      "select to_jsonb(public.enqueue_agent_job(p_organization_id=>$1,p_job_type=>'cover_image',p_idempotency_key=>'cover:1',p_payload=>$2::jsonb)) as j",
      [org.organizationId, JSON.stringify({ document_id: doc })]))[0].j
    expect(job.work_item_id).toBeNull()
    const claimed = (await db.asAnon((tx) => tx.query<{ j: { status: string } }>("select public.node_claim_job($1,$2) as j", [node.token, job.id]))).rows[0].j
    expect(claimed.status).toBe("running")
    expect(await statusOf(item)).toBe("doing")
  })

  it("accepts uploads only under the user's own organization", async () => {
    const upload = (user: string, name: string) => db.asUser(user, (tx) => tx.query("insert into storage.objects(bucket_id,name) values('site-covers',$1)", [name]))
    await upload(owner, `${org.organizationId}/a.png`)
    await expect(upload(org.members.viewer, `${org.organizationId}/b.png`)).rejects.toThrow(/row-level security/)
    await expect(upload(owner, `${crypto.randomUUID()}/a.png`)).rejects.toThrow(/row-level security/)
    await expect(upload(owner, "loose.png")).rejects.toThrow(/row-level security/)
    expect(await pg("select public from storage.buckets where id='site-covers'")).toEqual([{ public: true }])
  })
})

it("backfills only the unambiguous cards and the confirmed categories", async () => {
  const before = await createSupabaseTestDb({ upTo: listMigrationFiles().filter((f) => f < FILE).at(-1)! })
  const seeded = await seedOrganization(before, { members: [{ role: "owner" }] })
  const run = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => before.asUser(seeded.members.owner, async (tx) => (await tx.query<T>(sql, params)).rows)
  const card = async (title: string, status: string, doc?: string) => {
    const id = (await run<{ id: string }>("insert into public.work_items(organization_id,title) values($1,$2) returning id", [seeded.organizationId, title]))[0].id
    if (doc) {
      const d = (await run<{ id: string }>("insert into public.content_documents(organization_id,work_item_id,platform,title,body) values($1,$2,'master','T','B') returning id", [seeded.organizationId, id]))[0].id
      if (doc !== "draft") await run("update public.content_documents set status='in_review' where id=$1", [d])
      if (doc === "approved") await run("update public.content_documents set status='approved', review_note='ok' where id=$1", [d])
    }
    await run("update public.work_items set status=$2 where id=$1", [id, status])
  }
  await card("draft-done", "done", "draft")
  await card("approved-done", "done", "approved")
  await card("review-todo", "todo", "in_review")
  await card("dropped", "dropped", "approved")
  await run("insert into public.source_categories(organization_id,name,created_by,updated_by) values($1,'github仓库',$2,$2),($1,'别的',$2,$2)", [seeded.organizationId, seeded.members.owner])
  await before.db.exec(readFileSync(path.join(MIGRATIONS_DIR, FILE), "utf8"))
  expect(await run("select title,status from public.work_items order by title")).toEqual([
    { title: "approved-done", status: "ready" }, { title: "draft-done", status: "done" }, { title: "dropped", status: "dropped" }, { title: "review-todo", status: "review" },
  ])
  expect(await run("select name,default_channel from public.source_categories order by name")).toEqual(expect.arrayContaining([
    { name: "github仓库", default_channel: "open-source" }, { name: "别的", default_channel: null },
  ]))
  await before.close()
})

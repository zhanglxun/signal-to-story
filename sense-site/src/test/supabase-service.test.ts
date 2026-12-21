import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it } from "vitest"

import type { SiteEntry } from "@/contracts/site"
import { createSupabaseSiteService, ENTRY_COLUMNS, mapEntry } from "@/services/supabase-site-service"

type Result = { data: unknown; error: { message: string; code?: string } | null }
type Call = { table: string; method: string; args: unknown[] }

/** Minimal recording stand-in for supabase-js; returns canned results per table. */
function fakeClient(results: Record<string, Result | Result[]>) {
  const calls: Call[] = []
  const queue = new Map(Object.entries(results).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]))
  const next = (table: string): Result => {
    const list = queue.get(table) ?? [{ data: null, error: null }]
    return list.length > 1 ? list.shift()! : list[0]
  }
  const builder = (table: string) => {
    const proxy: Record<string, unknown> = {}
    for (const method of ["select", "eq", "not", "in", "or", "order", "limit"])
      proxy[method] = (...args: unknown[]) => {
        calls.push({ table, method, args })
        return proxy
      }
    proxy.maybeSingle = () => {
      calls.push({ table, method: "maybeSingle", args: [] })
      return Promise.resolve(next(table))
    }
    proxy.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(next(table)).then(resolve, reject)
    return proxy
  }
  return { client: { from: (table: string) => builder(table) } as unknown as SupabaseClient, calls }
}

const row = {
  id: "e1", slug: "a", published_revision: 3, published_title: "A", published_at: "2026-11-10T00:00:00+00:00",
  published_meta: { summary: "S", format: "video", cover_url: "javascript:alert(1)", cover_alt: "x" },
}
const entry: SiteEntry = mapEntry(row)

describe("supabase site service", () => {
  it("maps published columns into a card, dropping unsafe covers", () => {
    expect(entry).toEqual({ id: "e1", slug: "a", title: "A", summary: "S", format: "video", cover_url: "", cover_alt: "x", revision: 3, published_at: row.published_at })
  })

  it("selects explicit published columns and only published rows", async () => {
    const { client, calls } = fakeClient({ content_documents: { data: [row], error: null } })
    const page = await createSupabaseSiteService(client,"org").listEntries({ limit: 12 })
    expect(page.items).toHaveLength(1)
    const select = calls.find((c) => c.method === "select")!
    expect(select.args[0]).toBe(ENTRY_COLUMNS)
    expect(String(select.args[0])).not.toMatch(/\bbody\b|review_note|\*/)
    expect(calls).toContainEqual({ table: "content_documents", method: "not", args: ["published_at", "is", null] })
    expect(calls).toContainEqual({ table: "content_documents", method: "limit", args: [13] })
  })

  it("sanitizes keywords before building PostgREST filters", async () => {
    const { client, calls } = fakeClient({ content_documents: { data: [], error: null } })
    await createSupabaseSiteService(client,"org").listEntries({ keyword: "a,b),published_at.is.null" })
    const or = calls.find((c) => c.method === "or")!
    expect(String(or.args[0])).toBe("published_title.ilike.*a b published at is null*,published_meta->>summary.ilike.*a b published at is null*")
  })

  it("keeps safe media and source references in published bodies", async () => {
    const ref = { title: "项目文档", url: "https://example.com/docs" }
    const meta = { media: [{ kind: "video", url: "javascript:alert(1)" }, { kind: "video", url: "https://v.example/a.mp4" }], source_refs: [{ title: "t", url: "http://x" }, ref] }
    const { client } = fakeClient({ content_documents: { data: { published_body: "x", published_meta: meta }, error: null } })
    const body = await createSupabaseSiteService(client,"org").readEntry(entry)
    expect(body.media.map((m) => m.url)).toEqual(["https://v.example/a.mp4"])
    expect(body.source_refs).toEqual([ref])
  })

  it("treats a missing body as unpublished", async () => {
    const { client } = fakeClient({ content_documents: { data: null, error: null } })
    await expect(createSupabaseSiteService(client,"org").readEntry(entry)).rejects.toThrow("内容不存在或已下线。")
  })

  it("maps database errors to reader-safe messages", async () => {
    const { client } = fakeClient({ content_documents: { data: null, error: { message: "relation internal_x does not exist", code: "42P01" } } })
    await expect(createSupabaseSiteService(client,"org").listEntries({})).rejects.toThrow("内容服务暂时不可用，请稍后重试。")
  })
})

it("requires organization scoping even when the public client exists",()=>{
const {client}=fakeClient({})
expect(()=>createSupabaseSiteService(client,"")).toThrow("所属组织")
})
it("pins list, slug and body to one organization and guards revision changes", async()=>{
const {client,calls}=fakeClient({content_documents:[{data:[row],error:null},{data:row,error:null},{data:null,error:null}]})
const service=createSupabaseSiteService(client,"org-1")
await service.listEntries({format:'video',ids:['e1']})
await service.getEntry(row.slug)
await expect(service.readEntry(entry)).rejects.toThrow("下线")
expect(calls.filter(c=>c.method==='eq'&&c.args[0]==='organization_id'&&c.args[1]==='org-1')).toHaveLength(3)
expect(calls).toContainEqual({table:'content_documents',method:'eq',args:['published_revision',3]})
expect(calls).toContainEqual({table:'content_documents',method:'in',args:['id',['e1']]})
})

it("filters the channel before pagination and reads the latest dated issue",async()=>{
 const {client,calls}=fakeClient({content_documents:{data:[],error:null}})
 await createSupabaseSiteService(client,"org").listEntries({channel:"daily",newestIssue:true})
 expect(calls).toContainEqual({table:"content_documents",method:"eq",args:["published_meta->>channel","daily"]})
 expect(calls.find(c=>c.method==="order")?.args[0]).toBe("published_meta->>issue_date")
})

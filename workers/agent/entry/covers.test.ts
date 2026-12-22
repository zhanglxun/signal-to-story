// @vitest-environment node
// POST /v1/covers over a real HTTP server and PGlite, with a fake image model and a fake upload.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { createSupabaseTestDb, seedOrganization, type SeededOrganization, type SupabaseTestDb } from "../../../testing/db/pglite-harness"
import { NodeChatBackend, sqlUserData } from "../backends/chat-db"
import { NodeBackend, sqlRpc } from "../backends/node-backend"
import { DashScopeImageGenerator, type ImageGenerator, readImageConfig } from "../drivers/dashscope-image"
import { type ChatHttpServer, createChatHttpServer, listen } from "./http"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
let db: SupabaseTestDb
let org: SeededOrganization
let node: { id: string; token: string }
let documentId: string
const servers: ChatHttpServer[] = []

beforeAll(async () => {
  db = await createSupabaseTestDb()
  org = await seedOrganization(db, { members: [{ role: "owner" }, { role: "viewer" }] })
  await db.asUser(org.members.owner, async (tx) => {
    node = (await tx.query<{ r: typeof node }>("select public.create_runner_node($1,'A') as r", [org.organizationId])).rows[0].r
    const item = (await tx.query<{ id: string }>("insert into public.work_items(organization_id,title) values($1,'Card') returning id", [org.organizationId])).rows[0].id
    documentId = (await tx.query<{ id: string }>("insert into public.content_documents(organization_id,work_item_id,platform,title,body) values($1,$2,'master','AI 落地','正文') returning id", [org.organizationId, item])).rows[0].id
  })
}, 60_000)
afterAll(async () => { await db.close() })
afterEach(async () => {
  for (const entry of servers.splice(0)) await new Promise<void>((resolve) => { entry.server.closeAllConnections(); entry.server.close(() => resolve()) })
})

async function start(generate = vi.fn<ImageGenerator["generate"]>(async () => ({ bytes: PNG, contentType: "image/png" as const })), enabled = true) {
  const rpc = sqlRpc((fn) => db.asAnon(fn))
  const jobs = new NodeBackend(rpc, node.token)
  const upload = vi.fn(async (_token: string, path: string) => `https://files.example.test/${path}`)
  const entry = createChatHttpServer({
    nodeId: node.id,
    node: new NodeChatBackend(rpc, node.token),
    verifyUser: async (token) => (org.members[token] ? { id: org.members[token] } : null),
    userData: (_token, user) => sqlUserData((fn) => db.asUser(user.id, fn)),
    runtimes: { availability: () => "unknown", create: () => { throw new Error("unused") }, prepareRegenerate: async () => undefined },
    covers: enabled ? { images: { model: "fake-image", generate }, upload, complete: (id, epoch, status, result, error) => jobs.complete(id, epoch, status, result, error, null) } : undefined,
  })
  servers.push(entry)
  const port = await listen(entry.server, 0, "127.0.0.1")
  const post = (user: string | null, body: unknown = { document_id: documentId, direction: "加一座灯塔" }) =>
    fetch(`http://127.0.0.1:${port}/v1/covers`, { method: "POST", headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer ${user}` } : {}) }, body: JSON.stringify(body) })
  return { post, generate, upload }
}
const lastJob = async () => (await db.asPostgres((tx) => tx.query<{ status: string; error: string | null; steps: number }>(
  "select status, error, (select count(*)::int from public.agent_job_steps s where s.job_id=j.id) as steps from public.agent_jobs j where kind='cover_image' order by created_at desc limit 1"))).rows[0]

describe("POST /v1/covers", () => {
  it("records the job, generates in the house style and uploads as the user", async () => {
    const { post, generate, upload } = await start()
    const res = await post("owner")
    expect(res.status).toBe(200)
    const body = (await res.json()) as { cover_url: string; cover_alt: string }
    expect(body.cover_url).toMatch(new RegExp(`^https://files\\.example\\.test/${org.organizationId}/${documentId}-[0-9a-f]{8}\\.png$`))
    expect(body.cover_alt).toContain("AI 落地")
    const prompt = generate.mock.calls[0][0].prompt
    for (const part of ["橙红色太阳", "旅人", "AI 落地", "加一座灯塔", "不出现任何文字"]) expect(prompt).toContain(part)
    expect(upload.mock.calls[0][0]).toBe("owner")
    expect(await lastJob()).toEqual({ status: "succeeded", error: null, steps: 1 })
  })

  it("records a failed generation and does not retry it", async () => {
    const { post, generate, upload } = await start(vi.fn(async () => { throw new Error("额度不足") }))
    const res = await post("owner")
    expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([502, "upstream_failed"])
    expect(generate).toHaveBeenCalledTimes(1)
    expect(upload).not.toHaveBeenCalled()
    expect(await lastJob()).toMatchObject({ status: "failed", error: "额度不足" })
  })

  it("refuses without spending: no login, no permission, bad input, too often, no image model", async () => {
    const { post, generate } = await start()
    expect((await post(null)).status).toBe(401)
    expect((await post("viewer")).status).toBe(403)
    expect((await post("owner", { document_id: "x" })).status).toBe(422)
    expect((await post("owner", { document_id: crypto.randomUUID() })).status).toBe(404)
    expect(generate).not.toHaveBeenCalled()
    await post("owner"); await post("owner")
    expect((await post("owner")).status).toBe(429)
    const off = await start(undefined, false)
    expect((await off.post("owner")).status).toBe(503)
  })
})

describe("DashScope image driver", () => {
  const config = { baseUrl: "https://ws.cn-beijing.maas.aliyuncs.com", apiKey: "k", model: "qwen-image-3.0" }
  const input = { prompt: "p", negativePrompt: "n", size: "1280*896" }
  const answer = (image: string) => new Response(JSON.stringify({ output: { choices: [{ message: { content: [{ image }] } }] } }))

  it("calls the synchronous API and downloads the PNG", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(answer("http://x.oss-cn-beijing.aliyuncs.com/a.png?sig=1")).mockResolvedValueOnce(new Response(PNG))
    expect((await new DashScopeImageGenerator(config, fetchImpl).generate(input)).bytes).toEqual(PNG)
    expect(fetchImpl.mock.calls[0][0]).toBe(`${config.baseUrl}/api/v1/services/aigc/multimodal-generation/generation`)
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toMatchObject({ model: "qwen-image-3.0", parameters: { size: "1280*896", n: 1, prompt_extend: false } })
    expect(String(fetchImpl.mock.calls[1][0])).toMatch(/^https:/)
  })

  it("rejects provider errors, foreign hosts and files that are not PNG", async () => {
    const run = (...responses: Response[]) => {
      const fetchImpl = vi.fn<typeof fetch>()
      responses.forEach((r) => fetchImpl.mockResolvedValueOnce(r))
      return new DashScopeImageGenerator(config, fetchImpl).generate(input)
    }
    await expect(run(new Response(JSON.stringify({ code: "InvalidApiKey", message: "bad" }), { status: 401 }))).rejects.toThrow("InvalidApiKey")
    await expect(run(answer("https://evil.example/a.png"))).rejects.toThrow("意外的图片地址")
    await expect(run(answer("https://x.aliyuncs.com/a.png"), new Response("<html>"))).rejects.toThrow("不是 PNG")
  })

  it("reuses the Qwen generator key only when no image key is set", () => {
    const qwen = { SENSE_LLM_PROVIDER: "qwen", SENSE_LLM_API_KEY: "a", SENSE_LLM_BASE_URL: "https://ws.example.com/compatible-mode/v1" }
    expect(readImageConfig(qwen)).toEqual({ baseUrl: "https://ws.example.com", apiKey: "a", model: "qwen-image-3.0" })
    expect(readImageConfig({ ...qwen, SENSE_IMAGE_API_KEY: "b" })).toEqual({ baseUrl: "https://dashscope.aliyuncs.com", apiKey: "b", model: "qwen-image-3.0" })
    expect(readImageConfig({ ...qwen, SENSE_LLM_PROVIDER: "deepseek" })).toBeNull()
  })
})

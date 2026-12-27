// @vitest-environment node
// Portrait Studio (DB-D19, 20261227100000_portrait_studio.sql): zero new tables.
// Verifies reuse of prompt_examples (styles), membership_orders (order_kind='portrait'),
// assets (asset_type='portrait_studio'), and agent_jobs + node_* RPCs without regressing subscriptions.
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createSupabaseTestDb, seedOrganization, type SupabaseTestDb } from "../../../testing/db/pglite-harness"

let db: SupabaseTestDb

beforeAll(async () => {
  db = await createSupabaseTestDb()
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe("portrait studio DB-D19 migration", () => {
  it("keeps public schema at 24 tables (zero new tables)", async () => {
    const count = await db.asPostgres(async (tx) => {
      const res = await tx.query<{ count: string }>(
        `select count(*) as count from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
      )
      return Number(res.rows[0].count)
    })
    expect(count).toBe(24)
  })

  it("seeds 9 wedding styles into prompt_examples idempotently and isolates usage_type", async () => {
    const org = await seedOrganization(db, {
      members: [{ role: "owner" }, { role: "viewer" }],
    })
    const owner = org.members.owner
    const viewer = org.members.viewer

    // Viewer lacks content.manage / account.manage
    await expect(
      db.asUser(viewer, (tx) => tx.query("select public.seed_portrait_styles($1)", [org.organizationId])),
    ).rejects.toThrow()

    const first = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ n: number }>("select public.seed_portrait_styles($1) as n", [org.organizationId])
      return res.rows[0].n
    })
    expect(first).toBe(9)

    // Idempotent second run inserts 0
    const second = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ n: number }>("select public.seed_portrait_styles($1) as n", [org.organizationId])
      return res.rows[0].n
    })
    expect(second).toBe(0)

    // General prompt_examples stays empty; portrait_style has 9 rows
    const counts = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ usage_type: string; c: string }>(
        `select usage_type, count(*) as c from public.prompt_examples where organization_id = $1 group by usage_type`,
        [org.organizationId],
      )
      return Object.fromEntries(res.rows.map((r) => [r.usage_type, Number(r.c)]))
    })
    expect(counts.portrait_style).toBe(9)
    expect(counts.general).toBeUndefined()
  })

  it("manages portrait orders in membership_orders, registers portrait_studio assets, and completes node CLI workflow", async () => {
    const org = await seedOrganization(db, {
      members: [{ role: "owner" }, { role: "viewer" }],
    })
    const owner = org.members.owner
    const viewer = org.members.viewer

    await db.asUser(owner, (tx) => tx.query("select public.seed_portrait_styles($1)", [org.organizationId]))

    // Create portrait order (no user_id, xianyu channel, P-prefixed order_no)
    const order = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{
        id: string
        order_kind: string
        order_no: string
        channel: string
        status: string
        fulfillment_status: string
        user_id: string | null
      }>(
        `select * from public.create_portrait_order($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          org.organizationId,
          "张小姐-日系胶片9张套餐",
          9900,
          "xianyu",
          "paid",
          "XY-20261227-001",
          JSON.stringify({
            customer_name: "张小姐",
            customer_contact: "闲鱼ID: zhang_01",
            style_key: "japanese-film-natural",
            frame_count: 9,
            aspect_ratio: "3:4",
          }),
        ],
      )
      return res.rows[0]
    })
    expect(order.order_kind).toBe("portrait")
    expect(order.order_no.startsWith("P")).toBe(true)
    expect(order.channel).toBe("xianyu")
    expect(order.status).toBe("paid")
    expect(order.fulfillment_status).toBe("pending_input")
    expect(order.user_id).toBeNull()

    // Viewer can read portrait orders (has content.view) but cannot mutate
    const readable = await db.asUser(viewer, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `select id from public.membership_orders where id = $1 and order_kind = 'portrait'`,
        [order.id],
      )
      return res.rows
    })
    expect(readable).toHaveLength(1)

    await expect(
      db.asUser(viewer, (tx) => tx.query("select public.delete_portrait_order($1)", [order.id])),
    ).rejects.toThrow()

    // Subscription admin RPC must reject portrait order
    await expect(
      db.asUser(owner, (tx) => tx.query("select public.admin_close_membership_order($1, 'test')", [order.id])),
    ).rejects.toThrow()

    // Register multi-person reference photos into assets (asset_type = 'portrait_studio')
    const refAsset = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ id: number; asset_type: string; category: string; metadata: Record<string, unknown> }>(
        `select * from public.register_portrait_asset($1, 'ref_photo', $2, $3, $4, $5::jsonb)`,
        [
          order.id,
          `${order.order_no}-新娘-参考1`,
          "https://cdn.example.com/signal-story/portrait/refs/bride-1.jpg",
          "qiniu://bucket/signal-story/portrait/refs/bride-1.jpg",
          JSON.stringify({ subject_id: "sub_1", subject_role: "新娘", qiniu_key: "signal-story/portrait/refs/bride-1.jpg", source: "upload" }),
        ],
      )
      return res.rows[0]
    })
    expect(refAsset.asset_type).toBe("portrait_studio")
    expect(refAsset.category).toBe("ref_photo")
    expect(refAsset.metadata.order_id).toBe(order.id)

    // Create runner node and verify upload scope
    const node = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ data: { id: string; token: string } }>(
        `select public.create_runner_node($1, 'mac-portrait') as data`,
        [org.organizationId],
      )
      return res.rows[0].data
    })

    const scope = await db.asAnon(async (tx) => {
      const res = await tx.query<{ data: { ok: boolean; node_id: string } }>(
        `select public.node_verify_upload_scope($1, $2) as data`,
        [node.token, org.organizationId],
      )
      return res.rows[0].data
    })
    expect(scope.ok).toBe(true)
    expect(scope.node_id).toBe(node.id)

    // Enqueue portrait_plan job -> node claims -> reads context -> saves plan -> completes
    const job = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ id: string; kind: string; status: string }>(
        `select * from public.enqueue_portrait_job($1, 'portrait_plan', 'gemini', null, null)`,
        [order.id],
      )
      return res.rows[0]
    })
    expect(job.kind).toBe("portrait_plan")

    const claimed = await db.asAnon(async (tx) => {
      const res = await tx.query<{ data: { id: string; lease_epoch: number } | null }>(
        `select public.node_claim($1, array['portrait_plan', 'portrait_generate'], 120) as data`,
        [node.token],
      )
      return res.rows[0].data
    })
    expect(claimed?.id).toBe(job.id)

    const ctx = await db.asAnon(async (tx) => {
      const res = await tx.query<{
        data: { order: { id: string }; style: { style_key: string } | null; assets: Array<{ id: number }> }
      }>(`select public.node_portrait_order_context($1, $2) as data`, [node.token, job.id])
      return res.rows[0].data
    })
    expect(ctx.order.id).toBe(order.id)
    expect(ctx.style?.style_key).toBe("japanese-film-natural")
    expect(ctx.assets).toHaveLength(1)

    await db.asAnon((tx) =>
      tx.query(`select public.node_save_portrait_plan($1, $2, $3, $4, $5::jsonb, $6::jsonb)`, [
        node.token,
        job.id,
        claimed!.lease_epoch,
        "日系老巷自然光叙事",
        JSON.stringify({ passed: true, issues: [] }),
        JSON.stringify([
          { index: 1, story_beat: "门廊问候", shot_size: "环境大景", prompt: "Frame 1 prompt", status: "planned", outputs: [] },
        ]),
      ]),
    )

    // Save frame output asset + contact sheet via node_save_portrait_output
    const saved = await db.asAnon(async (tx) => {
      const res = await tx.query<{
        data: {
          asset: { id: number; asset_type: string; category: string }
          order: { fulfillment_status: string; fulfillment_payload: { frames: Array<{ outputs: unknown[]; selected_asset_id: number }> } }
        }
      }>(`select public.node_save_portrait_output($1, $2, $3, 'frame_output', 1, $4, $5, $6, $7::jsonb) as data`, [
        node.token,
        job.id,
        claimed!.lease_epoch,
        `${order.order_no}-第01帧`,
        "https://cdn.example.com/signal-story/portrait/outputs/frame-01.png",
        "qiniu://bucket/signal-story/portrait/outputs/frame-01.png",
        JSON.stringify({ qiniu_key: "signal-story/portrait/outputs/frame-01.png", source: "cli", cli_key: "gemini" }),
      ])
      return res.rows[0].data
    })

    expect(saved.asset.asset_type).toBe("portrait_studio")
    expect(saved.asset.category).toBe("frame_output")
    expect(saved.order.fulfillment_status).toBe("in_review")
    expect(saved.order.fulfillment_payload.frames[0].outputs).toHaveLength(1)
    expect(saved.order.fulfillment_payload.frames[0].selected_asset_id).toBe(saved.asset.id)
  })
})

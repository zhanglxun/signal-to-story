// @vitest-environment node
// End-to-end worker test for Portrait Studio (`portrait_plan` + `portrait_generate`) over PGlite + NodeBackend
// with fake local CLI executor and fake Qiniu uploader (zero network, zero real CLI calls).
import { existsSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createSupabaseTestDb, seedOrganization, type SupabaseTestDb } from "../../../testing/db/pglite-harness"
import { NodeBackend, sqlRpc } from "../backends/node-backend"
import type { PortraitAssetUploader } from "../drivers/node-qiniu-uploader"
import type { PortraitCliExecutor } from "../drivers/portrait-cli-runner"
import { createPortraitGenerateHandler, createPortraitPlanHandler, NodePortraitStore } from "./portrait-cli"

let db: SupabaseTestDb

beforeAll(async () => {
  db = await createSupabaseTestDb()
}, 60_000)

afterAll(async () => {
  await db?.close()
})

const TINY_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

describe("portrait CLI worker handlers", () => {
  it("runs portrait_plan then portrait_generate through local CLI workspace and uploads to Qiniu", async () => {
    const org = await seedOrganization(db, { members: [{ role: "owner" }] })
    const owner = org.members.owner

    await db.asUser(owner, (tx) => tx.query("select public.seed_portrait_styles($1)", [org.organizationId]))

    const order = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ id: string; order_no: string }>(
        `select id, order_no from public.create_portrait_order($1, '王先生婚纱照', 12900, 'xianyu', 'paid', 'XY-99', $2::jsonb)`,
        [
          org.organizationId,
          JSON.stringify({
            customer_name: "王先生",
            style_key: "japanese-film-natural",
            frame_count: 2,
            aspect_ratio: "3:4",
            subjects: [
              {
                id: "sub_1",
                role: "新娘",
                note: "长发",
                assets: [{ asset_id: 1, url: "https://cdn.example.com/refs/bride.jpg", qiniu_key: "refs/bride.jpg", name: "bride.jpg" }],
              },
            ],
          }),
        ],
      )
      return res.rows[0]
    })

    const node = await db.asUser(owner, async (tx) => {
      const res = await tx.query<{ data: { id: string; token: string } }>(
        `select public.create_runner_node($1, 'mac-test') as data`,
        [org.organizationId],
      )
      return res.rows[0].data
    })

    const rpc = sqlRpc((fn) => db.asAnon(fn))
    const backend = new NodeBackend(rpc, node.token)
    const store = new NodePortraitStore(rpc, node.token)
    const uploadedFiles: string[] = []
    const uploader: PortraitAssetUploader = {
      async upload(input) {
        uploadedFiles.push(input.filename)
        const key = `signal-story/${input.purpose}/${input.filename}`
        return { bucket: "test-bucket", key, localPath: `qiniu://test-bucket/${key}`, publicUrl: `https://cdn.example.com/${key}` }
      },
    }
    const fakeFetch: typeof fetch = async () => new Response(TINY_PNG, { status: 200, headers: { "content-type": "image/png" } })

    let sawSkillFile = false
    let sawRefFile = false
    const cli: PortraitCliExecutor = {
      async run(input) {
        sawSkillFile = existsSync(path.join(input.cwd, "skill", "SKILL.md"))
        sawRefFile = input.refRelPaths.length === 1 && existsSync(path.join(input.cwd, input.refRelPaths[0]))
        if (input.prompt.includes("outputs/plan.json")) {
          writeFileSync(
            path.join(input.cwd, "outputs", "plan.json"),
            JSON.stringify({
              creative_brief: "日系自然光双人叙事",
              frames: [
                {
                  index: 1,
                  story_beat: "老宅门廊牵手",
                  shot_size: "环境大景",
                  composition: "门框框架",
                  action: "牵手走出木门回头笑",
                  expression_gaze: "自然大笑互相看",
                  camera_foreground: "35mm平视前景绿植",
                  location_prop: "老宅木门",
                  prompt: "Frame 1 standalone prompt",
                },
                {
                  index: 2,
                  story_beat: "窗边整理发丝",
                  shot_size: "面部特写",
                  composition: "居中特写",
                  action: "轻拂耳边碎发",
                  expression_gaze: "温柔闭眼微笑",
                  camera_foreground: "85mm浅景深",
                  location_prop: "老宅窗台白纱",
                  prompt: "Frame 2 standalone prompt",
                },
              ],
            }),
            "utf8",
          )
          return { stdout: '{"ok":true}', stderr: "", exitCode: 0 }
        }
        const match = input.prompt.match(/outputs\/frame-(\d+)\.png/)
        const idx = match?.[1] ?? "01"
        writeFileSync(path.join(input.cwd, "outputs", `frame-${idx}.png`), TINY_PNG)
        return { stdout: `{"ok":true,"file":"outputs/frame-${idx}.png"}`, stderr: "", exitCode: 0 }
      },
    }

    const planHandler = createPortraitPlanHandler({ store, cli, uploader, fetchImpl: fakeFetch })
    const genHandler = createPortraitGenerateHandler({ store, cli, uploader, fetchImpl: fakeFetch })

    // 1. Enqueue & run portrait_plan
    await db.asUser(owner, (tx) => tx.query("select * from public.enqueue_portrait_job($1, 'portrait_plan', 'gemini', null, null)", [order.id]))
    const claimedPlan = await backend.claim(["portrait_plan", "portrait_generate"], 120)
    expect(claimedPlan).not.toBeNull()
    const planOutcome = await planHandler({
      job: {
        id: claimedPlan!.id,
        organizationId: claimedPlan!.organization_id,
        workItemId: null,
        kind: claimedPlan!.kind,
        payload: claimedPlan!.payload,
        target: null,
        approvalRequestId: null,
        createdBy: owner,
        limits: { maxRounds: 3, maxHops: 8, budgetCents: 300, tokenBudget: null },
        leaseEpoch: Number(claimedPlan!.lease_epoch),
      },
      claimed: claimedPlan!,
      backend,
      leaseSeconds: 120,
      generator: {} as never,
    })
    expect(planOutcome.status).toBe("succeeded")
    expect(sawSkillFile).toBe(true)
    expect(sawRefFile).toBe(true)

    // 2. Enqueue & run portrait_generate for frame [1]
    await db.asUser(owner, (tx) => tx.query("select * from public.enqueue_portrait_job($1, 'portrait_generate', 'codex', array[1], null)", [order.id]))
    const claimedGen = await backend.claim(["portrait_plan", "portrait_generate"], 120)
    expect(claimedGen).not.toBeNull()
    const genOutcome = await genHandler({
      job: {
        id: claimedGen!.id,
        organizationId: claimedGen!.organization_id,
        workItemId: null,
        kind: claimedGen!.kind,
        payload: claimedGen!.payload,
        target: null,
        approvalRequestId: null,
        createdBy: owner,
        limits: { maxRounds: 3, maxHops: 8, budgetCents: 300, tokenBudget: null },
        leaseEpoch: Number(claimedGen!.lease_epoch),
      },
      claimed: claimedGen!,
      backend,
      leaseSeconds: 120,
      generator: {} as never,
    })
    expect(genOutcome.status).toBe("succeeded")
    expect(uploadedFiles).toHaveLength(1)

    // Verify order payload + assets table updated
    const check = await db.asUser(owner, async (tx) => {
      const ordRes = await tx.query<{
        fulfillment_status: string
        fulfillment_payload: { creative_brief: string; frames: Array<{ outputs: Array<{ asset_id: number }> }> }
      }>("select fulfillment_status, fulfillment_payload from public.membership_orders where id = $1", [order.id])
      const assetRes = await tx.query<{ id: number; asset_type: string; category: string }>(
        "select id, asset_type, category from public.assets where organization_id = $1 and asset_type = 'portrait_studio'",
        [org.organizationId],
      )
      return { order: ordRes.rows[0], assets: assetRes.rows }
    })

    expect(check.order.fulfillment_status).toBe("in_review")
    expect(check.order.fulfillment_payload.creative_brief).toBe("日系自然光双人叙事")
    expect(check.order.fulfillment_payload.frames[0].outputs).toHaveLength(1)
    expect(check.assets).toHaveLength(1)
    expect(check.assets[0].category).toBe("frame_output")
  })
})

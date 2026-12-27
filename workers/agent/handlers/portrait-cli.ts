/**
 * Local CLI worker handlers for Portrait Studio (`portrait_plan` and `portrait_generate`).
 *
 * Workflow:
 * 1. Load order + style + portrait_studio assets via node_portrait_order_context RPC.
 * 2. Prepare isolated `0700` workspace: refs/ (downloaded customer photos), skill/ (ai-wedding-photo-skill),
 *    order.json, outputs/.
 * 3. Run local `gemini` / `codex` / `agy` CLI (filtered env, no secrets).
 * 4. Persist plan (`node_save_portrait_plan`) or upload generated frames to Qiniu (`NodeQiniuUploader`)
 *    and register them in `assets` + order payload (`node_save_portrait_output`).
 * 5. Build optional 3x3 contact sheet via make_contact_sheet.py when >= 9 frames are ready.
 * 6. Always remove the isolated temp workspace in `finally`.
 */
import { execFile } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import type { RpcCall } from "../backends/node-backend"
import type { PortraitAssetUploader } from "../drivers/node-qiniu-uploader"
import type { PortraitCliExecutor, PortraitCliKey } from "../drivers/portrait-cli-runner"
import type { JobHandler } from "../job-handlers"
import {
  buildFrameGenerateCliPrompt,
  buildPlanCliPrompt,
  findCuratedStyle,
  parsePortraitPlanOutput,
  type PortraitFrameSpec,
  type PortraitStyleContext,
  type PortraitSubjectSummary,
} from "../loop/portrait"

const execFileAsync = promisify(execFile)
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
const SKILL_DIR = path.join(REPO_ROOT, "workers", "agent", "skills", "ai-wedding-photo")
const CONTACT_SHEET_SCRIPT = path.join(SKILL_DIR, "scripts", "make_contact_sheet.py")

export interface PortraitOrderContext {
  job: { id: string; organization_id: string; kind: string; payload: Record<string, unknown>; lease_epoch: number }
  order: {
    id: string
    organization_id: string
    order_no: string
    plan_name: string
    fulfillment_status: string
    fulfillment_payload: Record<string, unknown>
  }
  style: {
    id: number
    title: string
    prompt_text: string
    negative_prompt: string | null
    style_key: string | null
    style_meta: Record<string, unknown> | null
  } | null
  assets: Array<{
    id: number
    category: string
    name: string
    cloud_url: string | null
    local_path: string | null
    metadata: Record<string, unknown> | null
  }>
}

export interface PortraitStore {
  loadContext(jobId: string): Promise<PortraitOrderContext>
  savePlan(input: {
    jobId: string
    leaseEpoch: number
    creativeBrief: string
    diversityCheck: Record<string, unknown>
    frames: unknown[]
  }): Promise<void>
  saveOutput(input: {
    jobId: string
    leaseEpoch: number
    category: "frame_output" | "contact_sheet"
    frameIndex: number | null
    name: string
    cloudUrl: string
    localPath: string
    metadata: Record<string, unknown>
  }): Promise<void>
}

export class NodePortraitStore implements PortraitStore {
  private readonly rpc: RpcCall
  private readonly token: string

  constructor(rpc: RpcCall, token: string) {
    this.rpc = rpc
    this.token = token
  }

  async loadContext(jobId: string): Promise<PortraitOrderContext> {
    const { data, error } = await this.rpc("node_portrait_order_context", { p_token: this.token, p_job_id: jobId })
    if (error || !data) throw new Error(`node_portrait_order_context: ${error?.message ?? "空响应"}`)
    return data as PortraitOrderContext
  }

  async savePlan(input: {
    jobId: string
    leaseEpoch: number
    creativeBrief: string
    diversityCheck: Record<string, unknown>
    frames: unknown[]
  }): Promise<void> {
    const { error } = await this.rpc("node_save_portrait_plan", {
      p_token: this.token,
      p_job_id: input.jobId,
      p_lease_epoch: input.leaseEpoch,
      p_creative_brief: input.creativeBrief,
      p_diversity_check: input.diversityCheck,
      p_frames: input.frames,
    })
    if (error) throw new Error(`node_save_portrait_plan: ${error.message}`)
  }

  async saveOutput(input: {
    jobId: string
    leaseEpoch: number
    category: "frame_output" | "contact_sheet"
    frameIndex: number | null
    name: string
    cloudUrl: string
    localPath: string
    metadata: Record<string, unknown>
  }): Promise<void> {
    const { error } = await this.rpc("node_save_portrait_output", {
      p_token: this.token,
      p_job_id: input.jobId,
      p_lease_epoch: input.leaseEpoch,
      p_category: input.category,
      p_frame_index: input.frameIndex,
      p_name: input.name,
      p_cloud_url: input.cloudUrl,
      p_local_path: input.localPath,
      p_metadata: input.metadata,
    })
    if (error) throw new Error(`node_save_portrait_output: ${error.message}`)
  }
}

export interface PortraitHandlerDeps {
  store: PortraitStore
  cli: PortraitCliExecutor
  uploader: PortraitAssetUploader
  fetchImpl?: typeof fetch
  skillDir?: string
  tempRoot?: string
}

function asCliKey(value: unknown): PortraitCliKey {
  if (value === "codex" || value === "agy" || value === "gemini") return value
  return "gemini"
}

function resolveStyleContext(ctx: PortraitOrderContext): PortraitStyleContext {
  const payload = ctx.order.fulfillment_payload ?? {}
  const styleKey = ctx.style?.style_key ?? (typeof payload.style_key === "string" ? payload.style_key : "japanese-film-natural")
  const curated = findCuratedStyle(styleKey)
  return {
    key: styleKey,
    title: ctx.style?.title ?? (typeof payload.style_title === "string" ? payload.style_title : curated?.nameZh ?? "日系胶片自然风"),
    promptText: ctx.style?.prompt_text ?? curated?.cameraLanguage ?? "自然真实的人像写真风格",
    negativePrompt: ctx.style?.negative_prompt ?? curated?.avoid ?? null,
    meta: (ctx.style?.style_meta ?? undefined) as PortraitStyleContext["meta"],
  }
}

function safeExtFromUrl(url: string, contentType?: string | null): string {
  if (contentType?.includes("png")) return "png"
  if (contentType?.includes("webp")) return "webp"
  const lower = url.toLowerCase().split("?")[0]
  if (lower.endsWith(".png")) return "png"
  if (lower.endsWith(".webp")) return "webp"
  return "jpg"
}

function contentTypeFromExt(filePath: string): "image/png" | "image/jpeg" | "image/webp" {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === ".png") return "image/png"
  if (ext === ".webp") return "image/webp"
  return "image/jpeg"
}

async function prepareWorkspace(
  ctx: PortraitOrderContext,
  deps: PortraitHandlerDeps,
  signal?: AbortSignal,
): Promise<{ workDir: string; subjects: PortraitSubjectSummary[]; refRelPaths: string[] }> {
  const workDir = mkdtempSync(path.join(deps.tempRoot ?? tmpdir(), `s2s-portrait-${ctx.job.id.slice(0, 8)}-`))
  const refsDir = path.join(workDir, "refs")
  const outputsDir = path.join(workDir, "outputs")
  const skillDest = path.join(workDir, "skill")
  mkdirSync(refsDir, { recursive: true, mode: 0o700 })
  mkdirSync(outputsDir, { recursive: true, mode: 0o700 })

  const skillSrc = deps.skillDir ?? SKILL_DIR
  if (existsSync(skillSrc)) {
    cpSync(skillSrc, skillDest, { recursive: true })
  }

  const fetchImpl = deps.fetchImpl ?? fetch
  const payload = ctx.order.fulfillment_payload ?? {}
  const rawSubjects = Array.isArray(payload.subjects) ? payload.subjects : []
  const refAssets = ctx.assets.filter((a) => a.category === "ref_photo" && a.cloud_url)
  const assetById = new Map(refAssets.map((a) => [a.id, a]))

  const subjects: PortraitSubjectSummary[] = []
  const refRelPaths: string[] = []
  let fileSeq = 0

  const downloadRef = async (url: string, label: string): Promise<string | null> => {
    try {
      const res = await fetchImpl(url, { signal })
      if (!res.ok) return null
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.byteLength === 0) return null
      fileSeq += 1
      const ext = safeExtFromUrl(url, res.headers.get("content-type"))
      const safeLabel = label.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, "").slice(0, 20) || "subject"
      const rel = `refs/${String(fileSeq).padStart(2, "0")}_${safeLabel}.${ext}`
      writeFileSync(path.join(workDir, rel), bytes)
      refRelPaths.push(rel)
      return rel
    } catch {
      return null
    }
  }

  if (rawSubjects.length > 0) {
    for (let i = 0; i < rawSubjects.length; i++) {
      const item = rawSubjects[i] as Record<string, unknown>
      const id = typeof item.id === "string" ? item.id : `sub_${i + 1}`
      const role = typeof item.role === "string" && item.role.trim() ? item.role.trim() : `主体${i + 1}`
      const note = typeof item.note === "string" ? item.note : undefined
      const rawAssets = Array.isArray(item.assets) ? item.assets : []
      const downloaded: string[] = []
      for (const ref of rawAssets) {
        const refObj = ref as Record<string, unknown>
        const url =
          (typeof refObj.url === "string" && refObj.url) ||
          (typeof refObj.asset_id === "number" ? assetById.get(refObj.asset_id)?.cloud_url : null)
        if (!url) continue
        const rel = await downloadRef(url, role)
        if (rel) downloaded.push(rel)
      }
      subjects.push({ id, role, note, refFiles: downloaded })
    }
  } else if (refAssets.length > 0) {
    const downloaded: string[] = []
    for (const asset of refAssets) {
      if (!asset.cloud_url) continue
      const rel = await downloadRef(asset.cloud_url, asset.name || "subject")
      if (rel) downloaded.push(rel)
    }
    subjects.push({ id: "sub_1", role: "主要人物", refFiles: downloaded })
  }

  writeFileSync(
    path.join(workDir, "order.json"),
    JSON.stringify(
      {
        order_no: ctx.order.order_no,
        plan_name: ctx.order.plan_name,
        style: resolveStyleContext(ctx),
        aspect_ratio: payload.aspect_ratio ?? "3:4",
        frame_count: payload.frame_count ?? 9,
        requirements: payload.requirements ?? "",
        subjects,
      },
      null,
      2,
    ),
    "utf8",
  )

  return { workDir, subjects, refRelPaths }
}

function findGeneratedFrameFile(workDir: string, frameIndex: number, expectedRel: string): string | null {
  const exact = path.join(workDir, expectedRel)
  if (existsSync(exact)) return exact
  const outputsDir = path.join(workDir, "outputs")
  if (!existsSync(outputsDir)) return null
  const padded = String(frameIndex).padStart(2, "0")
  const candidates = readdirSync(outputsDir).filter((name) => /\.(png|jpe?g|webp)$/i.test(name))
  const byIndex = candidates.find((name) => name.includes(`frame-${padded}`) || name.includes(`frame_${padded}`) || name.includes(`frame-${frameIndex}`))
  if (byIndex) return path.join(outputsDir, byIndex)
  return null
}

async function tryBuildContactSheet(
  workDir: string,
  frameFilePaths: string[],
  orderNo: string,
  organizationId: string,
  jobId: string,
  leaseEpoch: number,
  cliKey: PortraitCliKey,
  deps: PortraitHandlerDeps,
  signal?: AbortSignal,
): Promise<boolean> {
  if (frameFilePaths.length < 9 || !existsSync(CONTACT_SHEET_SCRIPT)) return false
  const sheetInDir = path.join(workDir, "sheet-input")
  const sheetOut = path.join(workDir, "outputs", "contact-sheet.jpg")
  mkdirSync(sheetInDir, { recursive: true })
  frameFilePaths.slice(0, 9).forEach((src, i) => {
    const ext = path.extname(src) || ".png"
    cpSync(src, path.join(sheetInDir, `${String(i + 1).padStart(2, "0")}${ext}`))
  })
  try {
    await execFileAsync("python3", [CONTACT_SHEET_SCRIPT, sheetInDir, sheetOut, "--size", "1200", "--gap", "6"], {
      timeout: 30_000,
    })
    if (!existsSync(sheetOut)) return false
    const bytes = new Uint8Array(readFileSync(sheetOut))
    const uploaded = await deps.uploader.upload({
      organizationId,
      purpose: "portrait_sheet",
      contentType: "image/jpeg",
      bytes,
      filename: `${orderNo}-contact-sheet.jpg`,
      signal,
    })
    await deps.store.saveOutput({
      jobId,
      leaseEpoch,
      category: "contact_sheet",
      frameIndex: null,
      name: `${orderNo}-九宫格样片`,
      cloudUrl: uploaded.publicUrl,
      localPath: uploaded.localPath,
      metadata: { qiniu_key: uploaded.key, source: "contact_sheet", cli_key: cliKey },
    })
    return true
  } catch {
    return false
  }
}

export function createPortraitPlanHandler(deps: PortraitHandlerDeps): JobHandler {
  return async ({ job, backend, leaseSeconds, signal }) => {
    const ctx = await deps.store.loadContext(job.id)
    const cliKey = asCliKey(ctx.job.payload.cli_key)
    const payload = ctx.order.fulfillment_payload ?? {}
    const style = resolveStyleContext(ctx)
    const aspectRatio = typeof payload.aspect_ratio === "string" && payload.aspect_ratio ? payload.aspect_ratio : "3:4"
    const frameCount = typeof payload.frame_count === "number" && payload.frame_count >= 1 && payload.frame_count <= 12 ? payload.frame_count : 9
    const requirements = typeof payload.requirements === "string" ? payload.requirements : undefined
    const customerName = typeof payload.customer_name === "string" ? payload.customer_name : undefined

    let workDir: string | null = null
    try {
      const prepared = await prepareWorkspace(ctx, deps, signal)
      workDir = prepared.workDir
      await backend.heartbeat(job.id, job.leaseEpoch, leaseSeconds)

      const prompt = buildPlanCliPrompt({
        orderNo: ctx.order.order_no,
        customerName,
        style,
        aspectRatio,
        frameCount,
        requirements,
        subjects: prepared.subjects,
      })

      const runResult = await deps.cli.run({
        cliKey,
        cwd: workDir,
        prompt,
        refRelPaths: prepared.refRelPaths,
        signal,
      })
      if (runResult.exitCode !== 0 && !existsSync(path.join(workDir, "outputs", "plan.json"))) {
        throw new Error(`本地 ${cliKey} CLI 执行失败（exit ${runResult.exitCode}）：${(runResult.stderr || runResult.stdout).slice(0, 400)}`)
      }

      const planFile = path.join(workDir, "outputs", "plan.json")
      const rawJson = existsSync(planFile) ? readFileSync(planFile, "utf8") : runResult.stdout
      const parsed = parsePortraitPlanOutput(rawJson)

      const existingFrames = Array.isArray(payload.frames) ? (payload.frames as Array<Record<string, unknown>>) : []
      const existingByIdx = new Map(existingFrames.map((f) => [Number(f.index), f]))
      const mergedFrames = parsed.frames.map((frame) => {
        const prev = existingByIdx.get(frame.index)
        return {
          ...frame,
          status: Array.isArray(prev?.outputs) && prev.outputs.length > 0 ? "succeeded" : "planned",
          outputs: Array.isArray(prev?.outputs) ? prev.outputs : [],
          selected_asset_id: typeof prev?.selected_asset_id === "number" ? prev.selected_asset_id : null,
        }
      })

      await deps.store.savePlan({
        jobId: job.id,
        leaseEpoch: job.leaseEpoch,
        creativeBrief: parsed.creativeBrief,
        diversityCheck: parsed.diversity as unknown as Record<string, unknown>,
        frames: mergedFrames,
      })

      const result = {
        order_id: ctx.order.id,
        cli_key: cliKey,
        frame_count: mergedFrames.length,
        diversity_passed: parsed.diversity.passed,
      }
      await backend.complete(job.id, job.leaseEpoch, "succeeded", result, null, null)
      return { status: "succeeded", reason: `已生成 ${mergedFrames.length} 帧导演分镜`, roundsExecuted: 1, costCents: 0 }
    } finally {
      if (workDir) {
        try {
          rmSync(workDir, { recursive: true, force: true })
        } catch {
          // best-effort cleanup
        }
      }
    }
  }
}

export function createPortraitGenerateHandler(deps: PortraitHandlerDeps): JobHandler {
  return async ({ job, backend, leaseSeconds, signal }) => {
    const ctx = await deps.store.loadContext(job.id)
    const cliKey = asCliKey(ctx.job.payload.cli_key)
    const payload = ctx.order.fulfillment_payload ?? {}
    const style = resolveStyleContext(ctx)
    const aspectRatio = typeof payload.aspect_ratio === "string" && payload.aspect_ratio ? payload.aspect_ratio : "3:4"
    const requirements = typeof payload.requirements === "string" ? payload.requirements : undefined
    const allFrames = Array.isArray(payload.frames) ? (payload.frames as PortraitFrameSpec[]) : []
    if (allFrames.length === 0) {
      throw new Error("订单尚未生成分镜规划，请先执行「AI 规划分镜」")
    }

    const requestedIndexes = Array.isArray(ctx.job.payload.frame_indexes)
      ? new Set(ctx.job.payload.frame_indexes.map((n) => Number(n)).filter((n) => Number.isInteger(n)))
      : null
    const targetFrames = requestedIndexes
      ? allFrames.filter((f) => requestedIndexes.has(f.index))
      : allFrames

    if (targetFrames.length === 0) {
      throw new Error("未匹配到需要生成的目标分镜")
    }

    let workDir: string | null = null
    try {
      const prepared = await prepareWorkspace(ctx, deps, signal)
      workDir = prepared.workDir
      const generatedFiles: string[] = []
      const completedIndexes: number[] = []

      for (const frame of targetFrames) {
        await backend.heartbeat(job.id, job.leaseEpoch, leaseSeconds)
        const padded = String(frame.index).padStart(2, "0")
        const outputRelPath = `outputs/frame-${padded}.png`
        const prompt = buildFrameGenerateCliPrompt({
          orderNo: ctx.order.order_no,
          style,
          aspectRatio,
          requirements,
          subjects: prepared.subjects,
          frame,
          outputRelPath,
        })

        const runResult = await deps.cli.run({
          cliKey,
          cwd: workDir,
          prompt,
          refRelPaths: prepared.refRelPaths,
          signal,
        })

        const filePath = findGeneratedFrameFile(workDir, frame.index, outputRelPath)
        if (!filePath) {
          throw new Error(
            `第 ${frame.index} 帧未在 ${outputRelPath} 生成图片（exit ${runResult.exitCode}）：${(runResult.stderr || runResult.stdout).slice(0, 300)}`,
          )
        }

        const bytes = new Uint8Array(readFileSync(filePath))
        const contentType = contentTypeFromExt(filePath)
        const uploaded = await deps.uploader.upload({
          organizationId: ctx.order.organization_id,
          purpose: "portrait_output",
          contentType,
          bytes,
          filename: `${ctx.order.order_no}-frame-${padded}${path.extname(filePath) || ".png"}`,
          signal,
        })

        await deps.store.saveOutput({
          jobId: job.id,
          leaseEpoch: job.leaseEpoch,
          category: "frame_output",
          frameIndex: frame.index,
          name: `${ctx.order.order_no}-第${padded}帧-${frame.story_beat.slice(0, 24)}`,
          cloudUrl: uploaded.publicUrl,
          localPath: uploaded.localPath,
          metadata: {
            qiniu_key: uploaded.key,
            source: "cli",
            cli_key: cliKey,
            shot_size: frame.shot_size,
          },
        })

        generatedFiles.push(filePath)
        completedIndexes.push(frame.index)
      }

      const sheetCreated = await tryBuildContactSheet(
        workDir,
        generatedFiles,
        ctx.order.order_no,
        ctx.order.organization_id,
        job.id,
        job.leaseEpoch,
        cliKey,
        deps,
        signal,
      )

      const result = {
        order_id: ctx.order.id,
        cli_key: cliKey,
        generated_frames: completedIndexes,
        contact_sheet_created: sheetCreated,
      }
      await backend.complete(job.id, job.leaseEpoch, "succeeded", result, null, null)
      return {
        status: "succeeded",
        reason: `已生成 ${completedIndexes.length} 帧成片${sheetCreated ? "及九宫格" : ""}`,
        roundsExecuted: completedIndexes.length,
        costCents: 0,
      }
    } finally {
      if (workDir) {
        try {
          rmSync(workDir, { recursive: true, force: true })
        } catch {
          // best-effort cleanup
        }
      }
    }
  }
}

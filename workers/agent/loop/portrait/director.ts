/**
 * Pure directing, diversity-checking, and model-adapter logic for Portrait Studio.
 * Implements wenyachen/ai-wedding-photo-skill rules without env/network/fs imports.
 */
import { findCuratedStyle, type PortraitStyleSpec } from "./styles"

export type PortraitAdapterModel = "openai" | "gemini" | "midjourney" | "jimeng" | "doubao" | "universal"

export interface PortraitSubjectSummary {
  id: string
  role: string
  note?: string
  refFiles: string[]
}

export interface PortraitFrameSpec {
  index: number
  story_beat: string
  shot_size: string
  composition: string
  action: string
  expression_gaze: string
  camera_foreground: string
  location_prop: string
  prompt: string
  negative_prompt?: string
}

export interface PortraitDiversityIssue {
  code: string
  message: string
}

export interface PortraitDiversityReport {
  passed: boolean
  summary: {
    total: number
    wideCount: number
    mediumCount: number
    closeCount: number
    detailCount: number
    movementCount: number
    directGazeCount: number
    standingCount: number
  }
  issues: PortraitDiversityIssue[]
}

export interface PortraitStyleContext {
  key: string
  title: string
  promptText: string
  negativePrompt?: string | null
  meta?: Partial<{
    mood: string
    setting: string
    palette: string
    light: string
    wardrobe: string
    camera_language: string
    avoid: string
  }>
}

export interface PortraitPlanPromptInput {
  orderNo: string
  customerName?: string
  style: PortraitStyleContext
  aspectRatio: string
  frameCount: number
  requirements?: string
  subjects: PortraitSubjectSummary[]
}

export interface PortraitGeneratePromptInput {
  orderNo: string
  style: PortraitStyleContext
  aspectRatio: string
  requirements?: string
  subjects: PortraitSubjectSummary[]
  frame: PortraitFrameSpec
  outputRelPath: string
}

export interface ParsedPortraitPlan {
  creativeBrief: string
  frames: PortraitFrameSpec[]
  diversity: PortraitDiversityReport
}

const WIDE_RE = /(wide|full[- ]?body|establishing|大景|全景|全身|远景|航拍|剪影大景)/i
const MEDIUM_RE = /(medium|waist|half[- ]?body|中景|半身|互动中景)/i
const CLOSE_RE = /(close[- ]?up|facial|portrait|特写|近景|面部|贴脸)/i
const DETAIL_RE = /(detail|ring|veil|hand|paw|overhead|low angle|doorway|reflection|foreground|细节|戒指|头纱|手部|俯拍|低机位|门框|窗格|倒影)/i
const MOVEMENT_RE = /(walk|run|dance|spin|cycle|climb|open|pour|cook|read|play|adjust|pack|whisper|laugh|奔跑|走|散步|转身|起舞|骑行|玩耍|整理|倒茶|翻书|踏浪|低语|奔|跑|行)/i
const DIRECT_GAZE_RE = /(camera[- ]?aware|direct[- ]?to[- ]?camera|looking at camera|看镜头|直视镜头|面向镜头)/i
const FORMAL_STANDING_RE = /(formal|side[- ]?by[- ]?side standing|standing portrait|并排站|正立|标准站姿|正面站拍)/i

function normalizeText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback
}

function diffColumns(a: PortraitFrameSpec, b: PortraitFrameSpec): number {
  const pairs: Array<[string, string]> = [
    [a.story_beat, b.story_beat],
    [a.shot_size, b.shot_size],
    [a.composition, b.composition],
    [a.action, b.action],
    [a.expression_gaze, b.expression_gaze],
    [a.camera_foreground, b.camera_foreground],
    [a.location_prop, b.location_prop],
  ]
  return pairs.reduce((count, [left, right]) => (left.toLowerCase() !== right.toLowerCase() ? count + 1 : count), 0)
}

/**
 * Evaluates a shot plan against the 6 diversity rules in references/shot-direction.md.
 * Thresholds scale gently when frameCount < 7 so smaller packages (e.g. 4-6 frames) remain practical.
 */
export function evaluateShotDiversity(frames: readonly PortraitFrameSpec[]): PortraitDiversityReport {
  const total = frames.length
  const issues: PortraitDiversityIssue[] = []
  let wideCount = 0
  let mediumCount = 0
  let closeCount = 0
  let detailCount = 0
  let movementCount = 0
  let directGazeCount = 0
  let standingCount = 0
  const locationCounts = new Map<string, number>()

  for (const frame of frames) {
    const shotAndCam = `${frame.shot_size} ${frame.composition} ${frame.camera_foreground}`
    if (WIDE_RE.test(shotAndCam)) wideCount++
    if (MEDIUM_RE.test(shotAndCam)) mediumCount++
    if (CLOSE_RE.test(shotAndCam)) closeCount++
    if (DETAIL_RE.test(`${shotAndCam} ${frame.location_prop} ${frame.story_beat}`)) detailCount++
    if (MOVEMENT_RE.test(`${frame.action} ${frame.story_beat}`)) movementCount++
    if (DIRECT_GAZE_RE.test(frame.expression_gaze)) directGazeCount++
    if (FORMAL_STANDING_RE.test(`${frame.action} ${frame.composition}`)) standingCount++
    const locKey = frame.location_prop.trim().toLowerCase()
    if (locKey) locationCounts.set(locKey, (locationCounts.get(locKey) ?? 0) + 1)
  }

  if (total === 0) {
    issues.push({ code: "empty_plan", message: "分镜列表为空，至少需要规划 1 帧。" })
  } else {
    const minWide = total >= 7 ? 2 : 1
    const minMedium = total >= 7 ? 2 : 1
    const minClose = total >= 7 ? 2 : 1
    const minMove = total >= 7 ? 3 : Math.min(2, total)
    if (wideCount < minWide) issues.push({ code: "few_wide", message: `环境大景/全身帧不足（当前 ${wideCount}，建议至少 ${minWide}）。` })
    if (mediumCount < minMedium) issues.push({ code: "few_medium", message: `互动中景帧不足（当前 ${mediumCount}，建议至少 ${minMedium}）。` })
    if (closeCount < minClose) issues.push({ code: "few_close", message: `面部/情绪特写帧不足（当前 ${closeCount}，建议至少 ${minClose}）。` })
    if (total >= 4 && detailCount < 1) issues.push({ code: "missing_detail", message: "缺少细节或非常规机位帧（戒指/头纱/门框/俯拍等）。" })
    if (movementCount < minMove) issues.push({ code: "few_actions", message: `动态动作或具体事件帧不足（当前 ${movementCount}，建议至少 ${minMove}）。` })
    if (directGazeCount > 2) issues.push({ code: "too_many_direct_gaze", message: `直视镜头帧过多（当前 ${directGazeCount}，上限 2）。` })
    if (standingCount > 2) issues.push({ code: "too_many_standing", message: `正式并排站姿过多（当前 ${standingCount}，上限 2）。` })

    for (const [loc, count] of locationCounts.entries()) {
      if (count > 2) {
        issues.push({ code: "repeated_location", message: `同一场景/背景「${loc.slice(0, 32)}」重复出现 ${count} 次（上限 2）。` })
      }
    }

    for (let i = 1; i < frames.length; i++) {
      const diffs = diffColumns(frames[i - 1], frames[i])
      if (diffs < 4) {
        issues.push({
          code: "adjacent_too_similar",
          message: `第 ${frames[i - 1].index} 帧与第 ${frames[i].index} 帧仅在 ${diffs} 列有差异（要求至少 4 列不同）。`,
        })
      }
    }
  }

  return {
    passed: issues.length === 0,
    summary: { total, wideCount, mediumCount, closeCount, detailCount, movementCount, directGazeCount, standingCount },
    issues,
  }
}

function buildIdentityHeader(subjects: readonly PortraitSubjectSummary[]): string {
  if (subjects.length === 0) {
    return "Preserve every uploaded subject's real facial structure, ethnicity, age range, hairstyle, glasses, natural skin texture, and pet markings without face slimming or heavy retouching."
  }
  const lines = subjects.map((sub, i) => {
    const files = sub.refFiles.length ? `参考照：${sub.refFiles.join(", ")}` : "未附参考照"
    const note = sub.note?.trim() ? `（特征备注：${sub.note.trim()}）` : ""
    return `主体 ${i + 1} [${sub.role}]${note} — ${files}`
  })
  return [
    "严格身份保持要求（将参考照视为人物/宠物身份参考，而非风格参考）：",
    ...lines,
    "保留真实五官轮廓、肤色与自然皮肤纹理、年龄感、眼镜、发型与宠物品种花色；严禁自动瘦脸、过度磨皮、幼态化或生成多余路人。",
  ].join("\n")
}

/**
 * Adapts one standalone frame into a copy-ready or model-ready prompt per references/model-adapters.md.
 */
export function adaptFramePrompt(input: {
  frame: PortraitFrameSpec
  style: PortraitStyleContext
  subjects: readonly PortraitSubjectSummary[]
  aspectRatio: string
  model: PortraitAdapterModel
}): { prompt: string; negativePrompt: string } {
  const { frame, style, subjects, aspectRatio, model } = input
  const curated: PortraitStyleSpec | undefined = findCuratedStyle(style.key)
  const avoid = style.negativePrompt?.trim() || style.meta?.avoid || curated?.avoid || "face distortion, extra fingers, duplicate people, plastic skin"
  const palette = style.meta?.palette || curated?.palette || ""
  const light = style.meta?.light || curated?.light || ""
  const wardrobe = style.meta?.wardrobe || curated?.wardrobe || ""
  const camera = style.meta?.camera_language || curated?.cameraLanguage || ""
  const subjectText = subjects.length
    ? subjects.map((s, idx) => `参考图组${idx + 1}对应${s.role}${s.note ? `(${s.note})` : ""}`).join("；")
    : "参考图中的人物主体"

  if (model === "midjourney") {
    const clauses = [
      `wedding photograph of ${subjectText}, exact identity preservation from attached reference portraits`,
      `${curated?.nameEn ?? style.title} style`,
      `story beat: ${frame.story_beat}`,
      `action: ${frame.action}`,
      `expression: ${frame.expression_gaze}`,
      `${frame.shot_size}, ${frame.composition}, ${frame.camera_foreground}`,
      `setting: ${frame.location_prop}`,
      wardrobe ? `wardrobe: ${wardrobe}` : "",
      light ? `lighting: ${light}` : "",
      palette ? `palette: ${palette}` : "",
      `natural skin texture, candid editorial photography --ar ${aspectRatio} --stylize 180 --chaos 8 --no ${avoid}`,
    ].filter(Boolean)
    return { prompt: clauses.join(", "), negativePrompt: avoid }
  }

  if (model === "jimeng" || model === "doubao") {
    const header =
      model === "doubao"
        ? `以上传的人物/宠物照片作为身份参考（${subjectText}），严格保持五官结构、眼镜、发型、年龄感、肤色和宠物花纹不变。`
        : `严格保持上传参考照中人物身份一致（${subjectText}），仅生成这一张独立成片，不要拼图。`
    const body = [
      header,
      `风格方向：${style.title}。${style.promptText}`,
      `本帧故事节拍：${frame.story_beat}。`,
      `具体动作：${frame.action}。表情与视线：${frame.expression_gaze}。`,
      `景别与构图：${frame.shot_size}，${frame.composition}，机位与前景：${frame.camera_foreground}。`,
      `场景与道具：${frame.location_prop}。`,
      wardrobe ? `服装造型：${wardrobe}。` : "",
      light ? `光线与质感：${light}${camera ? `，${camera}` : ""}。` : "",
      `画幅比例 ${aspectRatio}。不要改变人物面部特征，不要过度磨皮瘦脸，不要生成多余人物或手指畸形，避免：${avoid}。`,
    ]
      .filter(Boolean)
      .join("\n")
    return { prompt: body, negativePrompt: avoid }
  }

  if (model === "gemini") {
    const body = [
      `Using the uploaded reference photos strictly as identity references (${subjectText}), generate ONE standalone high-resolution portrait photograph (aspect ratio ${aspectRatio}).`,
      buildIdentityHeader(subjects),
      `Style Direction (${style.title}): ${style.promptText}`,
      `Frame #${frame.index} Story Beat: ${frame.story_beat}.`,
      `Concrete Action: ${frame.action}. Expression & Gaze: ${frame.expression_gaze}.`,
      `Framing & Camera: ${frame.shot_size}, ${frame.composition}, ${frame.camera_foreground}.`,
      `Environment & Props: ${frame.location_prop}.`,
      wardrobe ? `Wardrobe: ${wardrobe}.` : "",
      light || palette ? `Lighting & Palette: ${[light, palette, camera].filter(Boolean).join("; ")}.` : "",
      `Exclusions: Do not alter facial structure, glasses, hair, or pet markings; do not generate collages, extra limbs, extra people, or plastic skin; avoid ${avoid}.`,
    ]
      .filter(Boolean)
      .join("\n")
    return { prompt: body, negativePrompt: avoid }
  }

  // OpenAI / ChatGPT Images & universal natural-language prompt
  const body = [
    `Using the uploaded reference portraits (${subjectText}), create one standalone wedding/portrait photograph in aspect ratio ${aspectRatio}.`,
    `Preserve exact facial structure, ethnicity, age range, glasses, hairstyle, natural skin texture, and any pet markings. Apply ${style.title}: ${style.promptText}`,
    `This frame's unique story beat is: ${frame.story_beat}. Subjects are actively performing: ${frame.action}. Expression and gaze: ${frame.expression_gaze}.`,
    `Use ${frame.shot_size}, ${frame.composition}, camera/foreground: ${frame.camera_foreground}, setting/props: ${frame.location_prop}.`,
    [wardrobe && `Wardrobe: ${wardrobe}`, light && `Lighting: ${light}`, palette && `Palette: ${palette}`, camera && `Camera language: ${camera}`]
      .filter(Boolean)
      .join(". "),
    `Do not produce a multi-panel collage, do not alter identity or apply heavy face retouching, and avoid: ${avoid}.`,
  ]
    .filter(Boolean)
    .join("\n")
  return { prompt: body, negativePrompt: avoid }
}

/**
 * Prompt fed to local `gemini` / `codex` / `agy` CLI to inspect refs/ + skill/ and produce outputs/plan.json.
 */
export function buildPlanCliPrompt(input: PortraitPlanPromptInput): string {
  const curated = findCuratedStyle(input.style.key)
  const recipeText = curated?.shotRecipe.length ? `\n参考镜头节奏（按需融合客户诉求）：${curated.shotRecipe.join("；")}` : ""
  return [
    `你是「星火工厂 · 人物写真工坊」的资深婚纱/人像摄影导演。`,
    `当前工作目录已为你准备好：`,
    `- ./refs/ ：客户上传的人物/宠物参考照（请直接查看图片以识别真实五官、发型、眼镜、肤色、年龄感与宠物花纹）`,
    `- ./skill/ ：ai-wedding-photo-skill 的完整规则（SKILL.md、references/styles.md、references/shot-direction.md、references/model-adapters.md）`,
    `- ./order.json ：订单结构化信息`,
    ``,
    `订单号：${input.orderNo}${input.customerName ? ` · 客户：${input.customerName}` : ""}`,
    `选定风格：${input.style.title}（${input.style.key}）`,
    `风格指引：${input.style.promptText}`,
    input.style.negativePrompt ? `禁忌项：${input.style.negativePrompt}` : "",
    recipeText,
    `目标画幅：${input.aspectRatio} · 目标帧数：${input.frameCount} 帧`,
    input.requirements ? `客户特殊要求：${input.requirements}` : "",
    ``,
    buildIdentityHeader(input.subjects),
    ``,
    `【硬性导演要求】`,
    `1. 严格遵守 ./skill/references/shot-direction.md：相邻帧至少在 4 列上有实质差异；正脸直视镜头 ≤ 2 帧；正式并排站姿 ≤ 2 帧；至少包含环境大景、互动中景、面部特写与细节/非常规机位。`,
    `2. 每帧的 prompt 必须是一段独立、完整、自包含、带明确身份保持说明的生图提示词，严禁要求单次生成拼图或九宫格。`,
    `3. 请同时把结果写入 ./outputs/plan.json，并在最终回复中输出同一份合法 JSON（不要附加多余解释）。`,
    ``,
    `输出 JSON 格式：`,
    `{`,
    `  "creative_brief": "整套拍摄创意简报（中文，150字内）",`,
    `  "frames": [`,
    `    {`,
    `      "index": 1,`,
    `      "story_beat": "故事节拍",`,
    `      "shot_size": "景别（环境大景/互动中景/面部特写/细节特写）",`,
    `      "composition": "构图方式",`,
    `      "action": "具体可观察动作",`,
    `      "expression_gaze": "表情与视线方向",`,
    `      "camera_foreground": "机位高度与前景",`,
    `      "location_prop": "具体场景与道具",`,
    `      "prompt": "本帧完整独立生图提示词",`,
    `      "negative_prompt": "本帧负面/禁忌提示词"`,
    `    }`,
    `  ]`,
    `}`,
  ]
    .filter((line) => line !== undefined)
    .join("\n")
}

/**
 * Prompt fed to local `gemini` / `codex` / `agy` CLI to generate ONE standalone frame and save it to outputRelPath.
 */
export function buildFrameGenerateCliPrompt(input: PortraitGeneratePromptInput): string {
  const adapted = adaptFramePrompt({
    frame: input.frame,
    style: input.style,
    subjects: input.subjects,
    aspectRatio: input.aspectRatio,
    model: "gemini",
  })
  const refList = input.subjects.flatMap((s) => s.refFiles)
  return [
    `请根据当前工作目录 ./refs/ 中的人物/宠物参考照，为订单 ${input.orderNo} 生成第 ${input.frame.index} 帧独立高清写真照片，并将生成的图片文件直接保存到：${input.outputRelPath}`,
    refList.length ? `本单参考照文件：${refList.join(", ")}` : "",
    ``,
    `【核心规则】`,
    `1. 必须仅生成这一张独立照片（严禁拼图、严禁九宫格、严禁多格漫画）。`,
    `2. 严格保持 ./refs/ 中每个人物/宠物的真实面容、发型、眼镜、肤质与宠物花纹。`,
    `3. 图片画幅比例：${input.aspectRatio}。`,
    input.requirements ? `4. 客户补充要求：${input.requirements}` : "",
    ``,
    `【本帧导演提示词】`,
    input.frame.prompt?.trim() || adapted.prompt,
    ``,
    `【禁忌与排除项】`,
    input.frame.negative_prompt?.trim() || adapted.negativePrompt,
    ``,
    `完成后请确认文件已写入 ${input.outputRelPath}，并用简短 JSON 回复：{"ok": true, "file": "${input.outputRelPath}"}`,
  ]
    .filter(Boolean)
    .join("\n")
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : trimmed
  const firstBrace = candidate.indexOf("{")
  const lastBrace = candidate.lastIndexOf("}")
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("CLI 返回中未找到有效的 JSON 分镜对象")
  }
  const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as unknown
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("分镜结果必须是 JSON 对象")
  }
  return parsed as Record<string, unknown>
}

export function parsePortraitPlanOutput(rawText: string): ParsedPortraitPlan {
  const obj = extractJsonObject(rawText)
  const rawFrames = Array.isArray(obj.frames) ? obj.frames : []
  if (rawFrames.length === 0) throw new Error("分镜结果缺少 frames 数组")

  const frames: PortraitFrameSpec[] = rawFrames.map((item, idx) => {
    const rec = item && typeof item === "object" ? (item as Record<string, unknown>) : {}
    return {
      index: typeof rec.index === "number" && Number.isInteger(rec.index) && rec.index > 0 ? rec.index : idx + 1,
      story_beat: normalizeText(rec.story_beat, `第 ${idx + 1} 帧`),
      shot_size: normalizeText(rec.shot_size, "互动中景"),
      composition: normalizeText(rec.composition, "三分法构图"),
      action: normalizeText(rec.action, "自然互动"),
      expression_gaze: normalizeText(rec.expression_gaze, "温柔微笑，彼此对视"),
      camera_foreground: normalizeText(rec.camera_foreground, "35mm平视"),
      location_prop: normalizeText(rec.location_prop, "主场景"),
      prompt: normalizeText(rec.prompt),
      negative_prompt: normalizeText(rec.negative_prompt) || undefined,
    }
  })

  if (frames.some((f) => !f.prompt)) {
    throw new Error("存在缺少独立生图提示词（prompt）的分镜")
  }

  return {
    creativeBrief: normalizeText(obj.creative_brief),
    frames,
    diversity: evaluateShotDiversity(frames),
  }
}

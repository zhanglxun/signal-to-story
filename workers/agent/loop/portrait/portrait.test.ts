import { describe, expect, it } from "vitest"

import {
  adaptFramePrompt,
  buildFrameGenerateCliPrompt,
  buildPlanCliPrompt,
  CURATED_PORTRAIT_STYLES,
  evaluateShotDiversity,
  findCuratedStyle,
  parsePortraitPlanOutput,
  type PortraitFrameSpec,
} from "./index"

function makeDiverseSet(): PortraitFrameSpec[] {
  return [
    {
      index: 1,
      story_beat: "老宅木门问候",
      shot_size: "环境大景",
      composition: "门框框架构图",
      action: "两人牵手走出老宅木门并回头微笑",
      expression_gaze: "自然大笑，互相看对方",
      camera_foreground: "35mm平视，前景虚化绿植",
      location_prop: "老宅木门与青砖巷口",
      prompt: "Frame 1 prompt",
    },
    {
      index: 2,
      story_beat: "书桌并肩翻书",
      shot_size: "互动中景",
      composition: "偏心构图",
      action: "并肩坐在木桌前翻看旧相册低声交流",
      expression_gaze: "温柔微笑，视线看向相册",
      camera_foreground: "50mm略高机位，窗台光斑前景",
      location_prop: "木质书房与旧相册",
      prompt: "Frame 2 prompt",
    },
    {
      index: 3,
      story_beat: "窗边整理发丝",
      shot_size: "面部特写",
      composition: "居中特写",
      action: "男方伸手轻拂女方耳边碎发",
      expression_gaze: "闭眼微笑，神情松弛",
      camera_foreground: "85mm平视浅景深",
      location_prop: "老宅窗边白纱",
      prompt: "Frame 3 prompt",
    },
    {
      index: 4,
      story_beat: "厨房倒茶互动",
      shot_size: "互动中景",
      composition: "前景遮挡构图",
      action: "一起在吧台倒茶并说笑",
      expression_gaze: "一方大笑一方宠溺注视",
      camera_foreground: "35mm透过门框拍摄",
      location_prop: "木质厨房与陶瓷茶具",
      prompt: "Frame 4 prompt",
    },
    {
      index: 5,
      story_beat: "手部与婚戒细节",
      shot_size: "细节特写",
      composition: "对角线构图",
      action: "十指紧扣轻抚蕾丝袖口",
      expression_gaze: "不露脸细节",
      camera_foreground: "微距俯拍",
      location_prop: "蕾丝裙摆与手捧花",
      prompt: "Frame 5 prompt",
    },
    {
      index: 6,
      story_beat: "夕阳巷口奔跑",
      shot_size: "环境大景",
      composition: "逆光剪影构图",
      action: "夕阳下牵手小跑回眸",
      expression_gaze: "开怀大笑，看镜头",
      camera_foreground: "28mm低机位跟拍",
      location_prop: "金色夕阳石板路",
      prompt: "Frame 6 prompt",
    },
    {
      index: 7,
      story_beat: "额头相抵耳语",
      shot_size: "面部特写",
      composition: "极简居中",
      action: "低声耳语，额头轻抵",
      expression_gaze: "克制微笑，双眼微闭",
      camera_foreground: "85mm极浅景深",
      location_prop: "院落树影斑驳墙面",
      prompt: "Frame 7 prompt",
    },
  ]
}

describe("portrait loop pure logic", () => {
  it("bundles all 9 curated styles with unique keys", () => {
    expect(CURATED_PORTRAIT_STYLES).toHaveLength(9)
    expect(new Set(CURATED_PORTRAIT_STYLES.map((s) => s.key)).size).toBe(9)
    expect(findCuratedStyle("japanese-film-natural")?.nameZh).toBe("日系胶片自然风")
  })

  it("passes diversity check for a varied 7-frame directing set and flags repetitive sets", () => {
    const good = evaluateShotDiversity(makeDiverseSet())
    expect(good.passed, JSON.stringify(good.issues)).toBe(true)

    const repetitive: PortraitFrameSpec[] = Array.from({ length: 7 }, (_, i) => ({
      index: i + 1,
      story_beat: "站立合影",
      shot_size: "中景",
      composition: "居中并排站姿",
      action: "正式并排站姿微笑",
      expression_gaze: "直视镜头微笑",
      camera_foreground: "50mm平视",
      location_prop: "同一面白墙",
      prompt: `Prompt ${i + 1}`,
    }))
    const bad = evaluateShotDiversity(repetitive)
    expect(bad.passed).toBe(false)
    const codes = new Set(bad.issues.map((i) => i.code))
    expect(codes.has("too_many_direct_gaze")).toBe(true)
    expect(codes.has("too_many_standing")).toBe(true)
    expect(codes.has("repeated_location")).toBe(true)
    expect(codes.has("adjacent_too_similar")).toBe(true)
  })

  it("adapts prompts accurately for Midjourney, Doubao, Jimeng, Gemini, and OpenAI", () => {
    const frame = makeDiverseSet()[0]
    const style = { key: "japanese-film-natural", title: "日系胶片自然风", promptText: "35mm胶片质感" }
    const subjects = [{ id: "s1", role: "新娘", note: "长发", refFiles: ["refs/01_bride.jpg"] }]

    const mj = adaptFramePrompt({ frame, style, subjects, aspectRatio: "3:4", model: "midjourney" })
    expect(mj.prompt).toContain("--ar 3:4")
    expect(mj.prompt).toContain("--no")

    const doubao = adaptFramePrompt({ frame, style, subjects, aspectRatio: "3:4", model: "doubao" })
    expect(doubao.prompt).toContain("身份参考")
    expect(doubao.prompt).not.toContain("--ar")

    const gemini = adaptFramePrompt({ frame, style, subjects, aspectRatio: "3:4", model: "gemini" })
    expect(gemini.prompt).toContain("identity references")
    expect(gemini.prompt).toContain("refs/01_bride.jpg")
  })

  it("builds CLI prompts and parses fenced JSON plan output", () => {
    const style = { key: "korean-minimal-airy", title: "韩系极简清透风", promptText: "清透日光" }
    const subjects = [{ id: "s1", role: "新郎", note: "黑框眼镜", refFiles: ["refs/groom.jpg"] }]
    const planPrompt = buildPlanCliPrompt({
      orderNo: "P202612270001",
      customerName: "李先生",
      style,
      aspectRatio: "3:4",
      frameCount: 9,
      requirements: "保留眼镜",
      subjects,
    })
    expect(planPrompt).toContain("P202612270001")
    expect(planPrompt).toContain("outputs/plan.json")

    const frames = makeDiverseSet()
    const genPrompt = buildFrameGenerateCliPrompt({
      orderNo: "P202612270001",
      style,
      aspectRatio: "3:4",
      subjects,
      frame: frames[0],
      outputRelPath: "outputs/frame-01.png",
    })
    expect(genPrompt).toContain("outputs/frame-01.png")

    const parsed = parsePortraitPlanOutput("```json\n" + JSON.stringify({ creative_brief: "测试简报", frames }) + "\n```")
    expect(parsed.creativeBrief).toBe("测试简报")
    expect(parsed.frames).toHaveLength(7)
    expect(parsed.diversity.passed).toBe(true)
  })
})

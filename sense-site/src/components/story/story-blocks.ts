import MarkdownIt from "markdown-it"

/**
 * Story figures: an article stores data in ```story-<kind> fences (JSON), never code.
 * The site owns every bit of markup, motion and script. Unknown or invalid data is not drawn.
 *
 * This folder exists twice, byte for byte: sense-site and sense-console (preview). The two projects
 * share no code, so testing/story-parity.test.ts fails when the copies differ.
 */
export type Tone = "good" | "bad" | "plain"

type Base = { title: string; note?: string; source?: string }
export type CompareData = Base & {
  left: string
  right: string
  rows: { label: string; left: string; right: string; key?: boolean }[]
}
export type BarsData = Base & {
  unit?: string
  max: number
  groups: { title?: string; bars: { label: string; sub?: string; value: number; tone?: Tone }[] }[]
}
export type FunnelData = Base & { unit?: string; steps: { label: string; value: number; lost?: string }[] }
export type StepsData = Base & {
  steps: { title: string; text: string; result?: string; tone?: Tone }[]
}
export type SwitchesData = Base & {
  base: number
  unit?: string
  total: string
  items: { label: string; choices: { label: string; delta: number }[] }[]
}
export type RouteData = Base & {
  lanes: { name: string; text: string }[]
  cases: { label: string; lane: number; why: string }[]
}
export type PromptData = Base & { text: string }
export type CardsData = Base & { cards: { section: string; tag: string; front: string; back: string }[] }

export type StoryBlock =
  | { kind: "compare"; data: CompareData }
  | { kind: "bars"; data: BarsData }
  | { kind: "funnel"; data: FunnelData }
  | { kind: "steps"; data: StepsData }
  | { kind: "switches"; data: SwitchesData }
  | { kind: "route"; data: RouteData }
  | { kind: "prompt"; data: PromptData }
  | { kind: "cards"; data: CardsData }

type Obj = Record<string, unknown>
type Check = (value: unknown, at: string) => void

const fail = (at: string, message: string): never => {
  throw new Error(`${at} ${message}`)
}
const text =
  (max: number): Check =>
  (v, at) => {
    if (typeof v !== "string" || !v.trim()) fail(at, "需要文字")
    if ((v as string).length > max) fail(at, `超过 ${max} 字`)
  }
const number: Check = (v, at) => {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(at, "需要数字")
}
const positive: Check = (v, at) => {
  number(v, at)
  if ((v as number) < 0) fail(at, "不能是负数")
}
const flag: Check = (v, at) => {
  if (typeof v !== "boolean") fail(at, "需要 true 或 false")
}
const tone: Check = (v, at) => {
  if (v !== "good" && v !== "bad" && v !== "plain") fail(at, "只能是 good、bad、plain")
}
const maybe =
  (check: Check): Check =>
  (v, at) => {
    if (v !== undefined) check(v, at)
  }
const shape =
  (fields: Record<string, Check>): Check =>
  (v, at) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) fail(at, "需要对象")
    const extra = Object.keys(v as Obj).find((k) => !Object.hasOwn(fields, k))
    if (extra) fail(at, `有不认识的字段 ${extra}`)
    for (const [key, check] of Object.entries(fields)) check((v as Obj)[key], at ? `${at}.${key}` : key)
  }
const list =
  (check: Check, min: number, max: number): Check =>
  (v, at) => {
    if (!Array.isArray(v) || v.length < min || v.length > max) fail(at, `需要 ${min}～${max} 项`)
    ;(v as unknown[]).forEach((item, i) => check(item, `${at}[${i}]`))
  }

const base = { title: text(60), note: maybe(text(200)), source: maybe(text(200)) }
const schemas: Record<StoryBlock["kind"], Check> = {
  compare: shape({
    ...base,
    left: text(20),
    right: text(20),
    rows: list(shape({ label: text(20), left: text(80), right: text(100), key: maybe(flag) }), 2, 8),
  }),
  bars: shape({
    ...base,
    unit: maybe(text(8)),
    max: positive,
    groups: list(
      shape({
        title: maybe(text(40)),
        bars: list(shape({ label: text(40), sub: maybe(text(60)), value: positive, tone: maybe(tone) }), 1, 8),
      }),
      1,
      4
    ),
  }),
  funnel: shape({
    ...base,
    unit: maybe(text(8)),
    steps: list(shape({ label: text(40), value: positive, lost: maybe(text(60)) }), 2, 7),
  }),
  steps: shape({
    ...base,
    steps: list(shape({ title: text(40), text: text(160), result: maybe(text(80)), tone: maybe(tone) }), 2, 8),
  }),
  switches: shape({
    ...base,
    base: number,
    unit: maybe(text(8)),
    total: text(30),
    items: list(
      shape({ label: text(40), choices: list(shape({ label: text(20), delta: number }), 2, 4) }),
      1,
      10
    ),
  }),
  route: shape({
    ...base,
    lanes: list(shape({ name: text(20), text: text(80) }), 2, 4),
    cases: list(shape({ label: text(30), lane: positive, why: text(160) }), 2, 8),
  }),
  prompt: shape({ ...base, text: text(4000) }),
  cards: shape({
    ...base,
    cards: list(shape({ section: text(80), tag: text(8), front: text(40), back: text(120) }), 2, 8),
  }),
}

export const isStoryInfo = (info: string) => /^story-[a-z]+$/.test(info.trim())

export function parseStoryBlock(info: string, raw: string): StoryBlock | { error: string } {
  const kind = info.trim().replace(/^story-/, "")
  if (!Object.hasOwn(schemas, kind)) return { error: `不支持的图卡类型 ${kind}` }
  try {
    const data: unknown = JSON.parse(raw)
    schemas[kind as StoryBlock["kind"]](data, "")
    const block = { kind, data } as StoryBlock
    if (block.kind === "route" && block.data.cases.some((c) => !Object.hasOwn(block.data.lanes, c.lane)))
      return { error: `图卡 ${kind}：cases 指向了不存在的 lane` }
    if (block.kind === "bars" && block.data.groups.some((g) => g.bars.some((b) => b.value > block.data.max)))
      return { error: `图卡 ${kind}：有数值超过 max` }
    if (block.kind === "funnel" && block.data.steps.some((s, i, all) => i > 0 && s.value > all[i - 1].value))
      return { error: `图卡 ${kind}：漏斗的数值只能逐步减少` }
    return block
  } catch (error) {
    const reason = error instanceof SyntaxError ? "不是有效的 JSON" : (error as Error).message.trim()
    return { error: `图卡 ${kind}：${reason}` }
  }
}

export type StoryPart = { html: string } | { info: string; raw: string }

/** Renders Markdown with the caller's hardened renderer and cuts it at top-level story fences. */
export function renderStoryParts(md: MarkdownIt, source: string, env: object = {}): StoryPart[] {
  const parts: StoryPart[] = []
  const tokens = md.parse(source, env)
  let from = 0
  const flush = (to: number) => {
    if (to > from) parts.push({ html: md.renderer.render(tokens.slice(from, to), md.options, env) })
  }
  tokens.forEach((token, i) => {
    if (token.type !== "fence" || token.level !== 0 || !isStoryInfo(token.info)) return
    flush(i)
    parts.push({ info: token.info, raw: token.content })
    from = i + 1
  })
  flush(tokens.length)
  return parts
}

const plain = new MarkdownIt({ html: false })

/** Readable problems with an article's figures; empty when every figure can be drawn. */
export function storyProblems(source: string): string[] {
  const tokens = plain.parse(source, {})
  const headings = new Set(
    tokens.flatMap((t, i) => (t.type === "heading_open" && t.tag === "h2" ? [tokens[i + 1].content.trim()] : []))
  )
  return tokens.flatMap((t) => {
    if (t.type !== "fence" || !isStoryInfo(t.info)) return []
    if (t.level !== 0) return ["图卡不能放在列表或引用里"]
    const block = parseStoryBlock(t.info, t.content)
    if ("error" in block) return [block.error]
    return block.kind === "cards"
      ? block.data.cards
          .filter((c) => !headings.has(c.section))
          .map((c) => `图卡 cards：正文里没有「${c.section}」这一节`)
      : []
  })
}

/** The takeaway cards of an article, if it has a valid set. */
export function storyCards(source: string): CardsData["cards"] {
  for (const t of plain.parse(source, {})) {
    if (t.type !== "fence" || t.level !== 0 || t.info.trim() !== "story-cards") continue
    const block = parseStoryBlock(t.info, t.content)
    if (!("error" in block) && block.kind === "cards") return block.data.cards
  }
  return []
}

/** Article text without figure data, for word counts. */
export const withoutStoryBlocks = (source: string) =>
  source.replace(/^```story-[a-z]+[ \t]*\r?\n[\s\S]*?^```[ \t]*$/gm, "")

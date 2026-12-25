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

/** Building blocks of a story-scene. An article combines them freely; each draws one kind of relation. */
export type Part = { title: string; text?: string; tone?: Tone }
export type SceneNode =
  | { t: "text"; text: string; big?: boolean; tone?: Tone }
  | { t: "stat"; value: string; label: string; tone?: Tone }
  | { t: "say"; who: string; text: string; right?: boolean; tone?: Tone }
  | { t: "code"; text: string }
  | { t: "box"; title?: string; tone?: Tone; items: SceneNode[] }
  | { t: "stack"; items: SceneNode[] }
  | { t: "row"; items: SceneNode[] }
  | { t: "flow"; items: Part[]; down?: boolean; loop?: string }
  | { t: "layers"; items: Part[]; shape?: "even" | "pyramid"; hidden?: { after: number; label: string } }
  | { t: "matrix"; cols: string[]; rows: { label: string; cells: { text: string; tone?: Tone }[] }[] }
  | { t: "timeline"; items: { at: number; when: string; text: string; tone?: Tone }[] }
  | { t: "dots"; total: number; on: number; label: string; tone?: Tone }
  | { t: "split"; unit?: string; rows: { label: string; parts: { label: string; value: number; tone?: Tone }[] }[] }
  | { t: "line"; unit?: string; xs: string[]; series: { name: string; values: number[]; tone?: Tone }[] }
  | { t: "plane"; x: [string, string]; y: [string, string]; points: { x: number; y: number; label: string; tone?: Tone }[] }
  | {
      t: "graph"
      nodes: { id: string; col: number; row: number; text: string; tone?: Tone }[]
      edges: { from: string; to: string; text?: string }[]
    }
  | { t: "tabs"; tabs: { label: string; view: SceneNode }[]; play?: boolean }
  | { t: "guess"; ask: string; options: string[]; answer: number; view: SceneNode }
export type SceneData = Base & { view: SceneNode }

export type StoryBlock =
  | { kind: "scene"; data: SceneData }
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
const small = (min: number, max: number): Check => (v, at) => {
  number(v, at)
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) fail(at, `需要 ${min}～${max} 的整数`)
}
const optTone = maybe(tone)
const part = shape({ title: text(40), text: maybe(text(120)), tone: optTone })
const pair: Check = (v, at) => list(text(16), 2, 2)(v, at)
const node: Check = (v, at) => {
  const t = (v as Obj | undefined)?.t
  if (typeof t !== "string" || !Object.hasOwn(nodes, t)) return fail(at, `不支持的积木 ${String(t)}`)
  const rest = { ...(v as Obj) }
  delete rest.t
  nodes[t as SceneNode["t"]](rest, at)
}
const nodes: Record<SceneNode["t"], Check> = {
  text: shape({ text: text(200), big: maybe(flag), tone: optTone }),
  stat: shape({ value: text(16), label: text(60), tone: optTone }),
  say: shape({ who: text(20), text: text(200), right: maybe(flag), tone: optTone }),
  code: shape({ text: text(1200) }),
  box: shape({ title: maybe(text(40)), tone: optTone, items: list(node, 1, 8) }),
  stack: shape({ items: list(node, 2, 8) }),
  row: shape({ items: list(node, 2, 4) }),
  flow: shape({ items: list(part, 2, 8), down: maybe(flag), loop: maybe(text(40)) }),
  layers: (v, at) => {
    shape({
      items: list(part, 2, 7),
      shape: maybe((s, a) => {
        if (s !== "even" && s !== "pyramid") fail(a, "只能是 even、pyramid")
      }),
      hidden: maybe(shape({ after: small(1, 6), label: text(40) })),
    })(v, at)
    const { items, hidden } = v as { items: Part[]; hidden?: { after: number } }
    if (hidden && hidden.after >= items.length) fail(at, "hidden.after 要小于层数")
  },
  matrix: (v, at) => {
    shape({
      cols: list(text(20), 2, 5),
      rows: list(shape({ label: text(30), cells: list(shape({ text: text(60), tone: optTone }), 2, 5) }), 2, 8),
    })(v, at)
    const { cols, rows } = v as { cols: string[]; rows: { cells: unknown[] }[] }
    if (rows.some((r) => r.cells.length !== cols.length)) fail(at, "每行格数要等于列数")
  },
  timeline: (v, at) => {
    shape({
      items: list(shape({ at: number, when: text(24), text: text(120), tone: optTone }), 2, 9),
    })(v, at)
    const { items } = v as { items: { at: number }[] }
    if (items.some((x, i) => i > 0 && x.at < items[i - 1].at)) fail(at, "at 要按时间从早到晚")
  },
  dots: (v, at) => {
    shape({ total: small(1, 400), on: small(0, 400), label: text(60), tone: optTone })(v, at)
    const { total, on } = v as { total: number; on: number }
    if (on > total) fail(at, "on 不能超过 total")
  },
  split: (v, at) => {
    shape({
      unit: maybe(text(8)),
      rows: list(
        shape({
          label: text(40),
          parts: list(shape({ label: text(20), value: positive, tone: optTone }), 2, 5),
        }),
        1,
        6
      ),
    })(v, at)
    const { rows } = v as { rows: { parts: { value: number }[] }[] }
    if (rows.some((r) => !r.parts.some((p) => p.value > 0))) fail(at, "每行至少有一段大于 0")
  },
  line: (v, at) => {
    shape({
      unit: maybe(text(8)),
      xs: list(text(12), 2, 24),
      series: list(shape({ name: text(20), values: list(positive, 2, 24), tone: optTone }), 1, 4),
    })(v, at)
    const { xs, series } = v as { xs: string[]; series: { values: number[] }[] }
    if (series.some((s) => s.values.length !== xs.length)) fail(at, "values 个数要等于 xs")
  },
  plane: shape({
    x: pair,
    y: pair,
    points: list(shape({ x: small(0, 100), y: small(0, 100), label: text(16), tone: optTone }), 2, 8),
  }),
  graph: (v, at) => {
    shape({
      nodes: list(
        shape({ id: text(20), col: small(1, 3), row: small(1, 6), text: text(40), tone: optTone }),
        2,
        12
      ),
      edges: list(shape({ from: text(20), to: text(20), text: maybe(text(16)) }), 1, 16),
    })(v, at)
    const g = v as { nodes: { id: string; col: number; row: number }[]; edges: { from: string; to: string }[] }
    const ids = new Set(g.nodes.map((n) => n.id))
    if (ids.size < g.nodes.length || new Set(g.nodes.map((n) => `${n.col}/${n.row}`)).size < g.nodes.length)
      fail(at, "节点的 id 和位置不能重复")
    if (g.edges.some((e) => e.from === e.to || !ids.has(e.from) || !ids.has(e.to))) fail(at, "连线指向了不存在的节点")
  },
  tabs: shape({ tabs: list(shape({ label: text(16), view: node }), 2, 6), play: maybe(flag) }),
  guess: (v, at) => {
    shape({ ask: text(80), options: list(text(30), 2, 4), answer: small(0, 3), view: node })(v, at)
    const { options, answer } = v as { options: unknown[]; answer: number }
    if (answer >= options.length) fail(at, "answer 指向了不存在的选项")
  },
}
const scene: Check = (v, at) => {
  // Bound the size first: node() recurses.
  let count = 0
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== "object") return
    if (Object.hasOwn(x, "t") && ++count > 40) fail(at, "积木超过 40 块")
    if (depth > 16) fail(at, "嵌套太深")
    Object.values(x).forEach((y) => walk(y, depth + 1))
  }
  walk(v, 0)
  node(v, at)
}

const schemas: Record<StoryBlock["kind"], Check> = {
  scene: shape({ ...base, view: scene }),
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

// Hard checks for one article folder. Usage (repo root): npx tsx <this file> output/<slug>
// Passing means "no hard faults", not "good": references/quality-review.md still applies.
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { parseStoryBlock, storyProblems, withoutStoryBlocks } from "../../../../sense-site/src/components/story/story-blocks"
import { type Reason, explaining, reasonFor } from "./readback.mts"
import { LIMIT, fingerprint, habits, library, similarity } from "./structure.mts"

type Design = {
  shape?: string
  judgement?: string
  opening?: string
  limits?: string
  rejected?: { structure?: string; why?: string }[]
  sections?: { heading?: string; job?: string; figures?: { title?: string; shows?: string }[]; why_no_figure?: string }[]
}
type Evidence = { claim?: string; numbers?: string[]; file?: string; quote?: string; url?: string; derived?: string }

const dir = process.argv[2]
if (!dir) throw new Error("用法：check-article.mts output/<slug>")
const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "")
const errors: string[] = []
const warnings: string[] = []
const need = (ok: unknown, message: string) => ok || errors.push(message)
const hint = (ok: unknown, message: string) => ok || warnings.push(message)
const json = <T,>(name: string, fallback: T): T => {
  try {
    return JSON.parse(read(name)) as T
  } catch {
    errors.push(`${name} 缺失或不是有效 JSON`)
    return fallback
  }
}
const flat = (s: string) => s.replace(/\s+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[\u2010-\u2013]/g, "-").replace(/\u2060/g, "").toLowerCase()

const article = read("article.md")
const evidence = json<Evidence[]>("evidence.json", [])
need(article.trim(), "缺 article.md")
for (const name of ["brief.md", "cover.html"]) need(existsSync(join(dir, name)), `缺 ${name}`)

// Figures
errors.push(...storyProblems(article))
const fences = [...article.matchAll(/^```(story-[a-z]+)[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm)]
const figures = fences.flatMap((m) => {
  const block = parseStoryBlock(m[1], m[2])
  return "error" in block ? [] : [block]
})
const kinds = figures.map((f) => f.kind)
for (const f of figures) if (f.kind !== "prompt" && f.kind !== "cards") hint(f.data.source, `图卡「${f.data.title}」没有 source。有数据或事实就必须写`)
// A line drawn over uneven intervals bends where nothing happened.
const month = (x: string) => {
  const m = /^(?:20)?(\d\d)\s*[-/年.]\s*(\d{1,2})\s*月?$/.exec(x.trim())
  return m ? Number(m[1]) * 12 + Number(m[2]) : undefined
}
const lines = (n: unknown): { xs: string[] }[] =>
  n && typeof n === "object" ? [...((n as { t?: string }).t === "line" ? [n as { xs: string[] }] : []), ...Object.values(n).flatMap(lines)] : []
for (const f of figures)
  if (f.kind === "scene")
    for (const l of lines(f.data.view)) {
      const at = l.xs.map(month)
      const gaps = at.slice(1).map((x, i) => (x ?? NaN) - (at[i] ?? NaN))
      need(!gaps.some((g) => g !== gaps[0] && !Number.isNaN(g)), `折线图「${f.data.title}」横轴间隔不相等，补齐中间的点，或改用别的画法`)
      hint(!at.includes(undefined), `折线图「${f.data.title}」的横轴看不懂是哪个月，确认间隔相等`)
    }
for (const f of figures) if (f.kind === "bars") need(f.data.groups.flatMap((g) => g.bars).length > 1, `条形图「${f.data.title}」只有一根条`)

// Structure follows the content, so nothing here prescribes a count, an order or an opening.
// What is checked: the design sheet exists, the article does what it says, and it is not a copy of an earlier article.
const design = json<Design>("design.json", {})
const prose = withoutStoryBlocks(article)
const h2 = [...prose.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim())
need(h2.at(-1) === "参考来源", "最后一节应为「参考来源」")
const main = h2.filter((h) => h !== "参考来源")
const planned = design.sections ?? []
for (const key of ["shape", "judgement", "opening"] as const) need(design[key]?.trim(), `design.json 缺 ${key}`)
need(design.rejected?.some((r) => r.structure && r.why), "design.json 的 rejected 要写至少一种考虑过但放弃的结构和理由")
need(planned.map((s) => s.heading).join("\n") === main.join("\n"), "design.json 的 sections 与正文二级标题不一致（顺序、字面都要相同）")
for (const s of planned) {
  need(s.job, `「${s.heading}」没写 job：这一节让读者弄懂什么`)
  need(s.figures?.length || s.why_no_figure, `「${s.heading}」没有图卡，要写 why_no_figure`)
  for (const f of s.figures ?? []) need((f.shows?.length ?? 0) >= 10, `图卡「${f.title}」没写清 shows：它画出了哪种文字说不清的关系`)
}
const plannedFigures = planned.flatMap((s) => (s.figures ?? []).map((f) => f.title))
const drawn = figures.filter((f) => f.kind !== "cards").map((f) => f.data.title)
for (const t of drawn) need(plannedFigures.includes(t), `图卡「${t}」不在 design.json 里，说不出用途就删掉`)
for (const t of plannedFigures) need(drawn.includes(t ?? ""), `design.json 里的图卡「${t}」没有画`)
need(!design.limits || main.includes(design.limits), "design.json 的 limits 不是正文里的二级标题")
hint(design.limits, "没有单独的局限小节，确认局限已写在它影响的那句话旁边")
const used = habits(article)
hint(used.length <= 1, `用了 ${used.length} 个惯用手法：${used.join("、")}。只留这篇真正离不开的一个，其余换成贴着内容的写法`)
const self = fingerprint(article)
for (const past of library()) {
  if (past.slug === String(json<Record<string, unknown>>("meta.json", {}).slug)) continue
  const { score, reasons } = similarity(self, past)
  need(score < LIMIT, `结构和《${past.title}》太像（${score.toFixed(2)}，上限 ${LIMIT}）：${reasons.join("；")}`)
}
for (const h of prose.matchAll(/^#{2,3} (.+)$/gm))
  need(!/^(发生了什么|关键信息|为什么值得看|还不确定的|背景(介绍)?|总结|结语|概述)$/.test(h[1].trim()), `标题「${h[1]}」没有写出结论`)
const cards = figures.flatMap((f) => (f.kind === "cards" ? [f.data.cards] : []))
need(cards.length <= 1, "story-cards 是阅读工具，最多一组")
if (cards[0]) need(new Set(cards[0].map((c) => c.section)).size === cards[0].length, "卡片的 section 有重复")

// Prose
// Chinese text right after a closing ** keeps Markdown from seeing the bold, so readers get raw asterisks.
const MarkdownIt = createRequire(new URL("../../../../sense-site/package.json", import.meta.url))("markdown-it")
for (const m of new MarkdownIt().render(prose).replace(/<code>.*?<\/code>/gs, "").matchAll(/.{0,14}\*\*.{0,14}/g))
  errors.push(`页面上会露出 **：${m[0].replace(/<[^>]+>/g, "")}（把句末标点移到 ** 外面，或在后面空一行）`)
const body = prose.split(/^## 参考来源$/m)[0]
const plain = body.replace(/\]\([^)]*\)/g, "]").replace(/[#*>`[\]]/g, "")
// One Chinese character or one Latin word / number counts as one.
const words = (s: string) => s.match(/[\u3400-\u9fff]|[A-Za-z0-9_.,%$-]+/g)?.length ?? 0
const size = words(plain)
need(size >= 1200 && size <= 5000, `正文 ${size} 字，应在 1200～5000 字（不含图卡和来源，英文按词计）`)
for (const p of plain.split(/\n\s*\n/)) {
  const n = p.replace(/\s/g, "").length
  if (!/^\s*(-|\d+\.) /m.test(p)) hint(n <= 150, `段落 ${n} 字，偏长：${p.trim().slice(0, 24)}…`)
}
const core = body
  .split(/^(?=## )/m)
  .filter((part) => !design.limits || part.split("\n")[0].slice(3).trim() !== design.limits)
  .join("")
  .replace(/\]\([^)]*\)/g, "]")
need((core.match(/\*\*/g)?.length ?? 0) / 2 <= 8, "局限小节之外加粗超过 8 处")

// Density: a reader who is not an engineer must be able to keep up. Limits sit just above the approved sample.
const density = (pattern: RegExp) => ((core.match(pattern)?.length ?? 0) / words(core)) * 100
const numbers = density(/\d[\d,.]*/g)
const latin = density(/[A-Za-z][A-Za-z_.-]*/g)
need(numbers <= 4, `每百字有 ${numbers.toFixed(1)} 个数字（样板 2.8，上限 4），把次要数字删掉或放进图卡`)
need(latin <= 4.5, `每百字有 ${latin.toFixed(1)} 个英文词（样板 2.0，上限 4.5），改成中文说法或删掉`)
const names = new Set(core.match(/[A-Za-z][A-Za-z_-]{2,}/g) ?? [])
need(names.size <= 35, `正文出现 ${names.size} 个不同的英文词（样板 16，上限 35）：${[...names].join("、")}`)
need((core.match(/`[^`\n]+`/g)?.length ?? 0) <= 4, "正文里的代码、配置名超过 4 处，移进提示词或删掉")
for (const p of core.split(/\n\s*\n/)) need((p.match(/\d[\d,.]*/g)?.length ?? 0) <= 6, `一段超过 6 个数字：${p.trim().slice(0, 24)}…`)
for (const m of body.matchAll(/(?<![同每这那某第])[一两二三四五六七八九十百千几]+(?:倍|分钟|秒|毫秒|小时|天|周|成)(?![\u4e00-\u9fff]*假设)/g))
  hint(evidence.some((e) => e.claim?.includes(m[0])), `「${body.slice(Math.max(0, (m.index ?? 0) - 10), (m.index ?? 0) + m[0].length + 4).replace(/\s+/g, " ")}」是个量，原文有依据就登记到 evidence，没有就删掉`)
need(!body.includes("——"), "正文用了破折号，拆成短句")
for (const w of ["值得注意的是", "总而言之", "综上所述", "赋能", "颠覆性", "重磅", "拭目以待", "不言而喻", "核验状态", "选题分"])
  need(!article.includes(w), `出现禁用说法「${w}」`)

// Meta
const meta = json<Record<string, unknown>>("meta.json", {})
for (const key of ["title", "slug", "summary", "channel", "cover_alt"]) need(typeof meta[key] === "string" && meta[key], `meta.json 缺 ${key}`)
need(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(meta.slug)), "slug 格式不对")
need(String(meta.summary ?? "").length <= 160, "摘要超过 160 字")
need(!["daily", "weekly"].includes(String(meta.channel)) || meta.issue_date, "日报、周报需要 issue_date")
const refs = Array.isArray(meta.source_refs) ? (meta.source_refs as { title?: string; url?: string }[]) : []
need(refs.length >= 1, "没有来源")
hint(refs.length >= 3, "来源少于 3 个，确认有没有反方或第三方材料")
const sourceList = article.split(/^## 参考来源$/m)[1] ?? ""
for (const r of refs) need(r.url && sourceList.includes(r.url), `「参考来源」里没有 ${r.url}`)
for (const m of article.matchAll(/\]\((https?:[^)\s]+)\)/g)) need(refs.some((r) => r.url === m[1]), `链接不在 source_refs 里：${m[1]}`)

// Evidence: every quote must exist in a saved source, every number must be backed by an entry.
const backed = new Set<string>()
const norm = (n: string) => n.replace(/,/g, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
evidence.forEach((e, i) => {
  const at = `evidence[${i}]${e.claim ? `「${e.claim.slice(0, 20)}」` : ""}`
  need(e.url && refs.some((r) => r.url === e.url), `${at} 的 url 不在 source_refs 里`)
  const source = e.file ? read(e.file) : ""
  need(source, `${at} 的原文文件不存在：${e.file}`)
  need(e.quote && e.quote.length >= 12, `${at} 引文太短或缺失`)
  if (source && e.quote) need(flat(source).includes(flat(e.quote)), `${at} 的引文不在 ${e.file} 里`)
  for (const n of e.numbers ?? []) {
    backed.add(norm(n))
    if (!e.derived) hint(flat(e.quote ?? "").replace(/,/g, "").includes(norm(n)), `${at} 的引文里没有数字 ${n}，是换算就写 derived`)
  }
})
// Explanations go wrong more often than numbers do: each one names the source line that says so, or admits it is ours.
const reasons = json<Reason[]>("reasons.json", [])
for (const sentence of explaining(article)) {
  const r = reasonFor(sentence, reasons)
  const at = `解释句「${sentence.slice(0, 36)}」`
  if (!r) {
    errors.push(`${at}没登记到 reasons.json：原文在哪里这么说？没说就删掉这个解释`)
    continue
  }
  if (r.basis === "原文") {
    const source = r.file ? read(r.file) : ""
    need(source && (r.quote?.length ?? 0) >= 12 && flat(source).includes(flat(r.quote ?? "")), `${at}的依据引文不在 ${r.file ?? "（没写 file）"} 里`)
  } else if (r.basis === "推断") need(/本站|我们|可能|也许|推测|大概|估计|看起来/.test(sentence), `${at}是推断，句子里却写成了事实，加上“本站推测”或“可能”`)
  else need(r.basis === "做法" && !/\d/.test(sentence), `${at}的 basis 要写“原文”“推断”或“做法”（给读者的建议、对例子的讲解，且不带数字）`)
}
const figureText = figures
  .filter((f) => f.kind !== "cards" && f.kind !== "prompt")
  .map((f) => JSON.stringify(f.data, (k, v) => (["max", "lane", "tone", "key", "at", "x", "y", "col", "row", "answer", "after", "id", "from", "to", "t"].includes(k) ? undefined : v)))
  .join("\n")
const claims = `${meta.title}\n${meta.summary}\n${body.replace(/\]\([^)]*\)/g, "]")}\n${figureText}`
  .replace(/^\s*\d+\. /gm, "")
  // Clock times, date ranges and bare version numbers are not claims either.
  .replace(/\d{1,2}:\d\d|\d+ ?[-—～至]+ ?(?=\d+ ?日)|\b\d+\.\d+\.\d+\b/g, " ")
  .replace(/20\d\d-\d\d-\d\d|20\d\d ?年|\d+ ?月( ?\d+ ?日)?|\d+ ?日|\b\d\d-\d\d\b/g, " ")
  // Numbers inside product names (GPT-6.2, Opus 5.6, v2.1.354) are names, not claims.
  .replace(/[A-Za-z]+[- ]?v?\d+(\.\d+)*(?!\.?\d|,\d)/g, " ")
const missing = [...new Set([...claims.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => norm(m[0])))].filter((n) => !backed.has(n) && Number(n) !== 0)
need(!missing.length, `这些数字没有登记证据：${missing.join("、")}`)

console.log(`正文 ${size} 字，图卡 ${figures.length} 张（${kinds.join("、")}），二级标题 ${main.length} 个，证据 ${evidence.length} 条`)
for (const w of [...new Set(warnings)]) console.log(`提醒  ${w}`)
for (const e of [...new Set(errors)]) console.log(`错误  ${e}`)
console.log(errors.length ? `未通过：${new Set(errors).size} 个错误` : "脚本检查通过，接着跑 preview-article.mjs（不用看图）")
process.exitCode = errors.length ? 1 : 0

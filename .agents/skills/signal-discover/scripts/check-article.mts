// Hard checks for one article folder. Usage (repo root): npx tsx <this file> output/<slug>
// Passing means "no hard faults", not "good": references/quality-review.md still applies.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseStoryBlock, storyProblems, withoutStoryBlocks } from "../../../../sense-site/src/components/story/story-blocks"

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
need(figures.length >= 8 && figures.length <= 12, `图卡 ${figures.length} 张，应为 8～12 张`)
need(new Set(kinds).size >= 5, `图卡只有 ${new Set(kinds).size} 种，至少 5 种`)
need(article.trimStart().startsWith("```story-compare"), "正文应以 story-compare 对照卡开头")
need(kinds.some((k) => k === "switches" || k === "route" || k === "funnel"), "至少要有一张能动手的图卡（switches / route / funnel）")
kinds.forEach((k, i) => hint(i === 0 || k !== kinds[i - 1], `第 ${i}、${i + 1} 张图卡都是 ${k}，换一种或合并`))
for (const f of figures) if (f.kind !== "prompt" && f.kind !== "cards") need(f.data.source, `图卡「${f.data.title}」缺 source`)
for (const f of figures) if (f.kind === "bars") need(f.data.groups.flatMap((g) => g.bars).length > 1, `条形图「${f.data.title}」只有一根条`)

// Structure
const prose = withoutStoryBlocks(article)
const h2 = [...prose.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim())
const closing = (h: string) => /证据有多硬|参考来源|今天还发生/.test(h)
const main = h2.filter((h) => !closing(h))
need(main.length >= 4 && main.length <= 6, `论证大节 ${main.length} 个，应为 4～6 个`)
need(h2.at(-1) === "参考来源", "最后一节应为「参考来源」")
need(h2.some((h) => h.includes("证据有多硬")), "缺「这些证据有多硬」一节")
need([...prose.matchAll(/^### /gm)].length >= 6, "三级标题少于 6 个")
for (const h of prose.matchAll(/^#{2,3} (.+)$/gm))
  need(!/^(发生了什么|关键信息|为什么值得看|还不确定的|背景(介绍)?|总结|结语|概述)$/.test(h[1].trim()), `标题「${h[1]}」没有写出结论`)
const cards = figures.flatMap((f) => (f.kind === "cards" ? [f.data.cards] : []))
need(cards.length === 1, "应有且只有一组 story-cards")
if (cards[0]) {
  const sections = cards[0].map((c) => c.section)
  need(new Set(sections).size === sections.length, "卡片的 section 有重复")
  for (const h of main) need(sections.includes(h), `大节「${h}」没有对应的卡片`)
}

// Prose
const body = prose.split(/^## 参考来源$/m)[0]
const plain = body.replace(/\]\([^)]*\)/g, "]").replace(/[#*>`[\]]/g, "")
// One Chinese character or one Latin word / number counts as one.
const words = (s: string) => s.match(/[\u3400-\u9fff]|[A-Za-z0-9_.,%$-]+/g)?.length ?? 0
const size = words(plain)
need(size >= 2200 && size <= 3600, `正文 ${size} 字，应在 2200～3600 字（不含图卡和来源，英文按词计）`)
for (const p of plain.split(/\n\s*\n/)) {
  const n = p.replace(/\s/g, "").length
  if (!/^\s*(-|\d+\.) /m.test(p)) hint(n <= 150, `段落 ${n} 字，偏长：${p.trim().slice(0, 24)}…`)
}
article.split(/^## 这些证据有多硬/m)[0].split(/^```story-[a-z]+[ \t]*\r?\n[\s\S]*?^```[ \t]*$/gm).forEach((g) => {
  const n = g.replace(/\s/g, "").length
  hint(n <= 700, `连续 ${n} 字没有图卡：${g.trim().slice(0, 24)}…`)
})
const core = body.split(/^## 这些证据有多硬/m)[0].replace(/\]\([^)]*\)/g, "]")
need((core.match(/\*\*/g)?.length ?? 0) / 2 <= 8, "「这些证据有多硬」之前加粗超过 8 处")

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
need(refs.length >= 3, "来源少于 3 个")
const sourceList = article.split(/^## 参考来源$/m)[1] ?? ""
for (const r of refs) need(r.url && sourceList.includes(r.url), `「参考来源」里没有 ${r.url}`)
for (const m of article.matchAll(/\]\((https?:[^)\s]+)\)/g)) need(refs.some((r) => r.url === m[1]), `链接不在 source_refs 里：${m[1]}`)

// Evidence: every quote must exist in a saved source, every number must be backed by an entry.
const evidence = json<Evidence[]>("evidence.json", [])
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
const figureText = figures
  .filter((f) => f.kind !== "cards" && f.kind !== "prompt")
  .map((f) => JSON.stringify(f.data, (k, v) => (["max", "lane", "tone", "key"].includes(k) ? undefined : v)))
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

console.log(`正文 ${size} 字，图卡 ${figures.length} 张（${kinds.join("、")}），论证大节 ${main.length} 个，证据 ${evidence.length} 条`)
for (const w of [...new Set(warnings)]) console.log(`提醒  ${w}`)
for (const e of [...new Set(errors)]) console.log(`错误  ${e}`)
console.log(errors.length ? `未通过：${new Set(errors).size} 个错误` : "脚本检查通过，继续看截图和人工复核")
process.exitCode = errors.length ? 1 : 0

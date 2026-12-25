// Puts every explaining sentence and every sourced number next to the source text around it, so a wrong reading shows up.
// Usage (repo root): npx tsx <this file> output/<slug>   → writes readback.md
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { parseStoryBlock, withoutStoryBlocks } from "../../../../sense-site/src/components/story/story-blocks"

export type Reason = { sentence?: string; basis?: string; file?: string; quote?: string }
type Evidence = { claim?: string; numbers?: string[]; file?: string; quote?: string }

// Exam rounds 1 and 2: quotes were copied correctly, and every serious error sat in a sentence that explained them.
const WHY =
  /因为|由于|原因是|原因在|所以|导致|使得|从而|归功|得益于|不难理解|难怪|(?<!图表|图注)说明(?![书里文])|意味着|也就是说|往往|总是|极易|必然|就会|只要|只有[^，。]{0,20}才|决定(?=一|了|着|公司)|证明|印证|让[^，。；]{0,24}(?:降|升|涨|缩|拉高|拉低|省)/
const skip = new Set(["source", "t", "tone", "id", "from", "to"])
const texts = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([k, v]) => (skip.has(k) ? [] : texts(v)))
      : []

export function explaining(article: string): string[] {
  const figures = [...article.matchAll(/^```(story-[a-z]+)[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm)].flatMap((m) => {
    const block = parseStoryBlock(m[1], m[2])
    return "error" in block ? [] : texts(block.data)
  })
  const prose = withoutStoryBlocks(article)
    .split(/^## 参考来源$/m)[0]
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/[*[\]`]/g, "")
    .replace(/^#+ .*$/gm, "")
  return [...new Set([prose, ...figures].flatMap((t) => t.split(/(?<=[。！？])|\n/)).map((s) => s.trim()))].filter((s) => WHY.test(s))
}

export const reasonFor = (sentence: string, reasons: Reason[]) =>
  reasons.find((r) => (r.sentence?.trim().length ?? 0) >= 8 && sentence.includes(r.sentence!.replace(/[*`]/g, "").trim()))

const one = (s: string) => s.replace(/\s+/g, " ")
export function around(source: string, quote: string, span = 320) {
  const text = one(source)
  const at = text.indexOf(one(quote).trim())
  return at < 0 ? "（引文不在原文里）" : `…${text.slice(Math.max(0, at - span), at)}【${text.slice(at, at + quote.length)}】${text.slice(at + quote.length, at + quote.length + span)}…`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]
  if (!dir) throw new Error("用法：readback.mts output/<slug>")
  const load = <T,>(name: string): T[] => (existsSync(join(dir, name)) ? (JSON.parse(readFileSync(join(dir, name), "utf8")) as T[]) : [])
  const source = (file?: string) => (file && existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : "")
  const article = readFileSync(join(dir, "article.md"), "utf8")
  const reasons = load<Reason>("reasons.json")
  const sentences = explaining(article)
  const out = ["# 回读单", "", "左手文章，右手原文。每条问：原文说的是同一件事、同一个对象、同一个原因吗？", "", `## 一、解释句（${sentences.length} 句）`]
  for (const s of sentences) {
    const r = reasonFor(s, reasons)
    out.push("", `- 文章：${s}`, r ? `  - 依据：${r.basis}${r.quote ? `\n  - 原文：${around(source(r.file), r.quote)}` : ""}` : "  - 依据：**还没登记到 reasons.json**")
  }
  const measured = load<Evidence>("evidence.json").filter((e) => e.numbers?.length)
  out.push("", `## 二、数字（${measured.length} 条）`)
  const lines = [...new Set(article.split(/(?<=[。！？])|\n/).map((s) => s.trim()))]
  for (const e of measured) {
    const used = lines.filter((l) => e.numbers!.some((n) => new RegExp(`(?<![\\d.])${n.replace(/[.*+?^$()[\]{}|\\]/g, "\\$&")}(?![\\d]|\\.\\d)`).test(l)))
    if (used.length) out.push("", ...used.slice(0, 4).map((l) => `- 文章：${l.slice(0, 220)}`), `  - 原文：${around(source(e.file), e.quote ?? "")}`)
  }
  writeFileSync(join(dir, "readback.md"), `${out.join("\n")}\n`)
  const open = sentences.filter((s) => !reasonFor(s, reasons)).length
  console.log(`解释句 ${sentences.length} 句，其中 ${open} 句没登记依据。回读单：${join(dir, "readback.md")}`)
}

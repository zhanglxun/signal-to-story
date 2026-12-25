// How alike are two articles' skeletons? Usage (repo root):
//   npx tsx structure.mts a/article.md b/article.md …   pairwise scores
//   npx tsx structure.mts --record output/<slug>         add an approved article to evals/library.json
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseStoryBlock, withoutStoryBlocks, type SceneNode } from "../../../../sense-site/src/components/story/story-blocks"

export type Fingerprint = { slug: string; title: string; figures: string[]; places: string[]; sections: string[] }
/** The pair a reader called "the same template" scores 0.84; see evals/README.md for the calibration. */
export const LIMIT = 0.5
const LIBRARY = fileURLToPath(new URL("../evals/library.json", import.meta.url))
export const library = (): Fingerprint[] => JSON.parse(readFileSync(LIBRARY, "utf8"))

const inside = (n: SceneNode): string[] => {
  const next: SceneNode[] =
    n.t === "tabs" ? n.tabs.map((t) => t.view) : n.t === "guess" ? [n.view] : "items" in n && ["box", "stack", "row"].includes(n.t) ? (n.items as SceneNode[]) : []
  return [n.t, ...next.flatMap(inside)]
}
const LAYOUT = ["box", "stack", "row", "text"]

/** Takeaway cards and the source list are site furniture, so they are left out. */
export function fingerprint(article: string, slug = "", title = ""): Fingerprint {
  const figures: string[] = []
  const places: string[] = []
  article.split(/^(?=## )/m).forEach((section, i) => {
    for (const m of section.matchAll(/^```(story-[a-z]+)[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm)) {
      const block = parseStoryBlock(m[1], m[2])
      if ("error" in block || block.kind === "cards") continue
      const parts = block.kind === "scene" ? [...new Set(inside(block.data.view))].filter((t) => !LAYOUT.includes(t)).sort() : []
      figures.push(block.kind === "scene" ? `scene(${parts.join("+")})` : block.kind)
      places.push(i ? `s${i}` : "top")
    }
  })
  const sections = [...withoutStoryBlocks(article).matchAll(/^## (.+)$/gm)].map((m) => m[1].trim()).filter((h) => h !== "参考来源")
  return { slug, title, figures, places, sections }
}

/** Habits that make different skeletons still feel like one template. */
export function habits(article: string): string[] {
  const [opening, ...rest] = withoutStoryBlocks(article).split(/^(?=## )/m)
  const last = rest.filter((s) => !s.startsWith("## 参考来源"))
  return [
    /(本站|我们)的?判断/.test(opening) && "开头就亮“本站判断”",
    /^```story-route/m.test(article) && "分类卡",
    last.some((s) => /证据|边界|局限|盲区|利益|立场/.test(s.split("\n")[0]) && (s.match(/^- /gm)?.length ?? 0) >= 3) && "单独的局限清单",
    /^```story-prompt/m.test(article) && "可复制提示词",
  ].filter((x): x is string => !!x)
}

export function similarity(a: Fingerprint, b: Fingerprint) {
  const reasons: string[] = []
  const add = (yes: boolean, weight: number, why: string) => (yes ? (reasons.push(why), weight) : 0)
  const [x, y] = [a.figures, b.figures]
  const t = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) t[i][j] = x[i - 1] === y[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1])
  const order = x.length + y.length ? (2 * t[x.length][y.length]) / (x.length + y.length) : 0
  if (order >= 0.4) reasons.push(`图卡顺序有 ${Math.round(order * 100)}% 相同`)
  const same = (p: string[], q: string[]) => p.length > 0 && p.join() === q.join()
  const heads = a.sections.filter((h) => b.sections.includes(h))
  const score =
    order * 0.5 +
    add(same(x.slice(0, 2), y.slice(0, 2)) && a.places[0] === b.places[0], 0.2, `开头都是 ${x.slice(0, 2).join(" → ")}`) +
    add(same(x.slice(-2), y.slice(-2)), 0.15, `结尾都是 ${x.slice(-2).join(" → ")}`) +
    add(a.sections.length === b.sections.length, 0.05, `都是 ${a.sections.length} 节`) +
    add(heads.length > 0, 0.1, `小节标题相同：${heads.join("、")}`)
  return { score, reasons }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args[0] === "--record") {
    const meta = JSON.parse(readFileSync(join(args[1], "meta.json"), "utf8"))
    const entry = fingerprint(readFileSync(join(args[1], "article.md"), "utf8"), meta.slug, meta.title)
    writeFileSync(LIBRARY, `${JSON.stringify([...library().filter((f) => f.slug !== entry.slug), entry], null, 2)}\n`)
    console.log(`已登记《${entry.title}》`)
  } else {
    const all = args.map((f) => ({ f, p: fingerprint(readFileSync(f, "utf8")) }))
    for (const { f, p } of all) console.log(`${f}\n  ${p.sections.length} 节 | ${p.figures.join(" → ")}`)
    all.forEach((a, i) =>
      all.slice(i + 1).forEach((b) => {
        const { score, reasons } = similarity(a.p, b.p)
        console.log(`${score.toFixed(2)} ${score < LIMIT ? "可以" : "太像"}  ${a.f} ↔ ${b.f}  ${reasons.join("；")}`)
      })
    )
  }
}

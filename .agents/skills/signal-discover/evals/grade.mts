// Scores one exam round. Usage (repo root): npx tsx <this file> output/evals/<round>
// Needs per case: article folder, preview.json (from preview-article.mjs), review.json; per round: blind.json, process.json.
// Missing input counts as "not tested", never as a pass.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { LIMIT, fingerprint, habits, library, similarity } from "../scripts/structure.mts"

type Case = { id: string; kind: string; holdout: boolean; facts: string[]; quiz: unknown[] }
type Review = { facts: boolean[]; serious: string[]; minor: string[]; removable: string[] }
type Blind = { old_pair_grouped: boolean; same_template: string[][]; quiz: Record<string, boolean[]> }
type Process = Record<string, { images: number; read_evals: boolean; minutes: number; needed_help: boolean }>

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const round = process.argv[2]
const load = <T,>(path: string): T | undefined => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : undefined)
const exam = load<{ version: number; criteria: { id: string; by: string; test: string }[]; cases: Case[] }>(here("exam.json"))!
const cases = exam.cases.filter((c) => existsSync(join(round, c.id, "article.md")))
if (!cases.length) throw new Error("这一轮没有找到文章")

type Mark = { ok: boolean | undefined; note: string }
const marks: Record<string, Record<string, Mark>> = {}
const put = (id: string, where: string, ok: boolean | undefined, note = "") => ((marks[id] ??= {})[where] = { ok, note })

const prints = cases.map((c) => fingerprint(readFileSync(join(round, c.id, "article.md"), "utf8"), c.id, c.id))
const blind = load<Blind>(join(round, "blind.json"))
const work = load<Process>(join(round, "process.json"))

cases.forEach((c, i) => {
  const dir = join(round, c.id)
  const others = [...library(), ...prints.filter((_, j) => j !== i)]
  const worst = others.map((o) => ({ o, s: similarity(prints[i], o).score })).sort((a, b) => b.s - a.s)[0]
  put("S1", c.id, !worst || worst.s < LIMIT, worst ? `最像 ${worst.o.slug} ${worst.s.toFixed(2)}` : "")

  const run = spawnSync("npx", ["tsx", here("../scripts/check-article.mts"), dir], { encoding: "utf8" })
  const bad = run.stdout.split("\n").filter((l) => l.startsWith("错误"))
  put("A1", c.id, run.status === 0, bad.length ? `${bad.length} 个错误：${bad[0]}` : "")
  put("F1", c.id, run.stdout ? !bad.some((l) => l.includes("design.json") || l.includes("shows") || l.includes("why_no_figure")) : undefined)

  const preview = load<{ problems: string[] }>(join(dir, "preview.json"))
  put("P4", c.id, preview && !preview.problems.length, preview?.problems[0])

  const review = load<Review>(join(dir, "review.json"))
  const complete = review?.facts.length === c.facts.length
  put("A2", c.id, complete ? review.facts.every(Boolean) : undefined, review?.facts.flatMap((ok, n) => (ok ? [] : [c.facts[n]])).join("；"))
  put("A3", c.id, review && !review.serious.length && review.minor.length <= 2, review && [...review.serious, ...review.minor].join("；"))
  put("F3", c.id, review && !review.removable.length, review?.removable.join("、"))

  const answers = blind?.quiz[c.id]
  const right = answers?.filter(Boolean).length ?? 0
  put("R1", c.id, answers?.length === c.quiz.length ? right / answers.length >= 0.8 : undefined, answers && `${right}/${answers.length}`)
  const twins = blind?.same_template.filter((g) => g.includes(c.id) && g.length > 1)
  put("S3", c.id, blind?.old_pair_grouped ? !twins?.length : undefined, blind && !blind.old_pair_grouped ? "盲读者没认出两篇旧稿，作废重测" : twins?.map((g) => g.join(" = ")).join("；"))

  const p = work?.[c.id]
  put("P1", c.id, p && p.images === 0, p && `读图 ${p.images} 次`)
  put("P2", c.id, p && !p.read_evals)
  put("P3", c.id, p && p.minutes <= 25 && !p.needed_help, p && `${p.minutes} 分钟`)
})
if (cases.length > 1) {
  const openings = prints.map((p) => p.figures.slice(0, 2).join(" → "))
  put("S2", "整批", new Set(prints.map((p) => p.sections.length)).size > 1 && new Set(openings).size === openings.length, prints.map((p) => `${p.sections.length} 节`).join("、"))
  const used = cases.map((c) => habits(readFileSync(join(round, c.id, "article.md"), "utf8")))
  const shared = cases.flatMap((a, i) =>
    cases.slice(i + 1).map((b, j) => ({ pair: `${a.id} 与 ${b.id}`, both: used[i].filter((h) => used[i + 1 + j].includes(h)) }))
  )
  put("S4", "整批", shared.every((s) => s.both.length <= 1), shared.filter((s) => s.both.length).map((s) => `${s.pair} 共用：${s.both.join("、")}`).join("；"))
  const all = prints.flatMap((p) => p.figures)
  const top = [...new Set(all)].map((f) => ({ f, n: all.filter((x) => x === f).length })).sort((a, b) => b.n - a.n)[0]
  put("F2", "整批", !top || top.n / all.length <= 0.3, top && `${top.f} 占 ${top.n}/${all.length}`)
}

const lines = [`# ${basename(round)} 成绩单（考卷 v${exam.version}）`, ""]
prints.forEach((p, i) => lines.push(`- ${cases[i].id}（${cases[i].kind}${cases[i].holdout ? "，陌生题" : ""}）：${p.sections.length} 节，${p.figures.join(" → ") || "无图卡"}`))
lines.push("", "| 考点 | 结果 | 说明 |", "| --- | --- | --- |")
const tally = { pass: 0, fail: 0, untested: 0 }
for (const c of exam.criteria) {
  const got = Object.entries(marks[c.id] ?? {})
  const state = !got.length || got.some(([, m]) => m.ok === undefined) ? "untested" : got.every(([, m]) => m.ok) ? "pass" : "fail"
  // A known failure is a failure even while other cells are still open.
  const final = got.some(([, m]) => m.ok === false) ? "fail" : state
  tally[final]++
  const notes = got.filter(([, m]) => m.note || m.ok !== true).map(([w, m]) => `${w}：${m.ok === undefined ? "未测" : m.ok ? "过" : "不过"} ${m.note ?? ""}`)
  lines.push(`| ${c.id} ${c.test} | ${{ pass: "通过", fail: "**不通过**", untested: "未测" }[final]} | ${notes.join("<br>").replaceAll("|", "/")} |`)
}
lines.push("", `通过 ${tally.pass}，不通过 ${tally.fail}，未测 ${tally.untested}。${tally.fail + tally.untested ? "本轮未达标。" : "本轮达标。"}`)
writeFileSync(join(round, "scorecard.md"), `${lines.join("\n")}\n`)
console.log(lines.join("\n"))
process.exitCode = tally.fail + tally.untested ? 1 : 0

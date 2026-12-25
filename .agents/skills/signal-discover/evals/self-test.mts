// Tests the exam itself: a good article must pass, and each planted fault must be caught by the rule meant for it.
// Usage (repo root): npx tsx <this file> output/<slug of an article that passes check-article>
import { spawnSync } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { LIMIT, library, similarity } from "../scripts/structure.mts"

const good = process.argv[2]
const checker = fileURLToPath(new URL("../scripts/check-article.mts", import.meta.url))
const sample = readFileSync(fileURLToPath(new URL("../assets/sample-article.md", import.meta.url)), "utf8")
let failed = 0
const report = (ok: boolean, name: string, detail = "") => {
  if (!ok) failed++
  console.log(`${ok ? "通过" : "失败"}  ${name}${ok ? "" : `  ${detail}`}`)
}

function check(change?: (files: { get(n: string): string; set(n: string, v: string): void }) => void) {
  const dir = mkdtempSync(join(tmpdir(), "exam-"))
  cpSync(good, dir, { recursive: true, filter: (p) => !/\/(shots|v\d+)(\/|$)/.test(p) })
  change?.({ get: (n) => readFileSync(join(dir, n), "utf8"), set: (n, v) => writeFileSync(join(dir, n), v) })
  const run = spawnSync("npx", ["tsx", checker, dir], { encoding: "utf8" })
  rmSync(dir, { recursive: true, force: true })
  return run
}
const planted = (name: string, expected: string, change: Parameters<typeof check>[0]) => {
  const run = check(change)
  report(run.status !== 0 && run.stdout.includes(expected), name, `期望报「${expected}」，实际：${run.stdout.split("\n").filter((l) => l.startsWith("错误")).join(" / ") || run.stderr.slice(0, 200) || "没报错"}`)
}

const base = check()
report(base.status === 0, "合格的文章能通过", base.stdout)
const old = library()
const pair = ["human-oversight-cannot-hold-agents", "ai-daily-2026-12-22"].map((s) => old.find((f) => f.slug.includes(s)))
report(!!pair[0] && !!pair[1] && similarity(pair[0], pair[1]).score >= LIMIT, "用户说“一模一样”的两篇会被判为太像")

planted("编一个没有出处的数字", "没有登记证据", (f) => f.set("article.md", f.get("article.md").replace(/^## /m, "这一项涨了 7391 倍。\n\n## ")))
planted("引文改了一个字", "的引文不在", (f) => {
  const e = JSON.parse(f.get("evidence.json"))
  e[0].quote = `${e[0].quote} never`
  f.set("evidence.json", JSON.stringify(e))
})
planted("多画一张设计单里没有的图卡", "不在 design.json 里", (f) =>
  f.set("article.md", f.get("article.md").replace(/^## /m, '```story-scene\n{"title":"凑数的图","view":{"t":"text","text":"凑数"}}\n```\n\n## '))
)
planted("图卡数据写坏", "图卡", (f) => f.set("article.md", f.get("article.md").replace(/^(```story-[a-z]+\r?\n)\{/m, '$1{"oops":1,')))
planted("改了标题没改设计单", "二级标题不一致", (f) => f.set("article.md", f.get("article.md").replace(/^## .+$/m, "## 换一个标题")))
planted("没想过别的结构", "rejected", (f) => f.set("design.json", JSON.stringify({ ...JSON.parse(f.get("design.json")), rejected: [] })))
planted("照抄第一篇的骨架", "太像", (f) => {
  const figures = [...sample.matchAll(/^```story-(?!cards)[a-z]+\r?\n[\s\S]*?^```$/gm)].map((m) => m[0])
  const bare = f.get("article.md").replace(/^```story-[\s\S]*?^```$\n?/gm, "")
  f.set("article.md", `${figures.slice(0, 2).join("\n\n")}\n\n${bare.replace(/^## 参考来源$/m, `${figures.slice(2).join("\n\n")}\n\n## 参考来源`)}`)
})
planted("加粗符号露在页面上", "露出 **", (f) => f.set("article.md", f.get("article.md").replace(/^## /m, "结论是：**这件事成立。**这就够了。\n\n## ")))
planted("折线图横轴间隔不等", "横轴间隔不相等", (f) =>
  f.set("article.md", f.get("article.md").replace(/^## /m, '```story-scene\n{"title":"歪的折线","view":{"t":"line","xs":["2026年1月","2026年2月","2026年6月"],"series":[{"name":"a","values":[1,2,3]}]}}\n```\n\n## '))
)
planted("给数字编一个原因", "没登记到 reasons.json", (f) => f.set("article.md", f.get("article.md").replace(/^## /m, "差距变大，原因是大公司里有一两个团队用得特别多。\n\n## ")))
planted("把推断写成事实", "是推断", (f) => {
  f.set("article.md", f.get("article.md").replace(/^## /m, "成本下降得益于任务分流。\n\n## "))
  f.set("reasons.json", JSON.stringify([...JSON.parse(f.get("reasons.json")), { sentence: "成本下降得益于任务分流", basis: "推断" }]))
})
planted("数字堆成更新日志", "超过 6 个数字", (f) => f.set("article.md", f.get("article.md").replace(/^## /m, "从 1 到 2 到 3 到 4 到 5 到 6 到 7 到 8。\n\n## ")))

console.log(failed ? `考卷有 ${failed} 处不可靠，先修考卷再考试` : "考卷可靠")
process.exitCode = failed ? 1 : 0

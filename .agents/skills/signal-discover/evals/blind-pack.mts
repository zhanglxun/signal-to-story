// Builds the anonymous pack for the blind reader. Usage (repo root): npx tsx <this file> output/evals/<round> [old article.md …]
// Writes <round>/blind/{A,B,…}.md and quiz.md for the reader, and <round>/blind-key.json for whoever marks the answers.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [round, ...old] = process.argv.slice(2)
const exam = JSON.parse(readFileSync(new URL("./exam.json", import.meta.url), "utf8")) as { cases: { id: string; quiz: { q: string }[] }[] }
const items = [
  ...exam.cases.flatMap((c) => {
    const file = join(round, c.id, "article.md")
    return existsSync(file) ? [{ id: c.id, file, quiz: c.quiz.map((q) => q.q) }] : []
  }),
  ...old.map((file) => ({ id: file, file, quiz: [] as string[] })),
].sort(() => Math.random() - 0.5)
mkdirSync(join(round, "blind"), { recursive: true })
const key: Record<string, string> = {}
const quiz: string[] = []
items.forEach((item, i) => {
  const letter = String.fromCharCode(65 + i)
  key[letter] = item.id
  writeFileSync(join(round, "blind", `${letter}.md`), readFileSync(item.file, "utf8"))
  if (item.quiz.length) quiz.push(`## ${letter}\n\n${item.quiz.map((q, n) => `${n + 1}. ${q}`).join("\n")}`)
})
writeFileSync(join(round, "blind", "quiz.md"), `${quiz.join("\n\n")}\n`)
writeFileSync(join(round, "blind-key.json"), `${JSON.stringify(key, null, 2)}\n`)
console.log(`已写 ${items.length} 篇匿名稿`)

// Renders cover.html → cover.png and screenshots the article with the real reader-site components.
// Usage (repo root): node <this file> output/<slug>. Reads no database; starts and stops its own dev server.
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { createServer } from "node:net"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const root = resolve(import.meta.dirname, "../../../..")
const dir = resolve(process.argv[2] ?? "")
if (!process.argv[2] || !existsSync(join(dir, "article.md"))) throw new Error("用法：preview-article.mjs output/<slug>")
const { chromium } = createRequire(join(root, "sense-console/package.json"))("playwright")
const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"))
const samples = JSON.parse(readFileSync(join(root, "sense-site/src/preview/entries.json"), "utf8"))
const COVER = "https://preview.invalid/cover.png"
const { title, slug, ...shown } = meta
const entry = {
  id: "00000000-0000-4000-8000-0000000000aa",
  slug,
  published_revision: 1,
  published_title: title,
  published_at: new Date().toISOString(),
  published_meta: { format: "article", media: [], tags: [], ...shown, related_ids: [], cover_url: COVER },
  published_body: readFileSync(join(dir, "article.md"), "utf8"),
}
const port = await new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})
const shots = join(dir, "shots")
rmSync(shots, { recursive: true, force: true })
mkdirSync(shots)
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch())
const problems = []

if (existsSync(join(dir, "cover.html"))) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(pathToFileURL(join(dir, "cover.html")).href)
  await page.screenshot({ path: join(dir, "cover.png") })
  await page.setContent(`<body style="margin:0"><img width=320 src="data:image/png;base64,${readFileSync(join(dir, "cover.png")).toString("base64")}">`)
  await page.setViewportSize({ width: 320, height: 180 })
  await page.screenshot({ path: join(shots, "cover-320.png") })
  await page.close()
}

const server = spawn("npx", ["vite", "--mode", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  cwd: join(root, "sense-site"),
  detached: true,
  stdio: ["ignore", "pipe", "inherit"],
})
const stop = () => {
  try {
    process.kill(-server.pid)
  } catch {
    // Already gone.
  }
}
process.on("exit", stop)

async function shoot(name, viewport, colorScheme) {
  const phone = viewport.width < 600
  const context = await browser.newContext({ viewport, colorScheme, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`))
  await page.route("**/preview/entries.json*", (r) =>
    r.fulfill({ contentType: "text/javascript", body: `export default ${JSON.stringify([entry, ...samples.filter((s) => s.slug !== slug)])}` })
  )
  await page.route(COVER, (r) => (existsSync(join(dir, "cover.png")) ? r.fulfill({ path: join(dir, "cover.png") }) : r.abort()))
  await page.goto(`http://127.0.0.1:${port}/content/${slug}`)
  await page.waitForSelector(".story-fig", { timeout: 30000 })
  // Figures animate when they scroll into view: walk the page once so each reaches its final state.
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y < height; y += viewport.height * 0.7) {
    await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y)
    await page.waitForTimeout(350)
  }
  await page.waitForTimeout(6000)
  const drawn = await page.locator(".story-fig").count()
  const wanted = (entry.published_body.match(/^```story-/gm) ?? []).length
  if (drawn !== wanted) problems.push(`${name}: 只画出 ${drawn} / ${wanted} 张图卡`)
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (over > 0) problems.push(`${name}: 横向溢出 ${over}px`)
  // Fixed bars would repeat over the slices.
  await page.addStyleTag({ content: ".readerTools,.cardDeck,.tocRail,.cardFly{display:none!important}" })
  const step = phone ? 1700 : 1300
  const total = await page.evaluate(() => {
    const cards = document.querySelector(".story-cards")
    return Math.ceil((cards ?? document.body).getBoundingClientRect().bottom + scrollY + 700)
  })
  const full = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
  for (let i = 0, y = 0; y < Math.min(total, full); i++, y += step)
    await page.screenshot({
      path: join(shots, `${name}-${String(i + 1).padStart(2, "0")}.png`),
      fullPage: true,
      clip: { x: 0, y, width: viewport.width, height: Math.min(step, full - y) },
    })
  await context.close()
}

try {
  await new Promise((ready, fail) => {
    server.stdout.on("data", (d) => String(d).includes(String(port)) && ready())
    server.on("exit", () => fail(new Error("读者站预览没有启动")))
  })
  await Promise.all([
    shoot("desktop", { width: 1280, height: 900 }, "light"),
    shoot("dark", { width: 1280, height: 900 }, "dark"),
    shoot("phone", { width: 390, height: 844 }, "light"),
  ])
} finally {
  await browser.close()
  stop()
}
for (const p of problems) console.log(`错误  ${p}`)
console.log(problems.length ? "预览有问题" : `预览完成，请逐张查看 ${shots}`)
process.exit(problems.length ? 1 : 0)

// Renders cover.html → cover.png, lays the article out with the real reader-site components and measures it.
// Usage (repo root): node <this file> output/<slug>           writer: text report only, nothing to look at
//                    node <this file> output/<slug> --shots   reviewer: also writes shots/ (cover + whole article on a phone)
//                    … --shots --all                          only after changing a figure component: adds desktop and dark
// Reads no database; starts and stops its own dev server.
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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
const withShots = process.argv.includes("--shots")
const all = process.argv.includes("--all")
const shots = join(dir, "shots")
if (withShots) {
  rmSync(shots, { recursive: true, force: true })
  mkdirSync(shots)
}
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch())
const problems = []

if (existsSync(join(dir, "cover.html"))) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(pathToFileURL(join(dir, "cover.html")).href)
  await page.screenshot({ path: join(dir, "cover.png") })
  const faults = await page.evaluate(() => {
    const found = []
    const boxes = []
    for (const el of document.querySelectorAll("body *")) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
      if (!own.length || el.closest("style, script, title")) continue
      const range = document.createRange()
      range.selectNodeContents(el)
      const r = range.getBoundingClientRect()
      const name = el.textContent.trim().replace(/\s+/g, " ").slice(0, 16)
      if (r.left < 0 || r.top < 0 || r.right > 1280 || r.bottom > 720) found.push(`「${name}」超出画面`)
      if (parseFloat(getComputedStyle(el).fontSize) < 18) found.push(`「${name}」字号小于 18`)
      boxes.push({ el, name, r })
    }
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        if (a.el.contains(b.el) || b.el.contains(a.el)) return
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
        if (w > 4 && h > 6) found.push(`「${a.name}」和「${b.name}」叠在一起`)
      })
    )
    const h1 = document.querySelector("h1")
    if (!h1 || parseFloat(getComputedStyle(h1).fontSize) < 60) found.push("主标题要用 h1，字号不小于 60，缩小后才看得清")
    return found
  })
  problems.push(...faults.map((f) => `封面：${f}`))
  await page.setViewportSize({ width: 320, height: 180 })
  await page.setContent(`<body style="margin:0"><img width=320 src="data:image/png;base64,${readFileSync(join(dir, "cover.png")).toString("base64")}">`)
  if (withShots) await page.screenshot({ path: join(shots, "cover-320.png") })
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
  const faults = await page.evaluate(() => {
    const found = []
    for (const fig of document.querySelectorAll(".story-fig")) {
      const title = fig.querySelector(".story-title").textContent
      const edge = fig.getBoundingClientRect()
      for (const el of fig.querySelectorAll("*")) {
        const r = el.getBoundingClientRect()
        if (r.width && !el.closest("svg, .story-cards") && (r.left < edge.left - 1 || r.right > edge.right + 1)) {
          found.push(`图卡「${title}」里「${el.textContent.trim().slice(0, 12)}」超出边框`)
          break
        }
      }
      const marks = [...fig.querySelectorAll(".sc-graph > :is(div, small), .sc-plane > div > span")].map((el) => ({ el, r: el.getBoundingClientRect() }))
      marks.forEach((a, i) =>
        marks.slice(i + 1).forEach((b) => {
          const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
          const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
          if (a.el.parentElement === b.el.parentElement && w > 3 && h > 3)
            found.push(`图卡「${title}」里「${a.el.textContent}」和「${b.el.textContent}」叠在一起`)
        })
      )
      if (fig.getBoundingClientRect().height > innerHeight * 1.6) found.push(`图卡「${title}」高过一屏半，拆开或删减`)
    }
    return found
  })
  problems.push(...faults.map((f) => `${name}: ${f}`))
  if (!withShots || !(phone || all)) return void (await context.close())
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
    ...(all ? [shoot("dark", { width: 1280, height: 900 }, "dark")] : []),
    shoot("phone", { width: 390, height: 844 }, "light"),
  ])
} finally {
  await browser.close()
  stop()
}
writeFileSync(join(dir, "preview.json"), `${JSON.stringify({ problems }, null, 2)}\n`)
for (const p of problems) console.log(`错误  ${p}`)
console.log(problems.length ? "排版有问题" : withShots ? `排版检查通过，截图在 ${shots}` : "排版检查通过，写稿人不需要看图")
process.exit(problems.length ? 1 : 0)

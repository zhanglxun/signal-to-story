// @vitest-environment node
import { describe, expect, it } from "vitest"

import {
  assertFetchableUrl,
  cleanReadmeMarkdown,
  createSafeLookup,
  FetchBlockedError,
  fetchSourceText,
  htmlToText,
  isBlockedAddress,
  isFakeIpAddress,
  sourceFetcherFromEnv,
  type FetchSourceTransport,
} from "./fetch-source"

type RawLookup = (h: string, o: object, cb: (e: unknown, a?: unknown) => void) => void
const runLookup = (lookup: unknown, host: string) =>
  new Promise<{ err: unknown; addr: unknown }>((resolve) => (lookup as RawLookup)(host, {}, (err, addr) => resolve({ err, addr })))

describe("fake-IP proxy support (SENSE_FETCH_FAKE_IP=doh)", () => {
  const fake = async () => [{ address: "198.18.0.44", family: 4 }]

  it("recognises only 198.18.0.0/15 as fake-IP", () => {
    expect(isFakeIpAddress("198.18.0.1")).toBe(true)
    expect(isFakeIpAddress("198.19.255.254")).toBe(true)
    expect(isFakeIpAddress("198.20.0.1")).toBe(false)
    expect(isFakeIpAddress("10.0.0.1")).toBe(false)
  })

  it("stays blocked without the opt-in", async () => {
    expect((await runLookup(createSafeLookup(fake), "github.com")).err).toMatchObject({ code: "blocked_address" })
  })

  it("connects to the fake IP only after the real addresses are verified public", async () => {
    const ok = await runLookup(createSafeLookup(fake, { verifyFakeIp: async () => [{ address: "140.82.112.3", family: 4 }] }), "github.com")
    expect(ok).toMatchObject({ err: null, addr: "198.18.0.44" })
    const loop = await runLookup(createSafeLookup(fake, { verifyFakeIp: async () => [{ address: "127.0.0.1", family: 4 }] }), "127.0.0.1.nip.io")
    expect(loop.err).toMatchObject({ code: "blocked_address" })
    const empty = await runLookup(createSafeLookup(fake, { verifyFakeIp: async () => [] }), "nx.example")
    expect(empty.err).toMatchObject({ code: "dns_empty" })
    const down = await runLookup(createSafeLookup(fake, { verifyFakeIp: async () => { throw new Error("doh down") } }), "github.com")
    expect(down.err).toMatchObject({ code: "fake_ip_unverified" })
  })

  it("never relaxes mixed answers or other reserved ranges", async () => {
    const mixed = createSafeLookup(async () => [{ address: "198.18.0.44", family: 4 }, { address: "10.0.0.5", family: 4 }], { verifyFakeIp: async () => [{ address: "140.82.112.3", family: 4 }] })
    expect((await runLookup(mixed, "evil.example")).err).toMatchObject({ code: "blocked_address" })
  })

  it("accepts only the doh mode", () => {
    expect(typeof sourceFetcherFromEnv({})).toBe("function")
    expect(typeof sourceFetcherFromEnv({ SENSE_FETCH_FAKE_IP: "doh" })).toBe("function")
    expect(() => sourceFetcherFromEnv({ SENSE_FETCH_FAKE_IP: "yes" })).toThrow(/doh/)
  })
})

describe("cleanReadmeMarkdown", () => {
  it("drops badges, images and inline HTML but keeps prose and links", () => {
    const md = [
      '<h1 align="center"><picture><img src="logo.png" alt="Logo"></picture></h1>',
      '<p align="center"><a href="x"><img src="badge.svg" alt="Stars"></a></p>',
      "[![CI](https://ci/badge.svg)](https://ci) ![shot](a.png)",
      "",
      "",
      "",
      "**Core** is an [open-source](https://example.com) platform.",
      "<!-- hidden -->",
    ].join("\n")
    expect(cleanReadmeMarkdown(md)).toBe("**Core** is an [open-source](https://example.com) platform.")
  })
})

describe("SSRF address policy", () => {
  it.each([
    "127.0.0.1", "127.8.9.10", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1",
    "::ffff:169.254.169.254", "64:ff9b::a00:1", "2002:7f00:1::", "not-an-ip",
  ])("blocks %s", (ip) => expect(isBlockedAddress(ip)).toBe(true))

  it.each(["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("allows %s", (ip) =>
    expect(isBlockedAddress(ip)).toBe(false))

  it("rejects unsafe URLs before any network access", () => {
    for (const url of ["file:///etc/passwd", "ftp://example.com", "http://user:pw@example.com/", "http://localhost/", "http://a.localhost/",
      "http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "http://example.com:8080/", "gopher://x", "not a url"]) {
      expect(() => assertFetchableUrl(url), url).toThrow()
    }
    expect(assertFetchableUrl("https://example.com/a?b=1").hostname).toBe("example.com")
  })

  it("lookup hook refuses hostnames that resolve to private addresses (DNS rebinding)", async () => {
    const lookup = createSafeLookup(async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }])
    const err = await new Promise((resolve) => (lookup as unknown as (h: string, o: object, cb: (e: unknown) => void) => void)("evil.example", {}, resolve))
    expect(err).toMatchObject({ code: "blocked_address" })
  })
})

describe("fetchSourceText", () => {
  const port = 18080

  const fixtureTransport: FetchSourceTransport = async (url, _lookup, maxBytes) => {
    let status = 404
    let location: string | null = null
    let contentType = ""
    let body = Buffer.alloc(0)

    if (url.pathname === "/page") {
      status = 200
      contentType = "text/html; charset=utf-8"
      body = Buffer.from(
        "<html><head><title>T &amp; T</title><script>alert(1)</script></head><body><p>第一段</p><p>第二段 &lt;b&gt;</p></body></html>"
      )
    } else if (url.pathname === "/big") {
      status = 200
      contentType = "text/plain"
      body = Buffer.from("x".repeat(5000))
    } else if (url.pathname === "/bin") {
      status = 200
      contentType = "application/octet-stream"
      body = Buffer.from("bin")
    } else if (url.pathname === "/redirect-internal") {
      status = 302
      location = "http://127.0.0.1/secret"
    }

    if (body.length > maxBytes) {
      throw new FetchBlockedError("too_large", `正文超过 ${maxBytes} 字节上限`)
    }
    return { status, location, contentType, body }
  }

  // Test-only: route the public-looking hostname to the loopback fixture (the safe lookup would refuse it).
  const toFixture = ((_h: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) =>
    opts?.all ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4)) as never
  const viaFixture = (path: string, extra: Parameters<typeof fetchSourceText>[2] = {}) =>
    fetchSourceText(`http://fixture.example:${port}${path}`, undefined, {
      lookup: toFixture,
      testOnlyAllowPort: String(port),
      transport: fixtureTransport,
      ...extra,
    })

  it("default policy blocks the loopback server and non-default ports", async () => {
    expect(await fetchSourceText(`http://127.0.0.1:${port}/page`)).toMatchObject({ ok: false, code: "blocked_port" })
    expect(await fetchSourceText(`http://127.0.0.1/page`)).toMatchObject({ ok: false, code: "blocked_address" })
    // Hostname resolving to loopback via the real safe lookup is refused at connect time.
    const lookup = createSafeLookup(async () => [{ address: "127.0.0.1", family: 4 }])
    expect(await fetchSourceText(`http://fixture.example:${port}/page`, undefined, { lookup, testOnlyAllowPort: String(port) })).toMatchObject({ ok: false, code: "blocked_address" })
  })

  it("extracts plain text from HTML without scripts", async () => {
    const r = await viaFixture("/page")
    expect(r).toMatchObject({ ok: true, title: "T & T", text: "第一段\n第二段 <b>", truncated: false })
  })

  it("enforces size, content type, status and redirect re-validation", async () => {
    expect(await viaFixture("/big", { maxBytes: 1000 })).toMatchObject({ ok: false, code: "too_large" })
    expect(await viaFixture("/bin")).toMatchObject({ ok: false, code: "unsupported_type" })
    expect(await viaFixture("/missing")).toMatchObject({ ok: false, code: "http_status" })
    expect(await viaFixture("/redirect-internal")).toMatchObject({ ok: false, code: "blocked_address" })
    expect(await viaFixture("/big", { maxTextChars: 10 })).toMatchObject({ ok: true, text: "xxxxxxxxxx", truncated: true })
  })

  it("htmlToText decodes entities and drops non-content blocks", () => {
    expect(htmlToText("<title>A&#x26;B</title><noscript>n</noscript><div>x&nbsp;y</div>")).toEqual({ title: "A&B", text: "x y" })
  })
})

describe("GitHub README fetching", () => {
  const github = "https://github.com"
  const api = "https://api.github.com/repos/owner/repo"
  const article = "# 项目\n\nREADME 正文"
  const html = { status: 200, location: null, contentType: "text/html", body: Buffer.from("<title>网页</title><p>正文</p>") }
  const readme = {
    content: Buffer.from(article).toString("base64").replace(/.{12}/g, "$&\n"),
    encoding: "base64",
    path: "docs/README.zh.md",
    sha: "a".repeat(40),
  }
  const json = {
    status: 200,
    location: null,
    contentType: "application/json; charset=utf-8",
    body: Buffer.from(JSON.stringify(readme)),
  }

  it.each([
    [`${github}/owner/repo`, `${api}/readme`],
    [`${github}/owner/repo/`, `${api}/readme`],
    [`${github}/owner/repo/tree/v1.1`, `${api}/readme?ref=v1.1`],
    [`${github}/owner/repo/tree/release/next`, `${api}/readme?ref=release%2Fnext`],
    [`${github}/owner/repo/blob/release%2Fnext/docs/README.zh.md`, `${api}/contents/docs/README.zh.md?ref=release%2Fnext`],
  ])("fetches README for %s", async (source, expectedUrl) => {
    const calls: string[][] = []
    const transport: FetchSourceTransport = async (url, _lookup, _maxBytes, _signal, accept) => {
      calls.push([url.href, accept])
      return json
    }
    const result = await fetchSourceText(source, undefined, { transport })
    expect(calls).toEqual([[expectedUrl, "application/vnd.github+json"]])
    expect(result).toMatchObject({
      ok: true, url: source, finalUrl: expectedUrl, title: "owner/repo README", text: article, truncated: false,
      repo: "owner/repo", path: "docs/README.zh.md", sha: "a".repeat(40),
    })
  })

  it.each([`${github}/owner/repo/blob/main/src/index.ts`, "https://example.com/owner/repo"])("uses HTML for %s", async (source) => {
    const transport: FetchSourceTransport = async (url, _lookup, _maxBytes, _signal, accept) => {
      expect(url.href).toBe(source)
      expect(accept).toBe("text/html,text/plain;q=0.9")
      return html
    }
    expect(await fetchSourceText(source, undefined, { transport })).toMatchObject({ ok: true, finalUrl: source, title: "网页", text: "正文" })
    expect(await fetchSourceText(source, undefined, { transport: async () => json })).toMatchObject({ ok: false, code: "unsupported_type" })
  })

  it.each([
    { ...json, status: 403 },
    { ...json, body: Buffer.from("{}") },
    { ...json, body: Buffer.from(JSON.stringify({ ...readme, content: "AA==" })) },
    { ...json, status: 302, location: "http://127.0.0.1/internal" },
  ])("falls back to the original URL on an API failure (status $status)", async (apiResponse) => {
    const source = `${github}/owner/repo`
    const calls: string[] = []
    const transport: FetchSourceTransport = async (url) => {
      calls.push(url.href)
      return url.hostname === "api.github.com" ? apiResponse : html
    }
    expect(await fetchSourceText(source, undefined, { transport })).toMatchObject({ ok: true, finalUrl: source, text: "正文" })
    expect(calls).toEqual([`${api}/readme`, source])
  })

  it("truncates the decoded README to the text limit", async () => {
    const result = await fetchSourceText(`${github}/owner/repo`, undefined, { transport: async () => json, maxTextChars: 4 })
    expect(result).toMatchObject({ ok: true, text: "# 项目", truncated: true })
  })
})

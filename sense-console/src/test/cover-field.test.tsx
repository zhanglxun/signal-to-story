import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const catalog = vi.hoisted(() => vi.fn())
vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "jwt" } } }) } }),
}))
vi.mock("@/modules/chat/services/runtime-catalog-service", async (original) => ({
  ...(await original<object>()),
  listRuntimeCatalog: catalog,
}))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("sonner", () => ({ toast }))

import { CoverField } from "@/components/content/cover-field"

const cover = { cover_url: "https://files.example.test/a.png", cover_alt: "封面" }
const node = { online: true, supportsHttpSse: true, httpEndpointHint: "http://localhost:8787/", nodeName: "本机" }
const fetchMock = vi.fn<typeof fetch>()

function setup() {
  const onGenerated = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CoverField organizationId="o1" documentId="d1" summary="摘要" coverUrl="" coverAlt="" onGenerated={onGenerated} />
    </QueryClientProvider>
  )
  return onGenerated
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("fetch", fetchMock)
  catalog.mockResolvedValue([node])
})

describe("CoverField", () => {
  it("asks the online node for a cover and hands it to the form", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(cover)))
    const onGenerated = setup()
    const user = userEvent.setup()
    await user.type(screen.getByRole("textbox", { name: "封面画面要求" }), "灯塔")
    await user.click(screen.getByRole("button", { name: "AI 生成封面" }))
    await waitFor(() => expect(onGenerated).toHaveBeenCalledWith(cover))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("http://localhost:8787/v1/covers")
    expect(JSON.parse(String(init?.body))).toEqual({ document_id: "d1", summary: "摘要", direction: "灯塔" })
  })

  it("explains what to do when no node is online or the node refuses", async () => {
    catalog.mockResolvedValueOnce([])
    setup()
    const user = userEvent.setup()
    await user.click(screen.getByRole("button", { name: "AI 生成封面" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("没有在线的执行节点")))
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: "runtime_unavailable", message: "本节点没有配置生图模型" }), { status: 503 }))
    await user.click(screen.getByRole("button", { name: "AI 生成封面" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("本节点没有配置生图模型"))
  })
})

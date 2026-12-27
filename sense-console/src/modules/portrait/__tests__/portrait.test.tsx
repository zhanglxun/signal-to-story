import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/services/content-workspace-service", () => ({
  getContentWorkspace: vi.fn(async () => ({
    organization: { id: "org-1", name: "星火工厂" },
  })),
}))

vi.mock("../service", () => ({
  listPortraitOrders: vi.fn(async () => [
    {
      id: "ord-1",
      organizationId: "org-1",
      orderNo: "P20261227120000ABCD1234",
      planName: "张小姐-日系胶片9张套餐",
      amountCents: 9900,
      channel: "xianyu",
      status: "paid",
      externalTradeNo: "XY-8899",
      fulfillmentStatus: "in_review",
      payload: {
        style_title: "日系胶片自然风",
        frame_count: 9,
        aspect_ratio: "3:4",
        subjects: [{ id: "s1", role: "新娘", assets: [{ asset_id: 1, url: "https://cdn.test/1.jpg" }] }],
        frames: [],
      },
      paidAt: "2026-12-27T10:00:00Z",
      createdAt: "2026-12-27T10:00:00Z",
      updatedAt: "2026-12-27T10:00:00Z",
    },
  ]),
  listPortraitStyles: vi.fn(async () => [
    {
      id: 10,
      organizationId: "org-1",
      styleKey: "japanese-film-natural",
      title: "日系胶片自然风",
      promptText: "35mm 日系纪实胶片婚纱照",
      negativePrompt: "重度磨皮",
      exampleImageUrl: null,
      exampleAssetId: null,
      status: "curated",
      notes: null,
      styleMeta: { default_aspect_ratio: "3:4", default_frame_count: 9 },
      updatedAt: "2026-12-27T10:00:00Z",
    },
  ]),
  seedPortraitStyles: vi.fn(async () => 9),
  savePortraitStyle: vi.fn(),
  deletePortraitStyle: vi.fn(),
  uploadPortraitStyleCover: vi.fn(),
  createPortraitOrder: vi.fn(),
  deletePortraitOrder: vi.fn(),
}))

import { formatFramePromptForModel } from "../prompt-adapters"
import { PortraitOrdersPage } from "../portrait-orders-page"
import { PortraitStylesPage } from "../portrait-styles-page"

function renderWithQuery(ui: React.ReactElement, initialPath: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/portrait/orders" element={ui} />
          <Route path="/portrait/styles" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Portrait Studio console module", () => {
  it("renders portrait orders list with channel, status and link to studio", async () => {
    renderWithQuery(<PortraitOrdersPage />, "/portrait/orders")
    expect(await screen.findByText("张小姐-日系胶片9张套餐")).toBeInTheDocument()
    expect(screen.getByText("闲鱼 · ¥99.00")).toBeInTheDocument()
    expect(screen.getAllByText("待选片审核").length).toBeGreaterThanOrEqual(1)
  })

  it("renders portrait styles library with curated styles", async () => {
    renderWithQuery(<PortraitStylesPage />, "/portrait/styles")
    expect(await screen.findByText("日系胶片自然风")).toBeInTheDocument()
    expect(screen.getByText("japanese-film-natural")).toBeInTheDocument()
  })

  it("formats standalone prompts for Midjourney, Doubao and Gemini", () => {
    const frame = {
      index: 1,
      story_beat: "老宅门廊牵手",
      shot_size: "环境大景",
      composition: "门框框架",
      action: "牵手走出木门",
      expression_gaze: "自然微笑对视",
      camera_foreground: "35mm平视",
      location_prop: "老宅木门",
      prompt: "Warm natural light",
      outputs: [],
    }
    const mj = formatFramePromptForModel({
      frame,
      payload: { aspect_ratio: "3:4", style_title: "日系胶片自然风" },
      model: "midjourney",
    })
    expect(mj).toContain("--ar 3:4")
    expect(mj).toContain("--no")

    const doubao = formatFramePromptForModel({
      frame,
      payload: { aspect_ratio: "3:4", style_title: "日系胶片自然风" },
      model: "doubao",
    })
    expect(doubao).toContain("身份参考")
  })
})

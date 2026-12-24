import type { ComponentProps } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { ApprovalRequest } from "@/contracts/agent-job"
import type { ContentDocument } from "@/contracts/content"

const svc = vi.hoisted(() => ({
  listSitePublishApprovals: vi.fn(),
  publishDocument: vi.fn(),
  publishWithApproval: vi.fn(),
  unpublishDocument: vi.fn(),
  requestSitePublishApproval: vi.fn(),
  decideSitePublishApproval: vi.fn(),
}))
vi.mock("@/services/site-publish-service", () => svc)
vi.mock("@/services/content-service", () => ({ setPublishedUrl: vi.fn() }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { SitePublishPanel } from "@/components/content/site-publish-panel"
import { preparedMetaFor } from "@/services/bulk-publish-service"
import { sitePublishState } from "@/lib/site-publish-step"

const doc = {
  id: "d1",
  organization_id: "o1",
  status: "approved",
  revision: 2,
  platform: "master",
  title: "T",
  body: "B",
} as unknown as ContentDocument
const approval = (over: Partial<ApprovalRequest> = {}): ApprovalRequest => ({
  id: "a1",
  organizationId: "o1",
  action: "publish_site",
  targetType: "content_document",
  targetId: "d1",
  targetRevision: 2,
  status: "pending",
  summary: "",
  payload: {},
  estimatedCostCents: null,
  requestedByJob: null,
  requestedBy: null,
  decidedBy: null,
  decidedAt: null,
  reason: "",
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  createdAt: "2026-11-19T00:00:00Z",
  ...over,
})
function renderPanel(
  props: {
    canRequest?: boolean
    canPublish?: boolean
    document?: ContentDocument
    prepared?: ComponentProps<typeof SitePublishPanel>["prepared"]
  } = {}
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <SitePublishPanel
        chosenChannel="analysis"
        document={props.document ?? doc}
        prepared={props.prepared}
        canRequest={props.canRequest ?? true}
        canPublish={props.canPublish ?? true}
      />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  svc.listSitePublishApprovals.mockResolvedValue([])
})

describe("sitePublishState", () => {
  const base = { documentStatus: "approved", revision: 2 }
  it("walks request -> wait -> publish -> published", () => {
    expect(sitePublishState({ ...base, approvals: [] }).step).toBe("request")
    expect(sitePublishState({ ...base, approvals: [approval()] }).step).toBe(
      "wait_decision"
    )
    expect(
      sitePublishState({
        ...base,
        approvals: [approval({ status: "approved" })],
      }).step
    ).toBe("publish")
    expect(
      sitePublishState({
        ...base,
        approvals: [approval({ status: "approved" })],
        publishedRevision: 2,
        publishedAt: "2026-11-26T00:00:00Z",
      }).step
    ).toBe("published")
  })
  it("requires a fresh request after rejection, expiry or a new revision", () => {
    expect(
      sitePublishState({
        ...base,
        approvals: [approval({ status: "rejected", reason: "x" })],
      })
    ).toMatchObject({ step: "request", lastOutcome: "rejected" })
    expect(
      sitePublishState({
        ...base,
        approvals: [
          approval({ status: "approved", expiresAt: "2020-01-01T00:00:00Z" }),
        ],
      })
    ).toMatchObject({ step: "request", lastOutcome: "expired" })
    expect(
      sitePublishState({
        ...base,
        approvals: [approval({ status: "expired", targetRevision: 1 })],
      })
    ).toMatchObject({ step: "request", staleApprovals: true })
  })
  it("does nothing until the document is approved", () => {
    expect(
      sitePublishState({ ...base, documentStatus: "in_review", approvals: [] })
        .step
    ).toBe("not_approved")
  })
})

describe("SitePublishPanel", () => {
  it("renders nothing for an unapproved document without history", async () => {
    const { container } = renderPanel({
      document: { ...doc, status: "in_review" } as ContentDocument,
    })
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
  it("offers to request approval first, prefilled with suggestions and disabled once details are cleared", async () => {
    const { default: userEvent } = await import("@testing-library/user-event")
    const user = userEvent.setup()
    renderPanel()
    const request = await screen.findByRole("button", { name: "请求发布批准" })
    expect(request).toBeEnabled()
    expect(screen.getByLabelText("站点链接标识（slug）")).toHaveValue("post-d1")
    await user.clear(screen.getByLabelText("读者摘要（1–500 字）"))
    expect(request).toBeDisabled()
    expect(
      screen.queryByRole("button", { name: "发布到读者站" })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "批准" })
    ).not.toBeInTheDocument()
  })
  it("shows approve / reject while pending, and blocks members without content.publish", async () => {
    svc.listSitePublishApprovals.mockResolvedValue([approval()])
    renderPanel({ canPublish: false })
    expect(await screen.findByRole("button", { name: "批准" })).toBeDisabled()
    expect(screen.getByText(/content\.publish/)).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "发布到读者站" })
    ).not.toBeInTheDocument()
  })
  it("offers publish once approved", async () => {
    svc.listSitePublishApprovals.mockResolvedValue([
      approval({ status: "approved" }),
    ])
    renderPanel()
    expect(
      await screen.findByRole("button", { name: "发布到读者站" })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "请求发布批准" })
    ).not.toBeInTheDocument()
  })
  it("prefills a rewritten revision with the details prepared for it", async () => {
    const document = {
      ...doc,
      published_revision: 1,
      published_at: "2026-11-26T00:00:00Z",
      published_meta: { summary: "旧摘要", format: "article" },
      slug: "t",
    } as ContentDocument
    const site_meta = {
      summary: "新摘要",
      format: "article",
      channel: "analysis",
      related_ids: ["not-a-document"],
    }
    const brief = { slug: "t", site_meta, site_meta_revision: document.revision }
    expect(
      preparedMetaFor({ brief }, document.revision + 1)
    ).toBeUndefined()
    renderPanel({
      document,
      prepared: preparedMetaFor({ brief }, document.revision),
    })
    expect(await screen.findByLabelText("读者摘要（1–500 字）")).toHaveValue(
      "新摘要"
    )
  })
  it("warns that old approvals are void after a new revision, and shows the live snapshot with offline", async () => {
    svc.listSitePublishApprovals.mockResolvedValue([
      approval({ status: "expired", targetRevision: 1 }),
    ])
    renderPanel({
      document: {
        ...doc,
        published_revision: 1,
        published_at: "2026-11-26T00:00:00Z",
        slug: "t",
      } as ContentDocument,
    })
    expect(
      await screen.findByText(/旧版本的发布批准已失效/)
    ).toBeInTheDocument()
    expect(screen.getByText("读者站已上线")).toBeInTheDocument()
    expect(screen.getByText(/线上仍是 v1/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "下线" })).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "请求发布批准" })
    ).toBeInTheDocument()
  })
  it("shows a readable expired message", async () => {
    svc.listSitePublishApprovals.mockResolvedValue([
      approval({ status: "approved", expiresAt: "2020-01-01T00:00:00Z" }),
    ])
    renderPanel()
    expect(await screen.findByText(/发布批准已过期/)).toBeInTheDocument()
  })

  it("prefills suggested slug/summary and triggers solo 1-click approve+publish", async () => {
    const { default: userEvent } = await import("@testing-library/user-event")
    const user = userEvent.setup()
    svc.publishWithApproval.mockResolvedValue({
      document_id: "d1",
      revision: 2,
      slug: "flomo-review",
      action: "publish",
      unchanged: false,
    })
    renderPanel({
      document: {
        ...doc,
        title: "Flomo Review",
        body: "## 结论\n\nflomo 很好用。",
      } as ContentDocument,
    })

    const oneClick = await screen.findByRole("button", {
      name: "一键批准并发布",
    })
    expect(oneClick).toBeEnabled()
    expect(screen.getByLabelText("读者摘要（1–500 字）")).toHaveValue(
      "flomo 很好用。"
    )
    expect(screen.getByText(/摘要偏短/)).toBeInTheDocument()
    await user.click(oneClick)

    await waitFor(() =>
      expect(svc.publishWithApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          documentId: "d1",
          revision: 2,
          meta: expect.objectContaining({ slug: "flomo-review" }),
        })
      )
    )
  })
})

describe("读者站展示信息", () => {
  const snapshot = {
    summary: "保留这份线上摘要",
    format: "video" as const,
    cover_url: "https://example.com/cover.jpg",
    cover_alt: "封面说明",
    media: [
      {
        kind: "video" as const,
        url: "https://example.com/movie.mp4",
        caption: "视频说明",
      },
    ],
    source_refs: [{ title: "原始资料", url: "https://example.com/source" }],
  }
  it("remounts with the published snapshot and preserves attachments on a summary edit", async () => {
    const user = (await import("@testing-library/user-event")).default.setup()
    renderPanel({
      document: {
        ...doc,
        slug: "review",
        published_revision: 2,
        published_at: "2026-12-01T00:00:00Z",
        published_meta: snapshot,
      },
    })
    await user.click(await screen.findByText("调整展示信息"))
    const summary = screen.getByLabelText("读者摘要（1–500 字）")
    expect(summary).toHaveValue(snapshot.summary)
    await user.type(summary, "更新")
    await user.click(screen.getByText("一键批准并发布"))
    expect(svc.publishWithApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        meta: {
          ...snapshot,
          channel: "analysis",
          tags: [],
          related_ids: [],
          slug: "review",
          summary: snapshot.summary + "更新",
        },
        existingApproval: null,
      })
    )
  })
  it("blocks missing video and missing cover descriptions", async () => {
    const user = (await import("@testing-library/user-event")).default.setup()
    renderPanel()
    const publish = await screen.findByText("一键批准并发布")
    await user.selectOptions(
      screen.getByRole("combobox", { name: "内容形式" }),
      "video"
    )
    expect(publish).toBeDisabled()
    await user.click(screen.getByText("添加视频"))
    await user.type(screen.getByLabelText("媒体地址"), "https://a.test/v.mp4")
    expect(publish).toBeEnabled()
    await user.type(screen.getByLabelText("封面地址"), "https://a.test/c.jpg")
    expect(publish).toBeDisabled()
    await user.type(screen.getByLabelText("封面替代文本"), "日出")
    expect(publish).toBeEnabled()
    await user.click(screen.getByText("移除媒体"))
    expect(publish).toBeDisabled()
  })
  it("publishes the same metadata after the approved request is reopened", async () => {
    const user = (await import("@testing-library/user-event")).default.setup()
    const meta = { ...snapshot, slug: "published" }
    svc.listSitePublishApprovals.mockResolvedValue([
      approval({ status: "approved", payload: { site_meta: meta } }),
    ])
    renderPanel()
    await user.click(
      await screen.findByRole("button", { name: "发布到读者站" })
    )
    expect(svc.publishDocument).toHaveBeenCalledWith(doc.id, doc.revision, meta)
  })
})

it("checks the issue date and saves tags with the exact requested channel", async () => {
  const user = (await import("@testing-library/user-event")).default.setup()
  renderPanel()
  const request = await screen.findByRole("button", { name: "请求发布批准" })
  await user.selectOptions(
    screen.getByRole("combobox", { name: "发布栏目" }),
    "daily"
  )
  expect(request).toBeDisabled()
  await user.type(screen.getByLabelText("期刊日期"), "2026-12-21")
  await user.type(screen.getByLabelText("主题标签"), "AI，应用")
  await user.click(request)
  expect(svc.requestSitePublishApproval).toHaveBeenCalledWith(
    expect.objectContaining({
      meta: expect.objectContaining({
        channel: "daily",
        issue_date: "2026-12-21",
        tags: ["AI", "应用"],
      }),
    })
  )
})

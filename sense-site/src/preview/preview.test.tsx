import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router"
import { describe, expect, it } from "vitest"

import { PreviewExplore, PreviewLayout, PreviewTopicDetail } from "./preview"
import { previewData } from "./data-service"

describe("local design preview", () => {
  it("filters local articles by category and search", async () => {
    const router = createMemoryRouter([{ path: "/preview", element: <PreviewLayout />, children: [{ path: "explore", element: <PreviewExplore /> }] }], { initialEntries: ["/preview/explore"] })
    render(<RouterProvider router={router} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole("button", { name: "AI 实践" }))
    expect(screen.getByText("让 AI 真正参与工作：从一个小流程开始")).toBeInTheDocument()
    expect(screen.queryByText("搭一座会被用起来的知识库")).not.toBeInTheDocument()
    await user.type(screen.getByLabelText("搜索标题或摘要"), "创意")
    await user.click(screen.getByRole("button", { name: "搜索" }))
    expect(screen.getByText("把创意变成作品：一条可复用的内容流程")).toBeInTheDocument()
  })

  it("links topic stages to existing local articles", () => {
    const router = createMemoryRouter([{ path: "/preview/topics/:slug", element: <PreviewTopicDetail /> }], { initialEntries: ["/preview/topics/ai-at-work"] })
    render(<RouterProvider router={router} />)
    expect(screen.getByRole("heading", { name: "找到起点" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /让 AI 真正参与工作/ })).toHaveAttribute("href", "/preview/content/agent-workflows")
    const slugs = new Set(previewData.articles.map(article => article.slug))
    expect(previewData.topics.every(topic => topic.stages.every(stage => stage.articles.every(slug => slugs.has(slug))))).toBe(true)
  })
})

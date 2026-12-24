import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { MarkdownPreview } from "@/components/content/markdown-preview"

const fence = (data: string) => "```story-prompt\n" + data + "\n```"

it("previews story figures the way readers see them", () => {
  render(<MarkdownPreview body={"前文\n\n" + fence('{"title":"提示词","text":"照这样写"}')} />)
  expect(screen.getByRole("figure", { name: "提示词" })).toHaveTextContent("照这样写")
  expect(screen.getByTestId("markdown-preview")).toHaveTextContent("前文")
})

it("tells the reviewer why a figure cannot be drawn", () => {
  render(<MarkdownPreview body={fence("{")} />)
  expect(screen.getByRole("alert")).toHaveTextContent("不是有效的 JSON")
})

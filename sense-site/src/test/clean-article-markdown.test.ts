import { describe, expect, it } from "vitest"

import {
  cleanArticleMarkdown,
  hasReferenceSection,
  stripLeadingTitle,
} from "@/lib/clean-article-markdown"

describe("legacy article Markdown cleanup", () => {
  it.each([
    "[source_id: web:123]",
    "[source_id: intake:456]",
    "（source_id: web:123）",
    "[source_id: a, b]",
  ])(
    "removes inline marker %s without reformatting the surrounding Markdown",
    (marker) => {
      expect(
        cleanArticleMarkdown(`**结论**${marker}。\n\n- 细节  \n  延续`),
      ).toBe("**结论**。\n\n- 细节  \n  延续")
    },
  )

  it("removes the leading admin block but retains later blockquotes and line endings", () => {
    const content =
      "\r\n# 标题\r\n\r\n> **文档状态**：引用示例\r\n> 作者的原话\r\n"
    const header =
      "\r\n> **文档状态**：草稿\r\n>\r\n> **适用平台**: 公众号\r\n\r\n> **信源说明**：内部\r\n"
    expect(cleanArticleMarkdown(header + content)).toBe(content)
  })

  it("removes the admin block that follows the H1 title in real drafts", () => {
    const body = "# NocoBase Core\n\n> **文档状态**：Draft  \n> **适用平台**：Master Document（母稿）  \n> **信源说明**：内部说明\n\n## 1. 定位\n\n> **文档状态**：正文里的引用保留\n"
    expect(cleanArticleMarkdown(body)).toBe("# NocoBase Core\n\n## 1. 定位\n\n> **文档状态**：正文里的引用保留\n")
  })

  it("leaves ordinary Markdown, legitimate links, and uncertainty markers intact", () => {
    const markdown =
      "# 标题\n\n> 普通引用\n\n- **正文** [待核实]\n- [source_id: 定义](https://example.com/docs)\n\n```js\nconst source_id = 'web:456'\n```\n"
    expect(cleanArticleMarkdown(markdown)).toBe(markdown)
  })

  it("drops the space left in front of a removed marker", () => {
    expect(cleanArticleMarkdown("“构建可靠的业务系统” [source_id: web:1]。")).toBe("“构建可靠的业务系统”。")
  })
})

describe("article body helpers", () => {
  it("strips only an opening H1", () => {
    expect(stripLeadingTitle("\n# NocoBase Core：底座\n\n## 1. 定位\n\n正文")).toBe("## 1. 定位\n\n正文")
    expect(stripLeadingTitle("导语\n\n# 不是开头的标题")).toBe("导语\n\n# 不是开头的标题")
    expect(stripLeadingTitle("## 二级标题开头")).toBe("## 二级标题开头")
  })

  it("detects a body reference section", () => {
    expect(hasReferenceSection("正文\n\n## 参考来源\n\n- a")).toBe(true)
    expect(hasReferenceSection("正文\n\n## 附录：参考链接\n")).toBe(true)
    expect(hasReferenceSection("正文里提到参考来源")).toBe(false)
  })
})

/**
 * Renders HTML produced by renderMarkdown() only (markdown-it with html:false,
 * whitelisted link protocols, https-only images). Never pass other HTML here.
 */
export function MarkdownView({ html }: { html: string }) {
  return (
    <div
      className="site-prose"
      data-testid="markdown-body"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

import type { StoryPart } from "@/components/story/story-blocks"
import { StoryFigure } from "@/components/story/story-figure"

/**
 * Renders the parts produced by renderMarkdown() only (markdown-it with html:false,
 * whitelisted link protocols, https-only images). Never pass other HTML here.
 * Story fences carry data; the markup and motion come from StoryFigure.
 */
export function MarkdownView({ parts }: { parts: StoryPart[] }) {
  return (
    <div data-testid="markdown-body">
      {parts.map((part, i) =>
        "html" in part ? (
          <div
            key={i}
            className="site-prose"
            dangerouslySetInnerHTML={{ __html: part.html }}
          />
        ) : (
          <StoryFigure key={i} info={part.info} raw={part.raw} />
        ),
      )}
    </div>
  )
}

import { useMemo } from "react"
import { Link, useParams } from "react-router"

import {
  EntryCover,
  EntryDate,
  EntryGrid,
  SectionHeading,
} from "@/components/site/entry-card"
import { MarkdownView } from "@/components/site/markdown-view"
import { ErrorState, LoadingState } from "@/components/site/states"
import { VideoPlayer } from "@/components/site/video-player"
import { entryFormats, type SiteEntry } from "@/contracts/site"
import { useEntries, useEntry, useEntryBody } from "@/features/site-queries"
import { usePageTitle } from "@/hooks/use-page-title"
import {
  cleanArticleMarkdown,
  hasReferenceSection,
  stripLeadingTitle,
} from "@/lib/clean-article-markdown"
import { estimateReadingMinutes } from "@/lib/format"
import { renderMarkdown } from "@/lib/markdown"
import { NotFoundPage } from "@/pages/not-found-page"
import { SiteServiceError } from "@/services/site-service"

function RelatedEntries({ entry }: { entry: SiteEntry }) {
  const recent = useEntries({ limit: 4 })
  const items = (recent.data?.pages[0].items ?? [])
    .filter((item) => item.id !== entry.id)
    .slice(0, 3)
  if (items.length === 0) return null

  return (
    <section>
      <SectionHeading
        kicker="KEEP READING"
        title="继续探索"
        to="/explore"
        action="全部内容"
      />
      <EntryGrid entries={items} />
    </section>
  )
}

export function EntryPage() {
  const { slug = "" } = useParams()
  const entry = useEntry(slug)
  const body = useEntryBody(entry.data)
  const markdown = body.data?.markdown
  const cleaned = useMemo(
    () => markdown === undefined
        ? undefined
        : stripLeadingTitle(cleanArticleMarkdown(markdown)),
    [markdown],
  )
  const rendered = useMemo(
    () => (cleaned === undefined ? undefined : renderMarkdown(cleaned)),
    [cleaned],
  )
  usePageTitle(entry.data?.title)

  if (entry.isPending) return <LoadingState label="正在加载内容" />
  if (entry.isError)
    return (
      <ErrorState
        message={entry.error.message}
        onRetry={() => void entry.refetch()}
      />
    )
  if (
    !entry.data ||
    (body.error instanceof SiteServiceError &&
      body.error.kind === "unavailable")
  ) {
    return <NotFoundPage message="内容不存在或已下线。" />
  }

  const item = entry.data
  const format = entryFormats[item.format]
  const video = body.data?.media.find((media) => media.kind === "video")
  // Drafts now end with their own 参考来源 section; only add the metadata list when the body lacks one.
  const sources =
    cleaned !== undefined && hasReferenceSection(cleaned)
      ? []
      : (body.data?.source_refs ?? [])

  return (
    <article className="editorial-reading">
      <Link className="editorial-back" to="/explore">
        全部内容 / {format}
      </Link>
      <header>
        <span className="editorial-kicker">{format}</span>
        <h1>{item.title}</h1>
        {item.summary.trim() && <p>{item.summary}</p>}
        <div className="editorial-reading-meta">
          <EntryDate entry={item} />
          {cleaned !== undefined && (
            <span> · {estimateReadingMinutes(cleaned)} 分钟阅读</span>
          )}
        </div>
      </header>
      <EntryCover entry={item} />
      <div className="editorial-reading-body">
        {body.isPending ? (
          <LoadingState label="正在加载正文" />
        ) : body.isError ? (
          <ErrorState
            message={body.error.message}
            onRetry={() => void body.refetch()}
          />
        ) : (
          <>
            {video && <VideoPlayer media={video} />}
            {rendered && <MarkdownView parts={rendered.parts} />}
            {sources.length > 0 && (
              <section
                aria-labelledby="refs-heading"
                className="site-prose mt-8"
              >
                <h2 id="refs-heading">参考来源</h2>
                <ul>
                  {sources.map((ref, index) => (
                    <li key={`${ref.url}-${index}`}>
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow ugc"
                      >
                        {ref.title || ref.url}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
      <div className="editorial-article-end">
        <span aria-hidden="true">✳</span>
        <p>感谢阅读。愿每个想法，都有机会成为一个故事。</p>
      </div>
      <RelatedEntries entry={item} />
    </article>
  )
}

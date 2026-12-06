import { Link } from "react-router"

import { entryFormats, type SiteEntry } from "@/contracts/site"
import { formatDate } from "@/lib/format"
import { cn } from "@/lib/utils"

export function EntryCover({
  entry,
  small = false,
}: {
  entry: SiteEntry
  small?: boolean
}) {
  return (
    <div className={cn("editorial-art", small && "editorial-art-small")}>
      {entry.cover_url ? (
        <img
          className="editorial-cover"
          src={entry.cover_url}
          alt={entry.cover_alt}
          loading={small ? "lazy" : undefined}
        />
      ) : (
        <div aria-hidden="true" className="contents">
          <span className="art-orbit orbit-one" />
          <span className="art-orbit orbit-two" />
          <span className="art-core">✳</span>
          <span className="art-caption">SIGNAL / STORY</span>
        </div>
      )}
    </div>
  )
}

export function EntryDate({
  entry,
  className,
}: {
  entry: SiteEntry
  className?: string
}) {
  return (
    <time className={className} dateTime={entry.published_at}>
      {formatDate(entry.published_at)}
    </time>
  )
}

export function EntryGrid({ entries }: { entries: SiteEntry[] }) {
  return (
    <div className="editorial-card-grid">
      {entries.map((entry) => (
        <Link
          key={entry.id}
          className="editorial-article-card"
          to={`/content/${entry.slug}`}
        >
          <EntryCover entry={entry} small />
          <div className="editorial-card-meta">
            {entryFormats[entry.format]}
          </div>
          <h3>{entry.title}</h3>
          {entry.summary.trim() && <p>{entry.summary}</p>}
          <EntryDate entry={entry} className="editorial-card-date" />
        </Link>
      ))}
    </div>
  )
}

export function SectionHeading({
  kicker,
  title,
  to,
  action,
}: {
  kicker: string
  title: string
  to: string
  action: string
}) {
  return (
    <div className="editorial-section-heading">
      <div>
        <span className="editorial-kicker">{kicker}</span>
        <h2>{title}</h2>
      </div>
      <Link className="editorial-text-link" to={to}>
        {action}
      </Link>
    </div>
  )
}

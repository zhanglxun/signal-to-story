import { Link } from "react-router"

import {
  EntryCover,
  EntryDate,
  EntryGrid,
  SectionHeading,
} from "@/components/site/entry-card"
import { EmptyState, ErrorState, LoadingState } from "@/components/site/states"
import { entryFormats } from "@/contracts/site"
import { useEntries } from "@/features/site-queries"
import { usePageTitle } from "@/hooks/use-page-title"

export function HomePage() {
  usePageTitle()
  const entries = useEntries({ limit: 4 })
  const [hero, ...recent] = entries.data?.pages[0].items ?? []

  return (
    <>
      <section className="editorial-intro">
        <div>
          <span className="editorial-kicker">SIGNAL TO STORY · EDITORIAL</span>
          <h1>
            世界很大，
            <br />
            <em>一起看清一点。</em>
          </h1>
          <p>
            关注 AI、创作与真实世界。
            <br />
            从纷繁信息中，找到值得讲述的故事。
          </p>
          <Link className="editorial-button" to="/explore">
            开始探索
          </Link>
        </div>
        <div className="editorial-intro-aside">
          <span>
            THOUGHTS FOR
            <br />
            CURIOUS MINDS
          </span>
          <div>✳</div>
          <p>
            观察变化，理解当下。
            <br />
            然后，创造一点新的可能。
          </p>
        </div>
      </section>
      <section className="editorial-section">
        {entries.isPending ? (
          <LoadingState label="正在加载内容" />
        ) : entries.isError ? (
          <ErrorState
            message={entries.error.message}
            onRetry={() => void entries.refetch()}
          />
        ) : hero ? (
          <>
            <SectionHeading
              kicker="THE COVER STORY"
              title="今天，先读这一篇"
              to="/explore"
              action="全部内容"
            />
            <Link className="editorial-hero-card" to={`/content/${hero.slug}`}>
              <EntryCover entry={hero} />
              <div className="editorial-hero-copy">
                <span className="editorial-kicker">
                  {entryFormats[hero.format]}
                </span>
                <h2>{hero.title}</h2>
                {hero.summary.trim() && <p>{hero.summary}</p>}
                <EntryDate entry={hero} className="editorial-hero-meta" />
                <span className="editorial-text-link">阅读故事</span>
              </div>
            </Link>
          </>
        ) : (
          <EmptyState title="还没有发布的内容">
            新的故事发布后会显示在这里。
          </EmptyState>
        )}
      </section>
      {recent.length > 0 && (
        <section className="editorial-section">
          <SectionHeading
            kicker="THE LATEST"
            title="最近在读"
            to="/explore"
            action="查看全部"
          />
          <EntryGrid entries={recent} />
        </section>
      )}
      <section className="editorial-endnote">
        <span>✳</span>
        <div>
          <h2>保持好奇，继续创造。</h2>
          <p>不止于知道发生了什么，更想和你一起探索接下来能做什么。</p>
        </div>
        <Link to="/about">关于我们</Link>
      </section>
    </>
  )
}

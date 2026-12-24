import { useState } from "react"
import { Link, useParams, useSearchParams } from "react-router"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { MarkdownView } from "@/components/site/markdown-view"
import { VideoPlayer } from "@/components/site/video-player"
import { storyCards } from "@/components/story/story-blocks"
import {
  entryFormats,
  type EntryFormat,
  normalizeKeyword,
} from "@/contracts/site"
import { useEntries, useEntry, useEntryBody } from "@/features/site-queries"
import {
  cleanArticleMarkdown,
  stripLeadingTitle,
  hasReferenceSection,
} from "@/lib/clean-article-markdown"
import { formatDate, estimateReadingMinutes } from "@/lib/format"
import { renderMarkdown } from "@/lib/markdown"
import { siteEnv } from "@/lib/env"
import { InfoPage, PlannedPage } from "./info-page"
import { isInfoPage, isPlannedPage } from "./info-pages"
import { AccountPage } from "./account-page"
import { MembershipPage } from "./membership-page"
import { ReaderShell } from "./shell"
import { useLocal } from "./navigation"
import { Save, type Saves } from "./cards"
import { ReadingGuide } from "./reading-guide"
import { ReaderTools } from "./reader-tools"

import { card } from "@/services/reader-card"
import { channels, channelCode } from "@/services/channels"
import { CuratedHome, Related } from "./curation"
import { ChannelItems } from "./channel-items"
function Retry({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div role="alert">
      {error.message} <Button onClick={retry}>重新加载</Button>
    </div>
  )
}
function Detail({ slug, saves }: { slug: string; saves: Saves }) {
  const entry = useEntry(slug)
  const item = entry.data
  const body = useEntryBody(item)
  if (entry.isError)
    return <Retry error={entry.error} retry={() => void entry.refetch()} />
  if (entry.isPending) return <p>正在读取文章…</p>
  if (!item)
    return (
      <p>
        内容不存在或已下线。 <Link to="/explore">查看全部内容</Link>
      </p>
    )
  if (body.isError)
    return (
      <Retry
        error={body.error}
        retry={() => {
          void entry.refetch()
          void body.refetch()
        }}
      />
    )
  if (!body.data) return <p>正在加载正文…</p>
  const md = stripLeadingTitle(cleanArticleMarkdown(body.data.markdown))
  const rendered = renderMarkdown(md)
  return (
    <>
      <article>
        <small>
          {card(item).channel} ·{" "}
          {item.issue_date ?? formatDate(item.published_at)} ·{" "}
          {estimateReadingMinutes(md)} 分钟阅读{" "}
          <Save id={item.id} saves={saves} />
        </small>
        <h1>{item.title}</h1>
        <p>{item.summary}</p>
        {item.tags?.map((t) => (
          <Link
            className="mr-3 text-sm underline"
            key={t}
            to={"/explore?tag=" + encodeURIComponent(t)}
          >
            #{t}
          </Link>
        ))}
        {/* A video already shows its own poster. */}
        {item.cover_url && !body.data.media.some((m) => m.kind === "video") && (
          <img className="cover" src={item.cover_url} alt={item.cover_alt} />
        )}
        {body.data.media.map((m, index) =>
          m.kind === "audio" ? (
            <audio key={index} controls preload="none" src={m.url} />
          ) : m.kind === "video" ? (
            <VideoPlayer key={index} media={m} />
          ) : (
            <figure key={index}>
              <img src={m.url} alt={m.alt} />
              <figcaption>{m.caption}</figcaption>
            </figure>
          ),
        )}
        <ReadingGuide
          key={item.id}
          headings={rendered.headings}
          cards={storyCards(md)}
        />
        <MarkdownView parts={rendered.parts} />
        {!hasReferenceSection(md) && body.data.source_refs.length > 0 && (
          <section className="site-prose">
            <h2>参考来源</h2>
            {body.data.source_refs.map((r, i) => (
              <p key={i}>
                <a href={r.url} rel="noopener noreferrer" target="_blank">
                  {r.title || r.url}
                </a>
              </p>
            ))}
          </section>
        )}
        <Related item={item} saves={saves} />
      </article>
      <ReaderTools
        key={item.id}
        documentId={item.id}
        headings={rendered.headings}
      />
    </>
  )
}
function Listing({
  channel,
  home,
  format,
  saves,
  shelf,
  search,
}: {
  channel?: string
  home: boolean
  format?: EntryFormat
  saves: Saves
  shelf: boolean
  search: boolean
}) {
  const [params, setParams] = useSearchParams()
  const keyword = search ? (params.get("q") ?? "") : ""
  const [draft, set] = useState(keyword)
  const tag = !home && !shelf ? (params.get("tag") ?? undefined) : undefined
  const result = useEntries({
    channel,
    tag,
    format,
    keyword,
    ids: shelf ? saves.saved : undefined,
  })
  const items = result.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <>
      {tag && (
        <Link to="." className="underline">
          #{tag} × 清除筛选
        </Link>
      )}
      {search && (
        <form
          className="mb-6 flex gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            setParams({ q: normalizeKeyword(draft) })
          }}
        >
          <Input
            aria-label="搜索标题或摘要"
            placeholder="搜索标题或摘要"
            maxLength={50}
            value={draft}
            onChange={(e) => set(e.target.value)}
          />
          <Button>搜索</Button>
        </form>
      )}
      {shelf && <small>仅保存在当前浏览器</small>}
      {result.isPending ? (
        <p>正在加载内容…</p>
      ) : result.isError && !result.isFetchNextPageError ? (
        <Retry error={result.error} retry={() => void result.refetch()} />
      ) : !items.length ? (
        <div className="py-10">
          {keyword
            ? "没有找到匹配的文章"
            : shelf
              ? "暂时没有收藏"
              : "暂无已发布内容"}{" "}
          <Link to="/explore">浏览全部内容 →</Link>
        </div>
      ) : (
        <>
          {home ? (
            <CuratedHome latest={items} saves={saves} />
          ) : (
            <>
              <ChannelItems
                shown={items.map(card)}
                saves={saves}
                layout={channels[channel ?? ""]?.layout ?? "list"}
              />
              {result.hasNextPage && (
                <Button
                  className="mt-5"
                  disabled={result.isFetching}
                  onClick={() => void result.fetchNextPage()}
                >
                  {result.isFetchNextPageError ? "加载失败，重试" : "加载更多"}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
export function LiveReader() {
  const { section = "", slug = "" } = useParams()
  const saves = useLocal("reader.saved." + siteEnv.organizationId)
  const channel = section === "browse" ? channelCode(slug) : undefined
  const format =
    section === "browse"
      ? (Object.keys(entryFormats) as EntryFormat[]).find(
          (k) => entryFormats[k] === slug,
        )
      : undefined
  const shelf = section === "browse" && slug === "我的书架"
  const isAccount = section === "account"
  const isMembership =
    section === "membership" || (section === "browse" && slug === "会员中心")
  const named =
    section === "updates"
      ? "更新日志"
      : isAccount
        ? "个人中心"
        : isMembership
          ? "会员中心"
          : section === "browse"
            ? slug
            : ""
  const extra = isInfoPage(named) || isPlannedPage(named)
  const page = channel
    ? channels[channel].label
    : isAccount
      ? "个人中心"
      : isMembership
        ? "会员中心"
        : extra || (section === "browse" && (format || shelf))
          ? named
          : section === "content" && slug
            ? "正文"
            : section === "search"
              ? "搜索"
              : section === "explore"
                ? "全部内容"
                : !section
                  ? "今天"
                  : "页面未找到"
  return (
    <ReaderShell
      page={page}
      live
      parent={section === "content" ? "全部内容" : undefined}
    >
      {page === "页面未找到" ? (
        <Link to="/">返回今天</Link>
      ) : isAccount ? (
        <AccountPage />
      ) : isMembership ? (
        <MembershipPage live />
      ) : isInfoPage(named) ? (
        <InfoPage page={named} />
      ) : isPlannedPage(named) ? (
        <PlannedPage page={named} />
      ) : section === "content" ? (
        <Detail slug={slug} saves={saves} />
      ) : (
        <Listing
          key={section + slug}
          home={!section}
          channel={channel}
          format={channel ? undefined : format}
          saves={saves}
          shelf={shelf}
          search={section === "search"}
        />
      )}
    </ReaderShell>
  )
}

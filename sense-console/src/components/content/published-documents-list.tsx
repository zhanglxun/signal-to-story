import { useState } from "react"
import { Link } from "react-router"
import {
  ExternalLinkIcon,
  GlobeIcon,
  InboxIcon,
  PencilIcon,
  SearchIcon,
  XIcon,
} from "lucide-react"

import { PaginationBar } from "@/components/pagination-bar"
import { IconAction } from "@/components/shared/icon-action"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { WorkItemCover } from "@/components/work-items/work-item-cover"
import channels from "@/config/site-channels.json"
import {
  platforms,
  type ContentDocument,
  type Platform,
} from "@/contracts/content"
import type { WorkItem } from "@/contracts/work-item"
import { usePagination } from "@/hooks/use-pagination"
import { channelLabel, qualityNotes } from "@/lib/site-channel"
import { siteArticleUrl } from "@/lib/site-url"

const PAGE_SIZE = 20

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
})

function safeHttpsUrl(value?: string | null): string | undefined {
  if (!value) return undefined
  try {
    return ["https:", "http:"].includes(new URL(value).protocol)
      ? value
      : undefined
  } catch {
    return undefined
  }
}

function platformLabel(platform: ContentDocument["platform"]): string {
  return platform === "master" ? "母稿" : platforms[platform]
}

export function PublishedDocumentsList({
  documents,
  workItems,
}: {
  documents: readonly ContentDocument[]
  workItems: readonly WorkItem[]
}) {
  const [search, setSearch] = useState("")
  const [channelFilter, setChannelFilter] = useState<string>("all")
  const [platformFilter, setPlatformFilter] = useState<"all" | "master" | Platform>("all")

  const workItemTitles = new Map(workItems.map((item) => [item.id, item.title]))

  const published = documents
    .filter((doc) => doc.published_at || doc.published_url)
    .sort((a, b) => {
      const timeA = Date.parse(a.published_at ?? a.updated_at) || 0
      const timeB = Date.parse(b.published_at ?? b.updated_at) || 0
      return timeB - timeA
    })

  const channelOptions = new Map<string, string>()
  for (const [code, row] of Object.entries(channels)) {
    if (row.enabled) channelOptions.set(code, row.label)
  }
  for (const doc of published) {
    const code = doc.published_meta?.channel
    if (code && !channelOptions.has(code)) {
      channelOptions.set(code, channelLabel(code) ?? code)
    }
  }
  const channelItems: Record<string, string> = {
    all: "全部栏目",
    missing: "待归类",
    ...Object.fromEntries(channelOptions),
  }

  const platformItems: Record<string, string> = {
    all: "全部平台",
    master: "母稿",
    ...platforms,
  }

  const keyword = search.trim().toLowerCase()
  const filtered = published.filter((doc) => {
    if (channelFilter !== "all") {
      if (!doc.published_at) return false
      const docChannel = doc.published_meta?.channel ?? "missing"
      if (docChannel !== channelFilter) return false
    }
    if (platformFilter !== "all" && doc.platform !== platformFilter) {
      return false
    }
    if (keyword) {
      const title = (doc.published_title ?? doc.title).toLowerCase()
      const summary = (doc.published_meta?.summary ?? "").toLowerCase()
      const slug = (doc.slug ?? "").toLowerCase()
      const url = (doc.published_url ?? "").toLowerCase()
      const itemTitle = (workItemTitles.get(doc.work_item_id) ?? "").toLowerCase()
      if (
        !title.includes(keyword) &&
        !summary.includes(keyword) &&
        !slug.includes(keyword) &&
        !url.includes(keyword) &&
        !itemTitle.includes(keyword)
      ) {
        return false
      }
    }
    return true
  })

  const { page, pageCount, pageItems, setPage, totalCount } = usePagination(
    filtered,
    PAGE_SIZE
  )

  const hasFilters =
    Boolean(keyword) || channelFilter !== "all" || platformFilter !== "all"

  const clearFilters = () => {
    setSearch("")
    setChannelFilter("all")
    setPlatformFilter("all")
    setPage(1)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 pl-8"
              aria-label="搜索已发布稿件"
              placeholder="搜索标题、摘要或链接…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <Select
            items={channelItems}
            value={channelFilter}
            onValueChange={(value) => {
              if (typeof value === "string") {
                setChannelFilter(value)
                setPage(1)
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="按栏目筛选" className="h-8 w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部栏目</SelectItem>
              <SelectItem value="missing">待归类</SelectItem>
              {[...channelOptions.entries()].map(([code, label]) => (
                <SelectItem key={code} value={code}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            items={platformItems}
            value={platformFilter}
            onValueChange={(value) => {
              if (typeof value === "string") {
                setPlatformFilter(value as "all" | "master" | Platform)
                setPage(1)
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="按平台筛选" className="h-8 w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部平台</SelectItem>
              <SelectItem value="master">母稿</SelectItem>
              {Object.entries(platforms).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2"
              onClick={clearFilters}
            >
              重置
              <XIcon className="size-3.5" />
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          共 <span className="font-medium text-foreground">{filtered.length}</span> 篇
        </p>
      </div>

      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-64 pl-3">稿件</TableHead>
              <TableHead className="hidden w-32 md:table-cell">栏目</TableHead>
              <TableHead className="w-24">平台</TableHead>
              <TableHead className="w-40">状态</TableHead>
              <TableHead className="hidden w-32 sm:table-cell">发布时间</TableHead>
              <TableHead className="w-28 pr-3 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-44 whitespace-normal">
                  <Empty className="border-0 py-6">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <InboxIcon />
                      </EmptyMedia>
                      <EmptyTitle>
                        {published.length === 0 ? "还没有已发布稿件" : "没有匹配的已发布稿件"}
                      </EmptyTitle>
                      <EmptyDescription>
                        {published.length === 0
                          ? "稿件定稿后可在事项详情页发布到读者站，或回填外部平台链接。"
                          : "当前栏目、平台或搜索条件下没有记录，可调整筛选后重试。"}
                      </EmptyDescription>
                    </EmptyHeader>
                    {published.length > 0 && hasFilters && (
                      <EmptyContent>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={clearFilters}
                        >
                          清空筛选
                        </Button>
                      </EmptyContent>
                    )}
                  </Empty>
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((doc) => {
                const title = doc.published_title ?? doc.title
                const coverUrl = safeHttpsUrl(doc.published_meta?.cover_url)
                const summary = doc.published_meta?.summary?.trim()
                const liveUrl = doc.published_at ? siteArticleUrl(doc.slug) : null
                const externalUrl = safeHttpsUrl(doc.published_url)
                const docChannel = doc.published_at
                  ? channelLabel(doc.published_meta?.channel) ?? "待归类"
                  : null
                const notes = doc.published_at
                  ? qualityNotes(doc.published_meta)
                  : []
                const displayTime = doc.published_at ?? doc.updated_at

                return (
                  <TableRow key={doc.id}>
                    <TableCell className="py-3 pl-3 whitespace-normal">
                      <div className="flex items-start gap-3">
                        <WorkItemCover
                          url={coverUrl}
                          className="hidden sm:flex"
                        />
                        <div className="min-w-0 space-y-1">
                          <Link
                            to={`/work-items/${doc.work_item_id}`}
                            className="line-clamp-2 leading-snug font-medium hover:underline"
                          >
                            {title}
                          </Link>
                          {summary && (
                            <p className="line-clamp-2 max-w-prose text-xs leading-5 text-muted-foreground">
                              {summary}
                            </p>
                          )}
                          {!summary && externalUrl && (
                            <a
                              href={externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="block max-w-md truncate text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            >
                              {externalUrl}
                            </a>
                          )}
                          {docChannel && (
                            <p className="text-xs text-muted-foreground md:hidden">
                              栏目：{docChannel}
                            </p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {docChannel ? (
                        <Badge
                          variant={
                            docChannel === "待归类" ? "outline" : "secondary"
                          }
                        >
                          {docChannel}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{platformLabel(doc.platform)}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="space-y-1">
                        <div className="flex flex-wrap gap-1">
                          {doc.published_at && (
                            <Badge variant="default">
                              已上线{doc.published_revision != null ? ` v${doc.published_revision}` : ""}
                            </Badge>
                          )}
                          {externalUrl && (
                            <Badge variant="secondary">已外发</Badge>
                          )}
                        </div>
                        {notes.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {notes.join(" · ")}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground tabular-nums sm:table-cell">
                      <span title={new Date(displayTime).toLocaleString()}>
                        {dateFormatter.format(new Date(displayTime))}
                      </span>
                    </TableCell>
                    <TableCell className="pr-3">
                      <div className="flex items-center justify-end gap-0.5">
                        {liveUrl && (
                          <IconAction
                            tip="在读者站查看"
                            label={`在读者站查看：${title}`}
                            render={
                              <a href={liveUrl} target="_blank" rel="noreferrer" />
                            }
                          >
                            <ExternalLinkIcon />
                          </IconAction>
                        )}
                        {externalUrl && (
                          <IconAction
                            tip="打开外部链接"
                            label={`打开外部链接：${title}`}
                            render={
                              <a href={externalUrl} target="_blank" rel="noreferrer" />
                            }
                          >
                            <GlobeIcon />
                          </IconAction>
                        )}
                        <IconAction
                          tip="查看所属事项"
                          label={`查看事项：${title}`}
                          render={<Link to={`/work-items/${doc.work_item_id}`} />}
                        >
                          <PencilIcon />
                        </IconAction>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      <PaginationBar
        page={page}
        pageCount={pageCount}
        totalCount={totalCount}
        onPageChange={setPage}
      />
    </div>
  )
}

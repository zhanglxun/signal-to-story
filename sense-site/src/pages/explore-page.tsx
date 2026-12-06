import { Search } from "lucide-react"
import { useSearchParams } from "react-router"

import { EntryGrid } from "@/components/site/entry-card"
import {
  CardGridSkeleton,
  EmptyState,
  ErrorState,
  NoResultsState,
} from "@/components/site/states"
import { Button } from "@/components/ui/button"
import {
  entryFormats,
  MAX_KEYWORD_LENGTH,
  normalizeKeyword,
  type EntryFormat,
} from "@/contracts/site"
import { useEntries } from "@/features/site-queries"
import { usePageTitle } from "@/hooks/use-page-title"

const formats = Object.keys(entryFormats) as EntryFormat[]

function isFormat(value: string | null): value is EntryFormat {
  return value !== null && Object.hasOwn(entryFormats, value)
}

export function ExplorePage() {
  usePageTitle("探索")
  const [params, setParams] = useSearchParams()
  const selected = params.get("format")
  const format = isFormat(selected) ? selected : undefined
  const keyword = normalizeKeyword(params.get("q") ?? undefined)
  const entries = useEntries({ format, keyword: keyword || undefined })
  const items = entries.data?.pages.flatMap((page) => page.items) ?? []

  function update(key: string, value?: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  return (
    <>
      <header className="editorial-page-head">
        <span className="editorial-kicker">THE READING ROOM</span>
        <h1>发现值得读的故事。</h1>
        <p>关于 AI、工作和创造，我们把观察与实践留在这里。</p>
      </header>
      <form
        key={keyword}
        role="search"
        className="editorial-search"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          update("q", normalizeKeyword(String(data.get("q") ?? "")))
        }}
      >
        <Search size={19} aria-hidden="true" />
        <label className="sr-only" htmlFor="editorial-search">
          搜索标题或摘要
        </label>
        <input
          id="editorial-search"
          name="q"
          defaultValue={keyword}
          maxLength={MAX_KEYWORD_LENGTH}
          placeholder="搜索感兴趣的内容"
        />
        <button type="submit">搜索</button>
      </form>
      <div className="editorial-filters" role="group" aria-label="内容形式">
        <button
          type="button"
          aria-pressed={!format}
          onClick={() => update("format")}
        >
          全部内容
        </button>
        {formats.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={format === value}
            onClick={() => update("format", value)}
          >
            {entryFormats[value]}
          </button>
        ))}
      </div>
      {entries.isPending ? (
        <CardGridSkeleton />
      ) : entries.isError && !entries.data ? (
        <ErrorState
          message={entries.error.message}
          onRetry={() => void entries.refetch()}
        />
      ) : items.length === 0 ? (
        format || keyword ? (
          <NoResultsState>换个关键词或清除筛选条件试试。</NoResultsState>
        ) : (
          <EmptyState title="还没有发布的内容">
            新的故事发布后会显示在这里。
          </EmptyState>
        )
      ) : (
        <>
          <h2 className="editorial-list-label">
            {format ? entryFormats[format] : "全部内容"}
          </h2>
          <EntryGrid entries={items} />
          {entries.isError ? (
            <div className="mt-8">
              <ErrorState
                message={entries.error.message}
                onRetry={() =>
                  void (entries.isFetchNextPageError
                    ? entries.fetchNextPage()
                    : entries.refetch())
                }
              />
            </div>
          ) : (
            entries.hasNextPage && (
              <div className="mt-8 flex justify-center">
                <Button
                  variant="outline"
                  disabled={entries.isFetching}
                  onClick={() => void entries.fetchNextPage()}
                >
                  {entries.isFetchingNextPage ? "加载中…" : "加载更多"}
                </Button>
              </div>
            )
          )}
        </>
      )}
    </>
  )
}

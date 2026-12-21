import { useQuery } from "@tanstack/react-query"
import { publishedOptions } from "@/services/site-related"
import channels from "@/config/site-channels.json"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { siteFormats, type SitePublishMeta } from "@/contracts/site-publish"

export type DisplayFields = Omit<SitePublishMeta, "slug" | "summary">
type Media = DisplayFields["media"][number]
export function SiteDisplayFields({
  value,
  onChange,
}: {
  value: DisplayFields
  onChange: (value: DisplayFields) => void
}) {
  const { media, source_refs: refs } = value
  function patch(fields: Partial<DisplayFields>) {
    onChange({ ...value, ...fields })
  }
  function edit(index: number, fields: Partial<Media>) {
    patch({
      media: media.map((m, i) => (i === index ? { ...m, ...fields } : m)),
    })
  }
  return (
    <div className="space-y-4">
      <label className="grid gap-2 text-sm">
        内容形式
        <NativeSelect
          value={value.format}
          onChange={(e) =>
            patch({ format: e.target.value as DisplayFields["format"] })
          }
        >
          {Object.entries(siteFormats).map(([k, v]) => (
            <NativeSelectOption key={k} value={k}>
              {v}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      <label className="grid gap-2 text-sm">
        封面地址
        <Input
          placeholder="https:// · 留空使用默认插画"
          value={value.cover_url}
          onChange={(e) =>
            patch({
              cover_url: e.target.value,
              ...(!e.target.value && { cover_alt: "" }),
            })
          }
        />
      </label>
      {value.cover_url && (
        <Input
          aria-label="封面替代文本"
          placeholder="封面替代文本（必填）"
          value={value.cover_alt}
          onChange={(e) => patch({ cover_alt: e.target.value })}
        />
      )}
      {media.map((m, i) => (
        <fieldset key={i} className="space-y-2 rounded-lg border p-3">
          <legend>
            {m.kind === "image" ? "图片" : m.kind === "video" ? "视频" : "音频"}{" "}
            {i + 1}
          </legend>
          <Input
            aria-label="媒体地址"
            placeholder="https:// 媒体地址"
            value={m.url}
            onChange={(e) => edit(i, { url: e.target.value })}
          />
          {m.kind === "image" ? (
            <Input
              aria-label="图片替代文本"
              placeholder="图片替代文本（必填）"
              value={m.alt ?? ""}
              onChange={(e) => edit(i, { alt: e.target.value })}
            />
          ) : (
            m.kind === "video" && (
              <Input
                aria-label="视频海报地址"
                placeholder="https:// 视频海报（选填）"
                value={m.poster ?? ""}
                onChange={(e) =>
                  edit(i, { poster: e.target.value || undefined })
                }
              />
            )
          )}
          <Input
            aria-label="媒体说明"
            placeholder="说明（选填）"
            value={m.caption ?? ""}
            onChange={(e) => edit(i, { caption: e.target.value })}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => patch({ media: media.filter((_, j) => j !== i) })}
          >
            移除媒体
          </Button>
        </fieldset>
      ))}
      {refs.map((r, i) => (
        <fieldset key={i} className="space-y-2 rounded-lg border p-3">
          <legend>来源 {i + 1}</legend>
          {(["title", "url"] as const).map((k) => (
            <Input
              key={k}
              aria-label={k === "title" ? "来源标题" : "来源地址"}
              placeholder={k === "title" ? "来源标题" : "https:// 来源地址"}
              value={r[k]}
              onChange={(e) =>
                patch({
                  source_refs: refs.map((v, j) =>
                    j === i ? { ...v, [k]: e.target.value } : v
                  ),
                })
              }
            />
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              patch({ source_refs: refs.filter((_, j) => i !== j) })
            }
          >
            移除来源
          </Button>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        {(["image", "video", "audio"] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            size="sm"
            variant="outline"
            disabled={media.length >= 20}
            onClick={() => patch({ media: [...media, { kind, url: "" }] })}
          >
            添加{kind === "image" ? "图片" : kind === "video" ? "视频" : "音频"}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={refs.length >= 50}
          onClick={() =>
            patch({ source_refs: [...refs, { title: "", url: "" }] })
          }
        >
          添加来源
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        请使用已授权、可公开访问的长期 HTTPS
        地址。移除后重新发布将清除对应信息。
      </p>
    </div>
  )
}

export function SitePreview({
  org,
  id,
  title,
  meta,
}: {
  org: string
  id: string
  title: string
  meta: SitePublishMeta
}) {
  const options = useQuery({
    queryKey: ["cloud-content", "published-options", org, id],
    queryFn: () => publishedOptions(org, id),
    enabled: !!meta.related_ids?.length,
    retry: false,
  })
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">
        读者站展示预览 · {siteFormats[meta.format]}
      </summary>
      <div className="mt-3 grid gap-3 wrap-anywhere">
        {meta.cover_url ? (
          <img
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-h-48 rounded-lg"
            src={meta.cover_url}
            alt={meta.cover_alt}
          />
        ) : (
          <span className="text-muted-foreground">使用默认插画</span>
        )}
        {meta.channel && (
          <p>
            {channels[meta.channel as keyof typeof channels].label} ·{" "}
            {meta.issue_date} {meta.tags?.join(" / ")} · 关联{" "}
            {meta.related_ids?.length ?? 0} 篇
          </p>
        )}
        {meta.related_ids?.length ? (
          <ol className="list-decimal pl-5">
            {meta.related_ids.map((key) => (
              <li key={key}>
                {options.data?.find((r) => r.id === key)?.published_title ??
                  (options.data ? "已下线，请移除" : key)}
              </li>
            ))}
          </ol>
        ) : null}
        <strong className="text-lg">{title}</strong>
        <p>{meta.summary}</p>
        {meta.media.map((m, i) => (
          <figure key={i}>
            {m.kind === "image" ? (
              <img
                loading="lazy"
                referrerPolicy="no-referrer"
                src={m.url}
                alt={m.alt}
              />
            ) : m.kind === "audio" ? (
              <audio controls src={m.url} preload="none" />
            ) : (
              <video controls preload="none" src={m.url} poster={m.poster} />
            )}
            <figcaption>{m.caption}</figcaption>
          </figure>
        ))}
        {meta.source_refs.map((r, i) => (
          <a
            className="underline"
            href={r.url}
            key={i}
            rel="noreferrer"
            target="_blank"
          >
            {r.title}
          </a>
        ))}
        <small>/content/{meta.slug}</small>
      </div>
    </details>
  )
}

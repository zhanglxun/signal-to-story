import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import channels from "@/config/site-channels.json"
import { publishedOptions } from "@/services/site-related"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { DisplayFields } from "./site-display-fields"
import { qualityNotes } from "@/lib/site-channel"

export function Classification({
  org,
  id,
  value,
  onChange,
}: {
  org: string
  id: string
  value: DisplayFields
  onChange: (v: DisplayFields) => void
}) {
  const ids = value.related_ids ?? []
  const [open, setOpen] = useState(false)
  const [tags, setTags] = useState((value.tags ?? []).join("，"))
  const options = useQuery({
    queryKey: ["cloud-content", "published-options", org, id],
    queryFn: () => publishedOptions(org, id),
    enabled: open || ids.length > 0,
    retry: false,
  })
  const issue = value.channel === "daily" || value.channel === "weekly"
  function reorder(n: number, delta: number) {
    const next = ids.slice()
    next.splice(n + delta, 0, ...next.splice(n, 1))
    onChange({ ...value, related_ids: next })
  }
  return (
    <div className="grid gap-3 text-sm">
      <label>
        发布栏目
        <NativeSelect
          value={value.channel ?? ""}
          onChange={(e) =>
            onChange({
              ...value,
              channel: e.target.value,
              issue_date: undefined,
            })
          }
        >
          <NativeSelectOption value="">请选择栏目</NativeSelectOption>
          {Object.entries(channels)
            .filter(([code, row]) => row.enabled || code === value.channel)
            .map(([code, row]) => (
            <NativeSelectOption key={code} value={code}>
              {row.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      {issue && (
        <label>
          期刊日期
          <Input
            type="date"
            value={value.issue_date ?? ""}
            onChange={(e) => onChange({ ...value, issue_date: e.target.value })}
          />
        </label>
      )}
      <label>
        主题标签
        <Input
          value={tags}
          placeholder="以逗号分隔，最多 10 个"
          onChange={(e) => {
            setTags(e.target.value)
            onChange({
              ...value,
              tags: e.target.value
                .split(/[,，]/)
                .map((t) => t.trim())
                .filter(Boolean),
            })
          }}
        />
      </label>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer">
          关联内容 · {ids.length} / 30
        </summary>
        {options.isError ? (
          <Button type="button" onClick={() => void options.refetch()}>
            重新加载已发布稿件
          </Button>
        ) : (
          <NativeSelect
            aria-label="添加关联内容"
            value=""
            disabled={!options.data || ids.length >= 30}
            onChange={(e) =>
              onChange({ ...value, related_ids: [...ids, e.target.value] })
            }
          >
            <NativeSelectOption value="" disabled>
              选择已上线稿件
            </NativeSelectOption>
            {options.data
              ?.filter((v) => !ids.includes(v.id))
              .map((v) => (
                <NativeSelectOption key={v.id} value={v.id}>
                  {v.published_title}
                </NativeSelectOption>
              ))}
          </NativeSelect>
        )}
        {ids.map((key, n) => (
          <div key={key} className="flex items-center gap-1 py-1">
            <span className="min-w-0 flex-1 truncate">
              {options.data?.find((v) => v.id === key)?.published_title ??
                (options.data ? "已下线，请移除" : key)}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!n}
              onClick={() => reorder(n, -1)}
            >
              上移
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={n === ids.length - 1}
              onClick={() => reorder(n, 1)}
            >
              下移
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                onChange({
                  ...value,
                  related_ids: ids.filter((i) => i !== key),
                })
              }
            >
              移除
            </Button>
          </div>
        ))}
      </details>
      <p className="text-muted-foreground">{qualityNotes(value).join(" · ")}</p>
    </div>
  )
}

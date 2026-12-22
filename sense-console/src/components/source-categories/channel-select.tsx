import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import channels from "@/config/site-channels.json"

const NONE = "__none__"

/** 读者站栏目下拉：分类的默认栏目和事项的栏目都用它。`emptyLabel` 对应「不单独指定」（null）。 */
export function ChannelSelect({
  value,
  onChange,
  emptyLabel,
  ariaLabel,
  className,
  disabled,
}: {
  value: string | null
  onChange: (value: string | null) => void
  emptyLabel: string
  ariaLabel: string
  className?: string
  disabled?: boolean
}) {
  // A channel that left the reader menu stays visible only where it is already chosen.
  const options = Object.entries(channels).filter(
    ([code, row]) => row.enabled || code === value
  )
  const items: Record<string, string> = {
    [NONE]: emptyLabel,
    ...Object.fromEntries(options.map(([code, row]) => [code, row.label])),
  }
  return (
    <Select
      items={items}
      value={value ?? NONE}
      disabled={disabled}
      onValueChange={(next) => {
        if (next) onChange(next === NONE ? null : next)
      }}
    >
      <SelectTrigger size="sm" aria-label={ariaLabel} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(items).map(([code, label]) => (
          <SelectItem key={code} value={code}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

import { useState } from "react"
import { CheckIcon, ChevronDownIcon, UserCogIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import type { ChatPersonaKey } from "@/modules/chat/types"

const MAX_CUSTOM_PERSONA_CHARS = 2000

interface PersonaOption {
  key: ChatPersonaKey
  label: string
  shortLabel: string
  description: string
}

const CHAT_PERSONA_OPTIONS: readonly PersonaOption[] = [
  {
    key: "general",
    label: "通用助手（默认）",
    shortLabel: "通用助手",
    description: "自由问答、技术讨论、写作与日常对话，不主动限定选题菜单",
  },
  {
    key: "editorial",
    label: "选题与内容协作",
    shortLabel: "选题协作",
    description: "星火工厂编辑视角：梳理选题角度、列大纲、打磨标题与素材",
  },
  {
    key: "coding",
    label: "工程与代码助手",
    shortLabel: "工程代码",
    description: "专注架构设计、代码分析、排错调试与可落地的实现步骤",
  },
  {
    key: "research",
    label: "深度调研分析",
    shortLabel: "深度调研",
    description: "拆解复杂议题、交叉比对事实依据并输出结构化结论",
  },
  {
    key: "custom",
    label: "自定义角色提示词",
    shortLabel: "自定义角色",
    description: "为当前会话自定义助手身份、专业领域或回复风格",
  },
]

export interface PersonaSelectorProps {
  personaKey: ChatPersonaKey
  customPrompt: string
  onChange: (personaKey: ChatPersonaKey, customPrompt: string) => void
  disabled?: boolean
}

export function PersonaSelector({
  personaKey,
  customPrompt,
  onChange,
  disabled = false,
}: PersonaSelectorProps) {
  const [open, setOpen] = useState(false)
  const [draftCustom, setDraftCustom] = useState(customPrompt)
  const [editingCustom, setEditingCustom] = useState(personaKey === "custom")

  const current =
    CHAT_PERSONA_OPTIONS.find((item) => item.key === personaKey) ??
    CHAT_PERSONA_OPTIONS[0]

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftCustom(customPrompt)
      setEditingCustom(personaKey === "custom")
    }
    setOpen(nextOpen)
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-label="选择对话角色设定"
            className="h-7 gap-1 px-2 text-xs"
          />
        }
      >
        <UserCogIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="max-w-[96px] truncate">{current.shortLabel}</span>
        <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-80 p-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-2 py-1">
          <div className="text-xs font-medium">对话角色设定（按会话保存）</div>
          <p className="text-[11px] text-muted-foreground">
            切换助手角色定位；平台人审与防注入安全规则始终生效。
          </p>
        </div>

        <div className="mt-1 space-y-0.5" role="listbox" aria-label="预设角色列表">
          {CHAT_PERSONA_OPTIONS.map((option) => {
            const isSelected =
              option.key === "custom"
                ? editingCustom
                : !editingCustom && personaKey === option.key
            return (
              <button
                key={option.key}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  if (option.key === "custom") {
                    setEditingCustom(true)
                    return
                  }
                  setEditingCustom(false)
                  onChange(option.key, customPrompt)
                  setOpen(false)
                }}
                className={cn(
                  "flex w-full items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted",
                  isSelected && "bg-muted/70"
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium">{option.label}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {option.description}
                  </div>
                </div>
                {personaKey === option.key && (
                  <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
                )}
              </button>
            )
          })}
        </div>

        {editingCustom && (
          <div className="mt-2 space-y-2 border-t pt-2 px-1">
            <Textarea
              rows={3}
              maxLength={MAX_CUSTOM_PERSONA_CHARS}
              value={draftCustom}
              onChange={(e) => setDraftCustom(e.target.value)}
              placeholder="例如：你是资深产品经理与增长顾问，擅长用第一性原理拆解用户需求，回答控制在 300 字以内…"
              aria-label="自定义角色提示词"
              className="text-xs"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {draftCustom.trim().length}/{MAX_CUSTOM_PERSONA_CHARS}
              </span>
              <Button
                type="button"
                size="xs"
                onClick={() => {
                  const trimmed = draftCustom.trim().slice(0, MAX_CUSTOM_PERSONA_CHARS)
                  onChange(trimmed ? "custom" : "general", trimmed)
                  setOpen(false)
                }}
              >
                应用角色
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

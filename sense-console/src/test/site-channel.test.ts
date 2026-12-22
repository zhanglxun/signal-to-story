import { describe, expect, it } from "vitest"

import channels from "@/config/site-channels.json"
import type { SourceCategory } from "@/contracts/source-category"
import { categoryChannel, suggestChannel } from "@/lib/site-channel"

const category = (id: number, parentId: number | null, defaultChannel: string | null) =>
  ({ id, parentId, defaultChannel }) as SourceCategory
const categories = [category(1, null, "prompt"), category(2, 1, null), category(3, 1, "tool"), category(4, null, null), category(5, null, "flash")]

describe("site channel suggestions", () => {
  it("uses the category's default and falls back to its parent", () => {
    expect(categoryChannel(categories, 1)).toBe("prompt")
    expect(categoryChannel(categories, 2)).toBe("prompt")
    expect(categoryChannel(categories, 3)).toBe("tool")
    expect(categoryChannel(categories, 4)).toBeUndefined()
    expect(categoryChannel(categories, null)).toBeUndefined()
  })

  it("lets the item override its category", () => {
    expect(suggestChannel(categories, { category_id: 1, brief: { target_channel: "case" } })).toBe("case")
    expect(suggestChannel(categories, { category_id: 1, brief: {} })).toBe("prompt")
  })

  it("never suggests a channel that left the reader menu", () => {
    expect(channels.flash.enabled).toBe(false)
    expect(categoryChannel(categories, 5)).toBeUndefined()
    expect(suggestChannel(categories, { category_id: 1, brief: { target_channel: "flash" } })).toBe("prompt")
  })
})

import { expect, it } from "vitest"
import { arrange, ordered } from "@/services/channels"
import { mapEntry } from "@/services/supabase-site-service"
it("deduplicates promoted and hidden cards without changing publication order", () => {
  const rows = ["a", "b", "c", "d"].map((id) =>
    mapEntry({
      id,
      slug: id,
      published_revision: 1,
      published_title: id,
      published_at: "2026-12-21",
      published_meta: { channel: "unknown" },
    }),
  )
  const home = arrange(rows, [], {
    headline: ["gone", "c"],
    featured: ["b", "b", "c"],
    hidden: ["d"],
    topics: [],
  })
  expect(home.hero?.id).toBe("c")
  expect(home.hero?.channel).toBeUndefined()
  expect(home.rows.map((i) => i.id)).toEqual(["b", "a"])
  expect(ordered(["missing", "b", "a"], rows)).toEqual([rows[1], rows[0]])
})

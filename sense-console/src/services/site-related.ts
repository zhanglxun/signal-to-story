import { db, fail } from "@/services/content-service"
export async function publishedOptions(org: string, exclude: string) {
  const result: { id: string; published_title: string }[] = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await db()
      .from("content_documents")
      .select("id,published_title")
      .eq("organization_id", org)
      .neq("id", exclude)
      .not("published_at", "is", null)
      .order("published_at", { ascending: false })
      .order("id")
      .range(from, from + 499)
    fail(error)
    result.push(...(data ?? []))
    if (!data || data.length < 500) return result
  }
}

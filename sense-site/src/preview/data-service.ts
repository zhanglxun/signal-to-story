import data from "./data/site.json"

// This service is used only by the local design preview; it never reads or writes Supabase.
export const previewData = data
export const getArticle = (slug: string) => data.articles.find((item) => item.slug === slug)
export const getTopic = (slug: string) => data.topics.find((item) => item.slug === slug)
export const categoryName = (slug: string) => data.categories.find((item) => item.slug === slug)?.name ?? "内容"
export type PreviewArticle = (typeof data.articles)[number]

// Legacy drafts prefix quoted metadata lines (optionally after the H1). Limit removal to the top of the body.
const leadingAdminBlock =
  /^((?:[ \t]*\r?\n)*#[^\r\n]*\r?\n)?(?:(?:[ \t]*(?:>[ \t]*)?\r?\n)*[ \t]{0,3}>[ \t]*\*\*(?:文档状态|适用平台|信源说明)\*\*[ \t]*[:：][^\r\n]*(?:\r?\n|$))+/u

const inlineSourceMarker =
  /\[source_id[ \t]*[:：][^\]\r\n]+\](?![([])|（source_id[ \t]*[:：][^）\r\n]+）/giu

export function cleanArticleMarkdown(markdown: string) {
  return markdown.replace(leadingAdminBlock, (_block, heading: string | undefined) => heading ?? "").replace(inlineSourceMarker, "")
}

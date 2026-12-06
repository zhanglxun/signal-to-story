// Legacy drafts prefix quoted metadata lines (optionally after the H1). Limit removal to the top of the body.
const leadingAdminBlock =
  /^((?:[ \t]*\r?\n)*#[^\r\n]*\r?\n)?(?:(?:[ \t]*(?:>[ \t]*)?\r?\n)*[ \t]{0,3}>[ \t]*\*\*(?:文档状态|适用平台|信源说明)\*\*[ \t]*[:：][^\r\n]*(?:\r?\n|$))+/u

// Eat the whitespace before the marker too, so "原话 [source_id: x]。" becomes "原话。" rather than "原话 。".
const inlineSourceMarker =
  /[ \t]*\[source_id[ \t]*[:：][^\]\r\n]+\](?![([])|[ \t]*（source_id[ \t]*[:：][^）\r\n]+）/giu

export function cleanArticleMarkdown(markdown: string) {
  return markdown.replace(leadingAdminBlock, (_block, heading: string | undefined) => heading ?? "").replace(inlineSourceMarker, "")
}

const leadingTitle = /^(?:[ \t]*\r?\n)*#[ \t]+[^\r\n]*(?:\r?\n(?:[ \t]*\r?\n)*|$)/u

/** The page already renders the title as its H1, so drop a body H1 that opens the article. */
export function stripLeadingTitle(markdown: string) {
  return markdown.replace(leadingTitle, "")
}

const referencesHeading = /^#{1,6}[ \t]*(?:参考来源|参考链接|参考资料|附录[:：][ \t]*参考链接)[ \t]*$/mu

/** True when the body already ends with its own reference list. */
export function hasReferenceSection(markdown: string) {
  return referencesHeading.test(markdown)
}

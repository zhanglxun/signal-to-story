import type { Heading } from "@/lib/markdown"

/** [3] in an answer is the third h2 / h3 of the article (testing/fixtures/reader-sections.json). */
export function linkSections(answer: string, headings: Heading[]) {
  return answer
    .replaceAll("![", "[") // An answer never loads pictures.
    .replace(
      /\[(\d{1,2}(?:\s*[,，、]\s*\d{1,2})*)\](?!\()/g,
      (_all, list: string) =>
        list
          .split(/[,，、]/)
          .map((n) => {
            const heading = headings[Number(n) - 1]
            return heading ? `[${Number(n)}](#${heading.id})` : ""
          })
          .join(""),
    )
}

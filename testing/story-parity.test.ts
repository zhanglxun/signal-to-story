import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

// sense-site and sense-console may not import each other, so the story figures exist in both.
// Edit one, copy it over the other: cp sense-site/src/components/story/* sense-console/src/components/story/
const dir = (app: string) => fileURLToPath(new URL(`../${app}/src/components/story/`, import.meta.url))

it("keeps the reader site's story figures and the console preview identical", () => {
  const files = readdirSync(dir("sense-site")).sort()
  expect(readdirSync(dir("sense-console")).sort()).toEqual(files)
  for (const file of files)
    expect(readFileSync(dir("sense-console") + file, "utf8"), file).toBe(readFileSync(dir("sense-site") + file, "utf8"))
})

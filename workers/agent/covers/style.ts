/** The reader site's house style, described from its existing covers (sense-site/public/art). */
const HOUSE_STYLE = [
  "扁平化矢量风格的风景插画，层层叠叠的山脊剪影，山脊上有锯齿状的松树轮廓",
  "一轮巨大的橙红色太阳贴着山脊线，几缕细长的米白色云带，远处几只很小的黑色 V 形飞鸟",
  "前景是深色山坡，一位旅人的背影，身披橙色斗篷、背着深色背包，望向远方",
  "色块干净，层次分明，带细腻的胶片颗粒感，画面留白充足，安静而有叙事感",
].join("；")

const PALETTES = ["整体色调：暖桃色天空、梅紫色山峦、深藏蓝前景", "整体色调：青绿色天空与山峦、墨绿色层次、深藏蓝前景"]

/** The same article keeps the same palette when its cover is generated again. */
export function paletteFor(documentId: string): string {
  let sum = 0
  for (const char of documentId) sum = (sum + char.charCodeAt(0)) % 9973
  return PALETTES[sum % PALETTES.length]
}

const plain = (text: string, max: number) => text.replace(/[#>*_`[\]()|]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)

export function buildCoverPrompt(input: { documentId: string; title: string; summary: string; direction: string }): string {
  return [
    `为一篇文章画封面插画。画风必须是：${HOUSE_STYLE}。`,
    `${paletteFor(input.documentId)}。`,
    `文章主题（只用来联想画面，不要把文字画出来）：${plain(input.title, 160)}。${plain(input.summary, 400)}`,
    "在风景里加入一个与主题相关的简单意象，用剪影表现，不超过一个主体，不喧宾夺主。",
    input.direction ? `画面要求：${plain(input.direction, 200)}` : "",
    "画面中不出现任何文字、字母、数字、标志或水印。",
  ].filter(Boolean).join("\n")
}

export const COVER_NEGATIVE_PROMPT = "文字，字母，数字，水印，标志，边框，照片写实，3D 渲染，人物正脸，杂乱细节，低清晰度"
/** 10:7, the ratio of the existing covers. */
export const COVER_SIZE = "1280*896"

export const coverAlt = (title: string) => `《${title.trim().slice(0, 120)}》封面：山峦、红日与旅人的扁平插画`

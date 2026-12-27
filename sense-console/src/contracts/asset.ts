export const assetTypes = ["character", "scene", "prop", "sound", "style", "video_studio", "portrait_studio"] as const
/** Types a person may pick when registering an asset by hand; video_studio / portrait_studio are managed by studio workflows. */
export const manualAssetTypes = assetTypes.filter((t) => t !== "video_studio" && t !== "portrait_studio")
export const mediaTypes = ["image", "audio", "video", "model", "document", "other"] as const

export type AssetType = (typeof assetTypes)[number]
export type AssetMediaType = (typeof mediaTypes)[number]

export type Asset = {
  id: number
  organizationId: string
  assetType: AssetType
  category: string
  mediaType: AssetMediaType
  name: string
  cloudUrl: string | null
  thumbnailUrl: string | null
  isActive: boolean
  description: string | null
  createdBy: string
  createdAt: string
  updatedBy: string
  updatedAt: string
}

export type AssetFilters = {
  organizationId: string
  assetType?: AssetType
  /** When true (default in general Asset Library), hides system-managed portrait_studio customer photos unless explicitly filtered. */
  excludePortraitStudio?: boolean
  query?: string
  active?: boolean
  page?: number
  pageSize?: number
}

export type AssetPage = {
  assets: Asset[]
  totalCount: number
}

export type CreateAssetInput = {
  organizationId: string
  assetType: AssetType
  category: string
  mediaType: AssetMediaType
  name: string
  cloudUrl?: string
  localPath?: string
  thumbnailUrl?: string
  description?: string
  isActive: boolean
}

export type UpdateAssetInput = CreateAssetInput & {
  id: number
}

export const assetTypeLabels: Record<AssetType, string> = {
  character: "角色",
  scene: "场景",
  prop: "道具",
  sound: "音效",
  style: "风格",
  video_studio: "视频工坊",
  portrait_studio: "写真工坊",
}

export const mediaTypeLabels: Record<AssetMediaType, string> = {
  image: "图片",
  audio: "音频",
  video: "视频",
  model: "模型",
  document: "文档",
  other: "其他",
}

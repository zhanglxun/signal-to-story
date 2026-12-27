export const managedImageMimeTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const
export type ManagedImagePurpose =
  | "prompt_example"
  | "portrait_style"
  | "portrait_ref"
  | "portrait_output"
  | "portrait_sheet"
export type StoredObject = { path: string; publicUrl: string | null }

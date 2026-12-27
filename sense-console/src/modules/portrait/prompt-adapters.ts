import type { PortraitCopyModel, PortraitFrame, PortraitOrderPayload, PortraitStyle } from "./contracts"

/**
 * Formats one standalone frame prompt for copy-paste into external image tools
 * following ai-wedding-photo-skill references/model-adapters.md.
 */
export function formatFramePromptForModel(input: {
  frame: PortraitFrame
  payload: PortraitOrderPayload
  style?: PortraitStyle | null
  model: PortraitCopyModel
}): string {
  const { frame, payload, style, model } = input
  const aspectRatio = payload.aspect_ratio ?? "3:4"
  const subjects = payload.subjects ?? []
  const subjectDesc = subjects.length
    ? subjects.map((s, idx) => `参考图组${idx + 1}=${s.role}${s.note ? `(${s.note})` : ""}`).join("；")
    : "参考图中的人物主体"
  const styleTitle = style?.title ?? payload.style_title ?? "定制婚纱写真"
  const styleGuide = style?.promptText ?? ""
  const avoid = frame.negative_prompt?.trim() || style?.negativePrompt?.trim() || "五官变形、多余人物、手指畸形、塑料磨皮、拼图"

  if (model === "midjourney") {
    return [
      `wedding portrait photograph of ${subjectDesc}, strict identity preservation from reference photos`,
      `${styleTitle}`,
      `story beat: ${frame.story_beat}`,
      `action: ${frame.action}`,
      `expression: ${frame.expression_gaze}`,
      `${frame.shot_size}, ${frame.composition}, ${frame.camera_foreground}`,
      `setting: ${frame.location_prop}`,
      `natural skin texture, candid photography --ar ${aspectRatio} --stylize 180 --chaos 8 --no ${avoid}`,
    ]
      .filter(Boolean)
      .join(", ")
  }

  if (model === "jimeng" || model === "doubao") {
    const lead =
      model === "doubao"
        ? `以上传照片作为人物/宠物身份参考（${subjectDesc}），严格保留五官轮廓、眼镜、发型、年龄感、肤色与宠物花纹不变。`
        : `严格保持上传参考照中人物身份一致（${subjectDesc}），仅生成这一张独立照片，不要拼图。`
    return [
      lead,
      `风格：${styleTitle}。${styleGuide}`,
      `第 ${frame.index} 帧故事节拍：${frame.story_beat}。`,
      `动作与表情：${frame.action}；${frame.expression_gaze}。`,
      `景别构图：${frame.shot_size}，${frame.composition}，${frame.camera_foreground}。`,
      `场景道具：${frame.location_prop}。`,
      frame.prompt?.trim() ? `补充细节：${frame.prompt.trim()}` : "",
      `画幅比例 ${aspectRatio}。不要改变面部特征，避免：${avoid}。`,
    ]
      .filter(Boolean)
      .join("\n")
  }

  if (model === "gemini") {
    return [
      `Using the attached reference photos strictly as identity references (${subjectDesc}), generate ONE standalone high-resolution portrait photograph (aspect ratio ${aspectRatio}).`,
      `Style (${styleTitle}): ${styleGuide}`,
      `Frame #${frame.index} Story Beat: ${frame.story_beat}. Action: ${frame.action}. Expression & Gaze: ${frame.expression_gaze}.`,
      `Framing & Camera: ${frame.shot_size}, ${frame.composition}, ${frame.camera_foreground}. Environment: ${frame.location_prop}.`,
      frame.prompt?.trim() ? `Frame Direction: ${frame.prompt.trim()}` : "",
      `Do not alter faces, glasses, hair, or pet markings; do not generate a collage; avoid: ${avoid}.`,
    ]
      .filter(Boolean)
      .join("\n")
  }

  // OpenAI / ChatGPT Images
  return [
    `Using the uploaded reference portraits (${subjectDesc}), create one standalone wedding/portrait photograph (${aspectRatio}).`,
    `Preserve exact facial structure, age range, glasses, hairstyle, natural skin texture, and pet markings. Style: ${styleTitle}. ${styleGuide}`,
    `Story beat: ${frame.story_beat}. Action: ${frame.action}. Expression & gaze: ${frame.expression_gaze}.`,
    `Framing: ${frame.shot_size}, ${frame.composition}, ${frame.camera_foreground}. Location & props: ${frame.location_prop}.`,
    frame.prompt?.trim() ? `Direction notes: ${frame.prompt.trim()}` : "",
    `Do not generate a collage or alter identity. Avoid: ${avoid}.`,
  ]
    .filter(Boolean)
    .join("\n")
}

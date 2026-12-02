import type { RouteObject } from "react-router"

import { RouteError } from "@/components/site/states"
import { PreviewAbout, PreviewArticleDetail, PreviewExplore, PreviewHome, PreviewLayout, PreviewNotFound, PreviewTopicDetail, PreviewTopics } from "@/preview/preview"


// Two navigation levels at most: primary nav → content/topic detail routes.
export const routes: RouteObject[] = [
  {
    element: <PreviewLayout />, errorElement: <RouteError />, children: [
      { index: true, element: <PreviewHome /> },
      { path: "explore", element: <PreviewExplore /> },
      { path: "content/:slug", element: <PreviewArticleDetail /> },
      { path: "topics", element: <PreviewTopics /> },
      { path: "topics/:slug", element: <PreviewTopicDetail /> },
      { path: "about", element: <PreviewAbout /> },
      { path: "*", element: <PreviewNotFound /> },
    ],
  },
]

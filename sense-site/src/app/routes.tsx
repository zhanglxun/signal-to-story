import type { RouteObject } from "react-router"

import { SiteLayout } from "@/components/site/site-layout"
import { RouteError } from "@/components/site/states"
import { EntryPage } from "@/pages/entry-page"
import { ExplorePage } from "@/pages/explore-page"
import { HomePage } from "@/pages/home-page"
import { NotFoundPage } from "@/pages/not-found-page"
import { PreviewAbout, PreviewArticleDetail, PreviewExplore, PreviewHome, PreviewLayout, PreviewNotFound, PreviewTopicDetail, PreviewTopics } from "@/preview/preview"


// Two navigation levels at most: primary nav → content/topic detail routes.
export const routes: RouteObject[] = [
  {
    path: "preview", element: <PreviewLayout />, children: [
      { index: true, element: <PreviewHome /> },
      { path: "explore", element: <PreviewExplore /> },
      { path: "content/:slug", element: <PreviewArticleDetail /> },
      { path: "topics", element: <PreviewTopics /> },
      { path: "topics/:slug", element: <PreviewTopicDetail /> },
      { path: "about", element: <PreviewAbout /> },
      { path: "*", element: <PreviewNotFound /> },
    ],
  },
  {
    element: <SiteLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "explore", element: <ExplorePage /> },
      { path: "content/:slug", element: <EntryPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]

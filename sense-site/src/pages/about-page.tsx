import { Link } from "react-router"

import { usePageTitle } from "@/hooks/use-page-title"

export function AboutPage() {
  usePageTitle("关于我们")
  return (
    <div className="editorial-about">
      <span className="editorial-kicker">ABOUT SIGNAL TO STORY</span>
      <h1>
        把值得看见的想法，
        <br />
        变成故事。
      </h1>
      <p>
        Signal to Story 是星火工厂的读者站。我们关注 AI
        如何改变工作、创作与生活，也关注技术背后真实的人和问题。
      </p>
      <h2>从信息，到理解，再到行动。</h2>
      <p>
        我们相信好的内容应该有清楚的来源、诚实的判断和易于理解的表达。用工具拓展可能，也用人的判断守住内容的质量。
      </p>
      <Link className="editorial-button" to="/explore">
        探索内容
      </Link>
    </div>
  )
}

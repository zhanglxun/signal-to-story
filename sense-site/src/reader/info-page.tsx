import { Link } from "react-router"
import { planned, texts } from "./info-pages"

export function InfoPage({ page }: { page: string }) {
  return (
    <section className="max-w-2xl space-y-5 leading-8">
      {texts[page]?.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </section>
  )
}
export function PlannedPage({ page }: { page: string }) {
  const item = planned[page]
  return (
    <section className="max-w-2xl space-y-5 leading-8">
      <p>{item?.text}</p>
      {item && (
        <Link className="underline" to={item.to}>
          {item.link} →
        </Link>
      )}
    </section>
  )
}

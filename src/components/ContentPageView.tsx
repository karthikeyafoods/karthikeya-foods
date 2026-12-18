import type { ContentPage } from "@/content/pages";
import { isOwnerPlaceholder } from "@/content/pages";
import { DraftNotice } from "./DraftNotice";

/** Renders a site copy page. Owner placeholders are shown as clearly marked gaps, never as real text. */
export function ContentPageView({ page }: { page: ContentPage }) {
  return (
    <article className="page max-w-3xl py-12">
      {!page.approved && <DraftNotice />}
      {page.slug === "about" && !page.approved && <p className="eyebrow">Karthikeya Foods · Andhra podis and pickles</p>}
      <h1 className="text-4xl sm:text-5xl">{page.title}</h1>
      <hr className="gold-rule my-6" />
      {page.slug === "about" && !page.approved && <p className="text-lg">We started with ten podis for the meals we love. Some days it’s a spoonful of Kandi Podi over hot rice. Other days it’s a crisp dosa folded over a layer of karam. What goes on your plate?</p>}
      <div className="prose-kf text-lg">
        {page.sections.filter(section => section.list?.length || section.paragraphs?.some(text => !isOwnerPlaceholder(text))).map((section, index) => (
          <section key={index}>
            {section.heading && <h2>{section.heading}</h2>}
            {section.paragraphs?.map((text, i) =>
              isOwnerPlaceholder(text) ? null : <p key={i}>{text}</p>,
            )}
            {section.list && (
              <ul>
                {section.list.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}

import type { ContentPage } from "@/content/pages";
import { isOwnerPlaceholder } from "@/content/pages";
import { DraftNotice } from "./DraftNotice";

/** Renders a site copy page. Owner placeholders are shown as clearly marked gaps, never as real text. */
export function ContentPageView({ page }: { page: ContentPage }) {
  return (
    <article className="page max-w-3xl py-12">
      {!page.approved && <DraftNotice />}
      <h1 className="text-4xl sm:text-5xl">{page.title}</h1>
      <hr className="gold-rule my-6" />
      <div className="prose-kf text-lg">
        {page.sections.map((section, index) => (
          <section key={index}>
            {section.heading && <h2>{section.heading}</h2>}
            {section.paragraphs?.map((text, i) =>
              isOwnerPlaceholder(text) ? (
                <p key={i} className="rounded-lg border border-dashed border-gold px-4 py-3 text-base text-ink-soft">
                  <span className="font-semibold">To be written by the owner:</span> {text.replace("[OWNER]", "").trim()}
                </p>
              ) : (
                <p key={i}>{text}</p>
              ),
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

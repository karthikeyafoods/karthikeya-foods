import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { publicContent } from "@/lib/store/website";

const external = (href: string) => href.startsWith("https://");

function Go({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  return external(href) ? (
    <a href={href} className={className} rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/** The owner's announcement bar, when one is switched on. */
export async function Announcement() {
  await connection();
  const { announcement } = await publicContent(await getDb());
  if (!announcement?.text) return null;
  const body = (
    <>
      {announcement.text}
      {announcement.textTe ? (
        <span lang="te" className="ml-2">
          {announcement.textTe}
        </span>
      ) : null}
    </>
  );
  return (
    <div className="bg-burgundy px-4 py-2 text-center text-sm text-ivory" role="note">
      {announcement.href ? (
        <Go href={announcement.href} className="underline decoration-gold underline-offset-4">
          {body}
        </Go>
      ) : (
        body
      )}
    </div>
  );
}

/** Home-page banners in their date window, in the owner's order. */
export async function Banners() {
  await connection();
  const { banners } = await publicContent(await getDb());
  if (!banners.length) return null;
  return (
    <section className="page grid gap-5 py-10 md:grid-cols-2" aria-label="Highlights">
      {banners.map((banner) => (
        <article key={banner.id} className="overflow-hidden rounded-2xl border border-line bg-ivory-deep">
          {banner.imageUrl ? (
            // Owner-supplied pictures may come from any https host, so next/image's host list does not apply.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={banner.imageUrl} alt={banner.imageAlt ?? ""} className="aspect-[16/7] w-full object-cover" loading="lazy" />
          ) : null}
          <div className="p-5">
            <h2 className="text-2xl">{banner.title}</h2>
            {banner.titleTe ? (
              <p lang="te" className="text-lg text-burgundy">
                {banner.titleTe}
              </p>
            ) : null}
            {banner.text ? <p className="mt-2 text-ink-soft">{banner.text}</p> : null}
            {banner.textTe ? (
              <p lang="te" className="mt-1 text-ink-soft">
                {banner.textTe}
              </p>
            ) : null}
            {banner.href ? (
              <Go href={banner.href} className="btn btn-primary mt-4">
                {banner.ctaLabel ?? "Shop now"}
              </Go>
            ) : null}
          </div>
        </article>
      ))}
    </section>
  );
}

/** The story line: the owner's wording if set, otherwise the existing default. */
export async function StoryText({ fallback }: { fallback: string }) {
  await connection();
  const { storyText } = await publicContent(await getDb());
  return <p className="text-lg text-ink-soft">{storyText ?? fallback}</p>;
}

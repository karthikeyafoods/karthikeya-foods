import type { Metadata } from "next";
import type { ContentPage } from "@/content/pages";

/** Unapproved draft pages stay out of search engines. */
export function contentMetadata(page: ContentPage): Metadata {
  return {
    title: page.title,
    description: page.description,
    ...(page.approved ? {} : { robots: { index: false, follow: true } }),
  };
}

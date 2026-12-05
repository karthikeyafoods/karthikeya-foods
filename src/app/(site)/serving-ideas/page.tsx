import { ContentPageView } from "@/components/ContentPageView";
import { CONTENT_PAGES } from "@/content/pages";
import { contentMetadata } from "@/lib/content-metadata";

const page = CONTENT_PAGES.servingIdeas;

export const metadata = contentMetadata(page);

export default function Page() {
  return <ContentPageView page={page} />;
}

import { NotFoundView } from "@/components/NotFoundView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

/** Any unknown address. */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <NotFoundView />
      </main>
      <SiteFooter />
    </>
  );
}

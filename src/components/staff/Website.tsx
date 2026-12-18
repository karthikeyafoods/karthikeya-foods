"use client";
/**
 * Website content: announcement bar, home-page banners and the story line.
 * Everything starts empty; the screen reminds editors not to publish claims,
 * reviews or certifications that are not real and approved.
 */
import { useEffect, useState } from "react";
import { act, Field, Notice, Panel, useStaffData } from "./kit";

type Banner = { id?: string; title: string; titleTe: string | null; text: string | null; textTe: string | null; imageUrl: string | null; imageAlt: string | null; href: string | null; ctaLabel: string | null; active: boolean; startsOn: string | null; endsOn: string | null };
type Content = { announcement: { text: string | null; textTe: string | null; href: string | null; active: boolean }; banners: Banner[]; storyText: string | null };

const blankBanner = (): Banner => ({ title: "", titleTe: null, text: null, textTe: null, imageUrl: null, imageAlt: null, href: null, ctaLabel: null, active: false, startsOn: null, endsOn: null });

export function Website() {
  const state = useStaffData<{ content: Content }>("/api/admin/website");
  const [draft, setDraft] = useState<Content | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const loaded = state.data?.content;
  useEffect(() => {
    // Take a copy of the saved content once it arrives; editing works on the copy.
    if (loaded) setDraft((current) => current ?? structuredClone(loaded)); // eslint-disable-line react-hooks/set-state-in-effect
  }, [loaded]);

  if (!draft) return <p className="text-ink-soft">{state.error ?? "Loading…"}</p>;
  const setBanner = (index: number, change: Partial<Banner>) => setDraft({ ...draft, banners: draft.banners.map((banner, at) => (at === index ? { ...banner, ...change } : banner)) });
  const move = (index: number, by: number) => {
    const banners = [...draft.banners];
    const [item] = banners.splice(index, 1);
    banners.splice(index + by, 0, item);
    setDraft({ ...draft, banners });
  };
  const value = (text: string | null) => text ?? "";
  const nullable = (text: string) => (text.trim() ? text : null);

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-3xl">Website</h1>
        <p className="mt-1 max-w-3xl text-ink-soft">The announcement bar, home-page banners and the short story line. The logo, colours and product pages are not changed here.</p>
      </div>
      <Notice>Publish only what is true and approved: no health claims, awards, certifications, ratings or customer reviews unless you hold them. Offers shown here should match a live offer under Offers and coupons.</Notice>

      <Panel title="Announcement bar">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Text (English)">
            <input className="field" maxLength={160} value={value(draft.announcement.text)} onChange={(event) => setDraft({ ...draft, announcement: { ...draft.announcement, text: nullable(event.target.value) } })} />
          </Field>
          <Field label="Text (Telugu, optional)">
            <input className="field" lang="te" maxLength={160} value={value(draft.announcement.textTe)} onChange={(event) => setDraft({ ...draft, announcement: { ...draft.announcement, textTe: nullable(event.target.value) } })} />
          </Field>
          <Field label="Link (optional)" hint="A page here such as /shop, or an https:// address.">
            <input className="field" value={value(draft.announcement.href)} onChange={(event) => setDraft({ ...draft, announcement: { ...draft.announcement, href: nullable(event.target.value) } })} />
          </Field>
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" checked={draft.announcement.active} onChange={(event) => setDraft({ ...draft, announcement: { ...draft.announcement, active: event.target.checked } })} />
            Show on the website
          </label>
        </div>
      </Panel>

      <Panel title={`Home-page banners (${draft.banners.length} of 6)`}>
        {draft.banners.length === 0 ? <p className="text-sm text-ink-soft">No banners. The home page shows the logo and the range as usual.</p> : null}
        <ol className="grid gap-4">
          {draft.banners.map((banner, index) => (
            <li key={banner.id ?? `new-${index}`} className="rounded-xl border border-line bg-white/60 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <strong>Banner {index + 1}</strong>
                <span className="flex gap-2">
                  <button type="button" className="underline disabled:opacity-40" disabled={index === 0} onClick={() => move(index, -1)}>
                    Move up
                  </button>
                  <button type="button" className="underline disabled:opacity-40" disabled={index === draft.banners.length - 1} onClick={() => move(index, 1)}>
                    Move down
                  </button>
                  <button
                    type="button"
                    className="text-burgundy underline"
                    onClick={() => {
                      if (window.confirm(`Remove banner ${index + 1}? It goes when you save.`)) setDraft({ ...draft, banners: draft.banners.filter((_, at) => at !== index) });
                    }}
                  >
                    Remove
                  </button>
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Title">
                  <input className="field" maxLength={90} required value={banner.title} onChange={(event) => setBanner(index, { title: event.target.value })} />
                </Field>
                <Field label="Title (Telugu, optional)">
                  <input className="field" lang="te" maxLength={90} value={value(banner.titleTe)} onChange={(event) => setBanner(index, { titleTe: nullable(event.target.value) })} />
                </Field>
                <Field label="Text (optional)">
                  <input className="field" maxLength={240} value={value(banner.text)} onChange={(event) => setBanner(index, { text: nullable(event.target.value) })} />
                </Field>
                <Field label="Text (Telugu, optional)">
                  <input className="field" lang="te" maxLength={240} value={value(banner.textTe)} onChange={(event) => setBanner(index, { textTe: nullable(event.target.value) })} />
                </Field>
                <Field label="Picture (optional)" hint="A file on this site such as /images/podi.jpg, or an https:// address.">
                  <input className="field" value={value(banner.imageUrl)} onChange={(event) => setBanner(index, { imageUrl: nullable(event.target.value) })} />
                </Field>
                <Field label="Picture description" hint="Needed with a picture, for screen readers.">
                  <input className="field" maxLength={160} value={value(banner.imageAlt)} onChange={(event) => setBanner(index, { imageAlt: nullable(event.target.value) })} />
                </Field>
                <Field label="Button link (optional)">
                  <input className="field" value={value(banner.href)} onChange={(event) => setBanner(index, { href: nullable(event.target.value) })} placeholder="/shop/podis" />
                </Field>
                <Field label="Button text">
                  <input className="field" maxLength={30} value={value(banner.ctaLabel)} onChange={(event) => setBanner(index, { ctaLabel: nullable(event.target.value) })} placeholder="Shop now" />
                </Field>
                <Field label="Show from (optional)">
                  <input type="date" className="field" value={value(banner.startsOn)} onChange={(event) => setBanner(index, { startsOn: nullable(event.target.value) })} />
                </Field>
                <Field label="Show until (optional)">
                  <input type="date" className="field" value={value(banner.endsOn)} onChange={(event) => setBanner(index, { endsOn: nullable(event.target.value) })} />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={banner.active} onChange={(event) => setBanner(index, { active: event.target.checked })} />
                  Show on the website
                </label>
              </div>
            </li>
          ))}
        </ol>
        {draft.banners.length < 6 ? (
          <button type="button" className="btn btn-secondary mt-3 !py-2" onClick={() => setDraft({ ...draft, banners: [...draft.banners, blankBanner()] })}>
            Add a banner
          </button>
        ) : null}
      </Panel>

      <Panel title="Story line on the home page">
        <Field label="Text (optional)" hint="Leave empty to keep the current wording.">
          <textarea className="field" rows={2} maxLength={400} value={value(draft.storyText)} onChange={(event) => setDraft({ ...draft, storyText: nullable(event.target.value) })} />
        </Field>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            setNotice(null);
            const result = await act("/api/admin/website", draft);
            setSaving(false);
            if (result.ok) {
              setDraft(structuredClone((result.data as { content: Content }).content));
              setNotice({ tone: "ok", text: "Saved. The website shows it on the next page load." });
              state.reload();
            } else setNotice({ tone: "error", text: result.message ?? "Could not save." });
          }}
        >
          {saving ? "Saving…" : "Save website content"}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => loaded && setDraft(structuredClone(loaded))}>
          Discard changes
        </button>
        {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      </div>
    </div>
  );
}

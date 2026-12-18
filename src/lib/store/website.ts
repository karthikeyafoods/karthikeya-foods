/**
 * Website content the owner manages without a code change: an announcement
 * bar, home-page banners and the short "our story" line. Everything starts
 * empty: no text, offer, claim or review is made up here. Changes are
 * audited with before and after.
 */
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { audit } from "../audit";
import type { Actor } from "../catalogue-store";
import type { Db } from "../db";
import { appSettings } from "../db/schema";
import { fail, type Exec, type Failure } from "./common";

const KEY = "website.content";
const MAX_BANNERS = 6;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type Banner = {
  id: string;
  title: string;
  titleTe: string | null;
  text: string | null;
  textTe: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  href: string | null;
  ctaLabel: string | null;
  active: boolean;
  startsOn: string | null;
  endsOn: string | null;
};
export type SiteContent = {
  announcement: { text: string | null; textTe: string | null; href: string | null; active: boolean };
  banners: Banner[];
  storyText: string | null;
};

export const EMPTY_CONTENT: SiteContent = { announcement: { text: null, textTe: null, href: null, active: false }, banners: [], storyText: null };

const clean = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().replace(/\s+/g, " ").slice(0, max) : null);

/** Internal paths ("/shop") or https links only; no javascript:, data: or protocol-relative URLs. */
function cleanLink(value: unknown): string | null | false {
  const text = clean(value, 300);
  if (!text) return null;
  if (/^\/(?!\/)[A-Za-z0-9\-._~/?=&%#]*$/.test(text)) return text;
  try {
    const url = new URL(text);
    return url.protocol === "https:" ? url.toString() : false;
  } catch {
    return false;
  }
}

export async function readContent(db: Pick<Exec, "select">): Promise<SiteContent> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  const value = row?.value as Partial<SiteContent> | undefined;
  return { ...EMPTY_CONTENT, ...(value ?? {}), announcement: { ...EMPTY_CONTENT.announcement, ...(value?.announcement ?? {}) }, banners: value?.banners ?? [] };
}

/** What the public site shows today (IST): the active announcement and banners in their date window. */
export async function publicContent(db: Pick<Exec, "select">, now = new Date()) {
  const content = await readContent(db);
  const today = now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return {
    announcement: content.announcement.active && content.announcement.text ? content.announcement : null,
    banners: content.banners.filter((banner) => banner.active && (!banner.startsOn || banner.startsOn <= today) && (!banner.endsOn || banner.endsOn >= today)),
    storyText: content.storyText,
  };
}

/** Replace the whole content block after checking every field. */
export async function saveContent(db: Db, actor: Actor, input: unknown): Promise<{ ok: true; content: SiteContent } | Failure> {
  const body = (input ?? {}) as { announcement?: Record<string, unknown>; banners?: unknown; storyText?: unknown };
  const announcement = body.announcement ?? {};
  const announcementHref = cleanLink(announcement.href);
  if (announcementHref === false) return fail(400, "invalid_fields", "Announcement link: a page on this site (starting with /) or an https:// address.");
  const next: SiteContent = {
    announcement: { text: clean(announcement.text, 160), textTe: clean(announcement.textTe, 160), href: announcementHref, active: announcement.active === true },
    banners: [],
    storyText: clean(body.storyText, 400),
  };
  if (next.announcement.active && !next.announcement.text) return fail(400, "invalid_fields", "An announcement that is switched on needs its text.");
  if (body.banners !== undefined && !Array.isArray(body.banners)) return fail(400, "invalid_fields", "banners must be a list.");
  const banners = (body.banners ?? []) as Array<Record<string, unknown>>;
  if (banners.length > MAX_BANNERS) return fail(400, "invalid_fields", `At most ${MAX_BANNERS} banners.`);
  for (const [index, raw] of banners.entries()) {
    const where = `Banner ${index + 1}`;
    const title = clean(raw.title, 90);
    if (!title) return fail(400, "invalid_fields", `${where}: a title is needed.`);
    const href = cleanLink(raw.href);
    const imageUrl = cleanLink(raw.imageUrl);
    if (href === false) return fail(400, "invalid_fields", `${where}: the link must be a page on this site or an https:// address.`);
    if (imageUrl === false) return fail(400, "invalid_fields", `${where}: the picture must be a file on this site (starting with /) or an https:// address.`);
    const imageAlt = clean(raw.imageAlt, 160);
    if (imageUrl && !imageAlt) return fail(400, "invalid_fields", `${where}: describe the picture for people who cannot see it.`);
    const startsOn = typeof raw.startsOn === "string" && DATE_RE.test(raw.startsOn) ? raw.startsOn : null;
    const endsOn = typeof raw.endsOn === "string" && DATE_RE.test(raw.endsOn) ? raw.endsOn : null;
    if (startsOn && endsOn && endsOn < startsOn) return fail(400, "invalid_fields", `${where}: the end date is before the start date.`);
    next.banners.push({
      id: typeof raw.id === "string" && /^[a-f0-9-]{36}$/.test(raw.id) ? raw.id : randomUUID(),
      title,
      titleTe: clean(raw.titleTe, 90),
      text: clean(raw.text, 240),
      textTe: clean(raw.textTe, 240),
      imageUrl,
      imageAlt,
      href,
      ctaLabel: href ? (clean(raw.ctaLabel, 30) ?? "Shop now") : null,
      active: raw.active === true,
      startsOn,
      endsOn,
    });
  }
  const before = await readContent(db);
  await db.transaction(async (tx) => {
    await tx
      .insert(appSettings)
      .values({ key: KEY, value: next, updatedBy: actor.id })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: next, updatedBy: actor.id, updatedAt: new Date() } });
    await audit(tx, { actor, action: "website.content_changed", entityType: "setting", entityId: KEY, before, after: next });
  });
  return { ok: true, content: next };
}

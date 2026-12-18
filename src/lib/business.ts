/** Registered business facts supplied by the owner. Change here only on the owner's instruction. */
export const FSSAI_LICENCE_NUMBER = "20126051000616";

/** Shelf life the owner set for the podis (Dec 2026): 6 months from packing. */
export const PODI_SHELF_LIFE_DAYS = 180;

/** Default podi storage line (owner asked for it, Dec 2026). Must match the printed pack. */
export const PODI_STORAGE =
  "Store in a cool, dry place away from direct sunlight. After opening, close the pouch tightly and use a dry spoon.";

/** "6 months" for whole 30-day months, otherwise days. */
export function shelfLifeText(days: number): string {
  if (days % 30 === 0) {
    const months = days / 30;
    return `${months} month${months === 1 ? "" : "s"}`;
  }
  return `${days} day${days === 1 ? "" : "s"}`;
}

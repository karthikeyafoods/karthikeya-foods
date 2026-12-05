"use client";
/**
 * The basket lives in this browser only (localStorage): SKUs and quantities,
 * plus the name for display. Prices and stock always come from the server quote.
 */
import { useSyncExternalStore } from "react";

export type BasketItem = { sku: string; quantity: number; name: string; slug: string };

const KEY = "kf-basket";
const EVENT = "kf-basket-change";
const MAX_QUANTITY = 20;

function readRaw(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function parse(raw: string): BasketItem[] {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item): item is BasketItem =>
        item && typeof item.sku === "string" && Number.isInteger(item.quantity) && item.quantity > 0 && typeof item.name === "string" && typeof item.slug === "string",
    );
  } catch {
    return [];
  }
}

export function readBasket(): BasketItem[] {
  return parse(readRaw());
}

function write(items: BasketItem[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items.filter((item) => item.quantity > 0)));
  } catch {
    // Private mode or storage full: the basket just won't persist.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function addToBasket(item: Omit<BasketItem, "quantity">, quantity: number): void {
  const items = readBasket();
  const existing = items.find((entry) => entry.sku === item.sku);
  if (existing) existing.quantity = Math.min(MAX_QUANTITY, existing.quantity + quantity);
  else items.push({ ...item, quantity: Math.min(MAX_QUANTITY, quantity) });
  write(items);
}

export function setQuantity(sku: string, quantity: number): void {
  write(readBasket().map((item) => (item.sku === sku ? { ...item, quantity: Math.max(0, Math.min(MAX_QUANTITY, quantity)) } : item)));
}

export function removeFromBasket(sku: string): void {
  write(readBasket().filter((item) => item.sku !== sku));
}

export function clearBasket(): void {
  write([]);
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

let cachedRaw = "";
let cachedItems: BasketItem[] = [];
function snapshot(): BasketItem[] {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedItems = parse(raw);
  }
  return cachedItems;
}
const EMPTY: BasketItem[] = [];

/** Live basket for client components. Empty during server rendering. */
export function useBasket(): BasketItem[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

// ---------------------------------------------------------------- order tokens and checkout keys

export function saveOrderToken(reference: string, token: string): void {
  try {
    window.localStorage.setItem(`kf-order:${reference}`, token);
  } catch {}
}

export function orderTokenFor(reference: string): string | null {
  try {
    return window.localStorage.getItem(`kf-order:${reference}`);
  } catch {
    return null;
  }
}

/** JSON fetch that returns the parsed body and status, never throws on HTTP errors. */
export async function api<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; data: T & { ok?: boolean; error?: { code: string; message: string; details?: Record<string, unknown> } } }> {
  try {
    const response = await fetch(path, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({}))) as never;
    return { status: response.status, data };
  } catch {
    return { status: 0, data: { error: { code: "offline", message: "We could not reach the shop. Check your connection and try again." } } as never };
  }
}

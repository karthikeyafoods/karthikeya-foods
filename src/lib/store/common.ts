/** Small pieces shared by the store services. */
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Db } from "../db";
import { env } from "../env";

/** A database handle or an open transaction; both have the same query API. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Exec = Db | Tx;

export type Failure = { ok: false; status: number; code: string; message: string; details?: unknown };
export const fail = (status: number, code: string, message: string, details?: unknown): Failure => ({
  ok: false,
  status,
  code,
  message,
  ...(details === undefined ? {} : { details }),
});

/** Thrown inside a transaction to roll it back and return a failure. */
export class Abort extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
  }
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/** The business date in India (YYYY-MM-DD). Best-before and ledger dates use it. */
/**
 * A real calendar date written YYYY-MM-DD (e.g. 2027-02-31 is refused).
 * Checking the shape alone lets impossible dates reach the database, which rejects them with an error.
 */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, day));
  return year >= 1900 && at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

/** Packed-on cannot be in the future, and best-before must come after it. Null when the dates make sense. */
export function lotDateProblem(packedOn: string | null, bestBefore: string, today: string): string | null {
  if (packedOn && packedOn > today) return "The packed-on (manufacturing) date cannot be in the future.";
  if (packedOn && bestBefore <= packedOn) return "The best-before date must be after the packed-on date.";
  return null;
}

export function istDate(at: Date | number = Date.now()): string {
  return new Date(Number(at) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** JSON with sorted keys, so equal payloads hash equally. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function hashOf(value: unknown, length = 64): string {
  return createHash("sha256").update(canonical(value)).digest("hex").slice(0, length);
}

export function hmac(purpose: string, value: string): string {
  return createHmac("sha256", env().authSecret).update(`${purpose}:${value}`).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

/** Indian mobile numbers, stored as +91 and ten digits. */
export function normalisePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s()-]/g, "").replace(/^\+?91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

export function isPin(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{5}$/.test(value);
}

const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Customer-facing order number, e.g. KF-7K2M9QX. Hard to guess, easy to read out. */
export function newOrderReference(): string {
  let out = "KF-";
  for (let i = 0; i < 7; i += 1) out += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return out;
}

export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    if ((current as { code?: unknown }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

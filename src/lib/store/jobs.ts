/**
 * Background work that must not be lost (sign-off: retryable jobs and an
 * outbox). Jobs are rows written in the same transaction as the change that
 * needs them, so a confirmation email is queued if and only if the order is
 * paid. A worker (`/api/cron/tick`) claims due rows; a failure backs off and
 * retries, up to `maxAttempts`.
 *
 * Messages go through a Notifier. Email goes through Resend when
 * RESEND_API_KEY and EMAIL_FROM are set. Without them, and for SMS (no SMS
 * provider yet), the log notifier records each message in `notifications` and,
 * in development, prints it to the server console.
 */
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "../auth/crypto";
import type { Db } from "../db";
import { jobs, notifications, staffUsers } from "../db/schema";
import { env } from "../env";
import type { Exec } from "./common";
import { resendNotifier } from "./email";

export type Message = {
  channel: "email" | "sms";
  destination: string;
  template: string;
  orderId: string | null;
  /** Safe to store and show to support staff. Never a code. */
  summary: string;
  /** One-time code, if any. Kept encrypted in the queue, never stored after sending. */
  code?: string;
};

/** `context.key` is stable across retries of the same job, for provider idempotency. */
export type Notifier = { name: string; send(message: Message, context?: { key: string }): Promise<void> };

const logNotifier: Notifier = {
  name: "log",
  async send(message) {
    if (env().appEnv === "development") {
      console.info(`[notify] ${message.channel} to ${message.destination}: ${message.summary}${message.code ? ` (code ${message.code})` : ""}`);
    }
  },
};

/** Email through Resend if configured; SMS and unconfigured email are only recorded. */
function notifierFromEnv(): Notifier {
  const settings = env().email;
  if (!settings) return logNotifier;
  const email = resendNotifier(settings);
  return {
    name: "resend",
    send: (message, context) => (message.channel === "email" ? email.send(message, context) : logNotifier.send(message, context)),
  };
}

let override: Notifier | null = null;

/** Which provider a message on this channel goes through. */
function providerFor(active: Notifier, message: Message): string {
  return active.name === "resend" && message.channel !== "email" ? "log" : active.name;
}

/** Tests plug in a fake here; null goes back to the configured provider. */
export function setNotifier(next: Notifier | null): void {
  override = next;
}

export async function enqueue(
  tx: Exec,
  kind: string,
  payload: Record<string, unknown>,
  options: { dedupeKey?: string; runAt?: Date } = {},
): Promise<void> {
  await tx
    .insert(jobs)
    .values({ kind, payload, dedupeKey: options.dedupeKey ?? null, runAt: options.runAt ?? new Date() })
    .onConflictDoNothing({ target: jobs.dedupeKey });
}

/** `now` is when the message is due: the caller's clock, so tests with a fixed clock see it as due. */
export async function queueMessage(tx: Exec, message: Message, dedupeKey?: string, now = new Date()): Promise<void> {
  const { code, ...rest } = message;
  await enqueue(tx, "notify", { ...rest, ...(code ? { codeEnc: encryptSecret(code, env().authSecret) } : {}) }, { dedupeKey, runAt: now });
}

/** Tell every active owner account (order needs review, duplicate payment, …). */
export async function alertOwners(tx: Exec, orderId: string | null, summary: string, dedupeKey: string, now = new Date()): Promise<void> {
  const owners = await tx
    .select({ email: staffUsers.email })
    .from(staffUsers)
    .where(and(eq(staffUsers.role, "owner"), sql`${staffUsers.disabledAt} is null`));
  for (const owner of owners) {
    await queueMessage(tx, { channel: "email", destination: owner.email, template: "owner_alert", orderId, summary }, `${dedupeKey}:${owner.email}`, now);
  }
}

type Handler = (db: Db, payload: Record<string, unknown>, job: { id: number }) => Promise<void>;

const handlers: Record<string, Handler> = {
  async notify(db, payload, job) {
    const message = payload as unknown as Message & { codeEnc?: string };
    const code = message.codeEnc ? decryptSecret(message.codeEnc, env().authSecret) : undefined;
    const notifier = override ?? notifierFromEnv();
    const { codeEnc: _sealed, ...plain } = message;
    void _sealed;
    await notifier.send({ ...plain, code }, { key: `kf-job-${job.id}` });
    await db.insert(notifications).values({
      channel: message.channel,
      destination: message.destination,
      template: message.template,
      orderId: message.orderId,
      summary: message.summary,
      provider: providerFor(notifier, message),
    });
  },
};

export function registerJob(kind: string, handler: Handler): void {
  handlers[kind] = handler;
}

/** Claim and run due jobs. Returns how many ran and how many failed this round. */
export async function runDueJobs(db: Db, now = new Date(), limit = 25): Promise<{ ran: number; failed: number }> {
  const due = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.status, "queued"), lte(jobs.runAt, now)))
    .orderBy(asc(jobs.runAt), asc(jobs.id))
    .limit(limit);
  if (due.length === 0) return { ran: 0, failed: 0 };
  // The status check in this update means two workers never claim the same job.
  const claimed = await db
    .update(jobs)
    .set({ status: "running", attempts: sql`${jobs.attempts} + 1` })
    .where(and(inArray(jobs.id, due.map((row) => row.id)), eq(jobs.status, "queued")))
    .returning();
  let failed = 0;
  for (const job of claimed) {
    try {
      const handler = handlers[job.kind];
      if (!handler) throw new Error(`No handler for job kind ${job.kind}.`);
      await handler(db, job.payload as Record<string, unknown>, { id: job.id });
      await db.update(jobs).set({ status: "done", finishedAt: new Date(), lastError: null }).where(eq(jobs.id, job.id));
    } catch (error) {
      failed += 1;
      const giveUp = job.attempts >= job.maxAttempts;
      const backoffMs = Math.min(60, 2 ** job.attempts) * 60_000;
      await db
        .update(jobs)
        .set({
          status: giveUp ? "failed" : "queued",
          runAt: new Date(now.getTime() + backoffMs),
          lastError: error instanceof Error ? error.message.slice(0, 500) : String(error),
          finishedAt: giveUp ? new Date() : null,
        })
        .where(eq(jobs.id, job.id));
    }
  }
  return { ran: claimed.length, failed };
}

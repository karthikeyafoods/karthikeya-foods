/** Email through Resend. No real email is sent: fetch is replaced. All data is TEST DATA. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { jobs, notifications } from "@/lib/db/schema";
import { parseEnv } from "@/lib/env";
import { renderEmail, resendNotifier } from "@/lib/store/email";
import { queueMessage, runDueJobs, setNotifier, type Message } from "@/lib/store/jobs";
import { freshDb } from "./helpers";

const SETTINGS = { resendApiKey: "re_TEST_key", from: "Karthikeya Foods <orders@example.test>", replyTo: null };
const base = { APP_ENV: "staging", DATABASE_URL: "postgres://db/stage", AUTH_SECRET: "x".repeat(48), SITE_URL: "https://staging.example.test" };

type Call = { url: string; init: RequestInit };
function fakeFetch(status = 200) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(status === 200 ? '{"id":"TEST"}' : '{"message":"TEST refusal"}', { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

describe("settings", () => {
  it("needs both the key and the sender, with a Resend key and a real address", () => {
    expect(parseEnv(base).email).toBeNull();
    expect(parseEnv({ ...base, RESEND_API_KEY: "re_abc", EMAIL_FROM: "Karthikeya Foods <orders@example.test>" }).email).toEqual({
      resendApiKey: "re_abc",
      from: "Karthikeya Foods <orders@example.test>",
      replyTo: null,
    });
    expect(() => parseEnv({ ...base, RESEND_API_KEY: "re_abc" })).toThrow(/both/);
    expect(() => parseEnv({ ...base, EMAIL_FROM: "orders@example.test" })).toThrow(/both/);
    expect(() => parseEnv({ ...base, RESEND_API_KEY: "sk_abc", EMAIL_FROM: "orders@example.test" })).toThrow(/re_/);
    expect(() => parseEnv({ ...base, RESEND_API_KEY: "re_abc", EMAIL_FROM: "Karthikeya Foods" })).toThrow(/EMAIL_FROM/);
  });
});

describe("what the emails say", () => {
  const code: Message = { channel: "email", destination: "buyer@example.test", template: "sign_in_code", orderId: null, summary: "Sign-in code.", code: "123456" };

  it("puts a one-time code in the subject and body, with its expiry", () => {
    const email = renderEmail(code, "https://staging.example.test");
    expect(email.subject).toBe("123456 is your Karthikeya Foods sign-in code");
    expect(email.text).toContain("expires in 10 minutes");
    expect(email.html).toContain("<strong");
  });

  it("links order emails to tracking and escapes text in HTML", () => {
    const email = renderEmail(
      { channel: "email", destination: "buyer@example.test", template: "order_dispatched", orderId: null, summary: "Order KF-TEST1 dispatched with <TEST> Couriers, tracking T1." },
      "https://staging.example.test",
    );
    expect(email.subject).toBe("Order KF-TEST1 dispatched");
    expect(email.text).toContain("https://staging.example.test/track");
    expect(email.html).toContain("&lt;TEST&gt;");
    expect(email.html).not.toContain("<TEST>");
  });
});

describe("sending through Resend", () => {
  it("posts the email with the key, sender and an idempotency key", async () => {
    const { calls, fetcher } = fakeFetch();
    await resendNotifier({ ...SETTINGS, replyTo: "help@example.test" }, fetcher).send(
      { channel: "email", destination: "buyer@example.test", template: "refund_completed", orderId: null, summary: "Refund of ₹94.50 on order KF-TEST1 sent." },
      { key: "kf-job-7" },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_TEST_key");
    expect(headers["idempotency-key"]).toBe("kf-job-7");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      from: SETTINGS.from,
      to: ["buyer@example.test"],
      subject: "Your refund is on its way",
      reply_to: "help@example.test",
    });
  });

  it("throws when Resend refuses, and never sends SMS", async () => {
    const { fetcher } = fakeFetch(422);
    const notifier = resendNotifier(SETTINGS, fetcher);
    await expect(notifier.send({ channel: "email", destination: "x@example.test", template: "owner_alert", orderId: null, summary: "TEST" })).rejects.toThrow(/422/);
    await expect(notifier.send({ channel: "sms", destination: "9876543210", template: "track_code", orderId: null, summary: "TEST" })).rejects.toThrow(/email only/);
  });
});

describe("through the job queue", () => {
  let handle: Awaited<ReturnType<typeof freshDb>>;
  beforeAll(async () => {
    handle = await freshDb();
  });
  afterEach(() => setNotifier(null));
  afterAll(() => handle.close());

  it("retries a refused email with the same key, and records it without the code", async () => {
    const now = new Date("2026-12-05T06:00:00Z");
    await queueMessage(handle.db, { channel: "email", destination: "buyer@example.test", template: "sign_in_code", orderId: null, summary: "Sign-in code.", code: "654321" }, "TEST-email-1", now);

    const refused = fakeFetch(503);
    setNotifier(resendNotifier(SETTINGS, refused.fetcher));
    expect(await runDueJobs(handle.db, now)).toEqual({ ran: 1, failed: 1 });
    const [job] = await handle.db.select().from(jobs).where(eq(jobs.dedupeKey, "TEST-email-1"));
    expect(job).toMatchObject({ status: "queued", attempts: 1 });
    expect(job.lastError).toMatch(/503/);
    expect(await handle.db.select().from(notifications)).toHaveLength(0);

    const accepted = fakeFetch();
    setNotifier(resendNotifier(SETTINGS, accepted.fetcher));
    expect(await runDueJobs(handle.db, job.runAt)).toEqual({ ran: 1, failed: 0 });
    const key = (call: Call) => (call.init.headers as Record<string, string>)["idempotency-key"];
    expect(key(accepted.calls[0])).toBe(key(refused.calls[0]));
    expect(JSON.parse(String(accepted.calls[0].init.body)).subject).toContain("654321");

    const [sent] = await handle.db.select().from(notifications);
    expect(sent).toMatchObject({ provider: "resend", destination: "buyer@example.test", template: "sign_in_code" });
    expect(JSON.stringify(sent)).not.toContain("654321");
  });
});

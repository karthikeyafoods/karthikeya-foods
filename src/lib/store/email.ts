/**
 * Email through Resend (https://resend.com). The free plan covers about
 * 3,000 emails a month, 100 a day. Messages are rendered here from the queued
 * template and summary; one-time codes are only ever in the email itself.
 */
import { env } from "../env";
import type { Message, Notifier } from "./jobs";

const CODE_MINUTES = 10;

export type RenderedEmail = { subject: string; text: string; html: string };

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** Subject, plain text and HTML for a queued message. */
export function renderEmail(message: Message, siteUrl = env().siteUrl): RenderedEmail {
  const track = `${siteUrl}/track`;
  let subject: string;
  let lines: string[];
  let link: { href: string; label: string } | null = null;
  switch (message.template) {
    case "sign_in_code":
      subject = `${message.code} is your Karthikeya Foods sign-in code`;
      lines = [`Your sign-in code is ${message.code}.`, `It works once and expires in ${CODE_MINUTES} minutes.`, "If you did not ask for it, you can ignore this email."];
      break;
    case "track_code":
      subject = `${message.code} is your order tracking code`;
      lines = [message.summary, `Your code is ${message.code}. It works once and expires in ${CODE_MINUTES} minutes.`, "If you did not ask for it, you can ignore this email."];
      break;
    case "order_confirmed":
      subject = message.summary.replace(/\.$/, "");
      lines = [message.summary, "Thank you for your order. We will email you again when it is on its way."];
      link = { href: track, label: "Track your order" };
      break;
    case "order_dispatched":
      subject = message.summary.replace(/\.$/, "").replace(/ with .*$/, "");
      lines = [message.summary, "It is on its way."];
      link = { href: track, label: "Track your order" };
      break;
    case "refund_completed":
      subject = "Your refund is on its way";
      lines = [message.summary, "Banks usually take a few working days to show it."];
      break;
    case "owner_alert":
      subject = `Action needed: ${message.summary.slice(0, 80)}`;
      lines = [message.summary];
      link = { href: `${siteUrl}/staff/orders`, label: "Open the staff app" };
      break;
    default:
      subject = message.summary.slice(0, 80);
      lines = [message.summary];
  }
  const footer = "Karthikeya Foods";
  const text = [...lines, ...(link ? ["", `${link.label}: ${link.href}`] : []), "", footer].join("\n");
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#2b1d14;max-width:520px">',
    ...lines.map((line) =>
      message.code && line.includes(message.code)
        ? `<p>${escapeHtml(line).replace(escapeHtml(message.code), `<strong style="font-size:24px;letter-spacing:4px">${escapeHtml(message.code)}</strong>`)}</p>`
        : `<p>${escapeHtml(line)}</p>`,
    ),
    link ? `<p><a href="${escapeHtml(link.href)}" style="color:#7a1f2b">${escapeHtml(link.label)}</a></p>` : "",
    `<p style="color:#7a6a5d;font-size:13px">${footer}</p>`,
    "</div>",
  ].join("");
  return { subject, text, html };
}

/** Sends email through Resend. Throws on failure so the job retries with backoff. */
export function resendNotifier(settings: { resendApiKey: string; from: string; replyTo: string | null }, fetcher: typeof fetch = fetch): Notifier {
  return {
    name: "resend",
    async send(message, context) {
      if (message.channel !== "email") throw new Error("Resend sends email only.");
      const { subject, text, html } = renderEmail(message);
      const response = await fetcher("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${settings.resendApiKey}`,
          "content-type": "application/json",
          // The same job retried never sends the email twice.
          ...(context?.key ? { "idempotency-key": context.key } : {}),
        },
        body: JSON.stringify({ from: settings.from, to: [message.destination], subject, text, html, ...(settings.replyTo ? { reply_to: settings.replyTo } : {}) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`Resend refused the email (${response.status}): ${detail.slice(0, 200)}`);
      }
    },
  };
}

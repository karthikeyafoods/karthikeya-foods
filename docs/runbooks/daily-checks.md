# Runbook: daily checks and reconciliation

**Who:** finance (reconciliation) and the owner or fulfilment lead (orders and stock).
**When:** every working day, ideally in the morning before packing.

## 1. Is the service healthy? (2 minutes)

Open `https://<site>/api/health`, or look at the uptime monitor.

| You see | Meaning | Do |
|---|---|---|
| `"status":"ok"` | All good | Carry on |
| `"status":"attention"` | Something needs a person | Ask the developer for the detailed view (needs the scheduler secret), or use the steps below |
| `"status":"down"` or no reply | The site or database is not working | Call the developer (support contact in [../handover.md](../handover.md)) |

The detailed view lists problems in plain words, for example "2 job(s) overdue: is the scheduler calling /api/cron/tick every minute?".

## 2. Orders (fulfilment, 5 minutes)

**Staff → Today**, **Order queues**:

- **Payment review:** payments that arrived after the stock hold lapsed. The owner keeps the order if stock allows, or refunds it.
- **Awaiting payment:** if a customer says they paid, ask them to press **Check payment status** on their order page. Its stock hold is also checked with Razorpay before it is released.
- **To pack:** pack in the order the packing plan gives (earliest best-before first).

**Stock to look at:** lots that are held, or near their best-before date.

## 3. Reconcile the money (finance, 10–15 minutes)

**Staff → Finance → Payouts and bank**:

1. **Record yesterday's Razorpay settlements.** From the Razorpay settlement report, enter each settlement's reference, date, amount, and its lines (`capture, pay_…, 199` / `refund, rfnd_…, 94.50` / `fee, pay_…, 4`). The lines must add up to the amount.
2. **Enter yesterday's bank deposits** from the statement (UTR, date, amount).
3. **Match** each deposit to its payout. If the amounts differ, the app refuses and opens a discrepancy instead.
4. Check **Held by the gateway**: every capture and refund older than 2–3 days should be in a payout. Anything older is a question for Razorpay.

**Trade invoices:** record any money received against a credit invoice (amount, date, receipt reference).

**Discrepancies:** assign each new one to a person, and resolve it with a note once explained.

**Costs:** if Reports says "costs incomplete", add the missing unit cost (**Costs**) or the parcel courier and packing cost (the order's **Parcel costs**).

## 4. Glance at the figures (owner, 2 minutes)

**Staff → Reports**, this month to date: net sales, paid orders, contribution,
and "costs complete". The Cash tab should show no unmatched deposits.

**Email:** if customers say codes are not arriving, check the Resend dashboard (Logs) for bounces, and that the daily free limit (100) was not reached.

## Weekly

- Take a backup (`npm run db:backup`) and copy it off the server, if the host's own backups are not enough for the owner.
- Review the audit log for exports and access changes (ask the developer until there is a screen for it).
- Check lots near their best-before date.

## Quarterly

- Restore drill on staging ([backup-restore.md](backup-restore.md)).
- Review the team list: remove people who have left (**Staff → Team → Disable**).

# Report definitions

Every figure comes from stored records: orders, order lines (with the price,
discount, tax and cost version captured at sale), shipments, refunds, returns
and the append-only finance ledger (`finance_events`). Nothing is typed in as a
total, so any figure can be traced to the records behind it.

- Money is integer paise (₹1 = 100). Report amounts **exclude GST** unless they are cash.
- Days are IST calendar days. A period is `from` to `to`, both included. The default is the first of this month to today.
- Every report says how it counts (`basis`), how fresh it is (`freshness`), and what is missing (`coverage`).
- Screens: **Staff → Reports**. API: `GET /api/admin/reports/{name}` (see [api.md](api.md)). CSV: add `format=csv`. The CSV uses the same query and permissions as the screen, and every export is audited.

## When something counts

| Item | Counted on |
|---|---|
| Website order | Verified payment capture date |
| Credit (wholesale) sale | Date of the posted credit invoice; the later collection is cash only |
| Paid phone, WhatsApp or retail sale | Sale date in the import |
| Refund | Date the refund was approved, in the sale's channel |
| Restocked return | Product cost reversed on the date the return was reviewed |
| Delivery revenue, courier, packing, gateway fee | The order's sale date |
| Cash items | The ledger entry's effective date |

Cancelled orders are left out. An order paid after its stock hold lapsed still
counts on its capture date; if the owner refunds it instead of keeping it, the
refund is counted on its own date.

## Sales and contribution (`sales`)

Filters: period, channel, SKU, campaign. Values for the total and for each channel.

| Measure | Definition |
|---|---|
| Net merchandise sales | Selling value excluding GST and delivery, less merchandise discounts, less refunded merchandise |
| Refunded merchandise | Merchandise value refunded in the period (excluding GST) |
| Paid orders | Orders first fully paid in the period |
| Paid AOV | Those orders' original discounted merchandise value excluding GST, divided by their count. A dash when there are none |
| Product cost | Units × the unit cost version in force on the sale date, less restocked returns |
| Gross margin | Net merchandise sales − product cost |
| Delivery revenue | Delivery charged, excluding GST |
| Courier, packing | Recorded per parcel at dispatch, or later by finance |
| Gateway fees | From the payout settlement lines |
| Contribution before marketing | Gross margin + delivery revenue − courier − packing − gateway fees |

With a SKU filter, contribution is not shown (`null`): courier, packing and fees
belong to the whole order and cannot be split by SKU fairly.

**Coverage.** If a unit cost, parcel cost or gateway fee is missing, the report
says "costs incomplete" and lists each gap (for example, "gateway fee not yet
known for pay_…"). Missing costs are never treated as zero without saying so.

**Records** (CSV columns): `date, type (sale | refund | return), order, channel, sku, campaign, units, netSalesPaise, productCostPaise, shippingPaise, courierPaise, packagingPaise, gatewayFeesPaise`.
Each record's amounts add up to the totals.

## By SKU (`sku`)

Owner and finance only. For each SKU: units sold, net merchandise sales,
product cost, gross margin, margin %, and whether every cost is known.

## Cash and payouts (`cash`)

Owner and finance only. Channel, SKU and campaign filters do not apply.

| Measure | Definition |
|---|---|
| Collected cash | Website captures + offline paid sales + invoice collections in the period (including GST and delivery) |
| Completed refunds | Refunds paid out in the period |
| Gateway fees | Fees deducted in settlements in the period |
| Gateway payouts | Settlements paid to the bank account in the period |
| Bank receipts | Deposits entered from the bank statement in the period |
| Held by gateway | Captures − refunds − fees − payouts, as at the end date |
| Open trade invoices | Credit invoices − collections, as at the end date |
| Deposits not matched | Bank deposits with no payout matched, as at the end date |
| Marketing spend, other expenses | Recorded in the period |

**Records:** every ledger entry in the period: `date, kind, reference, amountPaise, payout, memo, reversalOf`.

## Customers and campaigns (`growth`)

Marketing, finance and owner.

| Measure | Definition |
|---|---|
| Paid orders | As above |
| Customers | Distinct buyers among them (account, else email, else phone) |
| Repeat buyers | Those with two or more paid orders up to the end date |
| Attributable net sales | Net sales on orders that used a campaign's offer code |
| Attribution coverage | Attributable ÷ all net sales |
| Marketing spend | Spend recorded against each campaign |

**Missing feed:** site visits are not collected yet, so conversion cannot be
measured. The report says so in `coverage.missingFeeds`.

## Who sees what

| Role | Sees |
|---|---|
| Owner, finance | Every report, every measure, the records, and CSV export |
| Marketing | `sales` and `growth` only. In `sales`: net merchandise sales, paid orders and paid AOV, total and by channel. No costs, margins, records or CSV |
| Fulfilment | No reports |

## Checking the figures

The sign-off's worked example runs as an automated test (`tests/finance.test.ts`).

- **Day 1:** website net sales ₹180, 1 paid order, AOV ₹180, gross margin ₹100, contribution ₹76. All channels: ₹280, 2 orders, AOV ₹140, gross margin ₹165, contribution ₹141.
- **Both days:** net sales ₹190, contribution ₹51. The gateway payout of ₹100.50 matches the bank deposit.
- Replaying the refund and re-importing the retail sale leave every total unchanged.

## Operating targets

| Target | How it is met |
|---|---|
| Paid order visible within one minute of capture | The webhook and the checkout confirmation record the capture at once; the scheduler calls `/api/cron/tick` every minute as a fallback. `/api/health` reports overdue jobs |
| Reporting within 15 minutes of ingestion | Reports are computed from live records on every request, so new records show at once. `freshness` shows the latest order and ledger entry |
| Daily reconciliation | Follow [runbooks/daily-checks.md](runbooks/daily-checks.md). `/api/health` reports captures not paid out after 3 days, unmatched deposits and open discrepancies |

These are the targets proposed in the handoff. Record the agreed targets in
[handover.md](handover.md) at scope approval.

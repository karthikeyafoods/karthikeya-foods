# Staff guide

A short guide for training each role. The staff app is at `https://<site>/staff`.
It works on a phone. Each person sees only what their role allows, and the
server checks every action again.

## Everyone: signing in

1. The owner adds you under **Team** and gives you a temporary password.
2. At `/staff/sign-in`, enter your email and the temporary password.
3. The first time, scan the code with an authenticator app (Google
   Authenticator, Microsoft Authenticator or similar) and enter the 6-digit code.
4. Choose your own password (at least 12 characters).
5. Next time: email, password, then the 6-digit code from the app.

A session lasts 12 hours. Five wrong attempts lock sign-in for 15 minutes. Lost
phone? Ask the owner to **Reset access** for you under **Team**.

## Fulfilment

**Receive stock.** **Inventory**, **Receive a packed lot**: SKU, lot code, packed on,
best before and quantity. A new lot is *unreleased*: it cannot be sold until it
is released.

**Release or hold.** Open the lot, then **Release for sale** once it has passed
checks. **Put on hold** (with a reason) stops it being picked. Orders that were planned from it
are given another eligible lot.

**Pack and dispatch.** **Orders → To pack**: open an order. The packing plan
says which lot to take each pack from, earliest best-before first. **Start
packing**, then **Record dispatch and email the customer** with the carrier
or tracking number, and the
courier and packing cost if you know them.

**Returns.** On the order, **Record return**: for each pack, the lot it came
from and **restock** (only into a released, in-date lot) or **discard**, with a
note.

**Offline sales.** **Imports**: download the template, fill one row per line,
paste or upload it, then **Check (nothing is saved)**. Fix the rows it refuses,
then **Import**. An order already imported is refused as a duplicate, so
importing twice is safe.

**Write-offs.** On the lot, **Write off or correct the count**, with a reason.
Packs held for orders cannot be written off.

## Finance

Daily routine: [runbooks/daily-checks.md](runbooks/daily-checks.md).

- **Costs:** set each pack's unit cost from a date. Past sales keep the cost that applied when they were sold.
- **Payouts and bank:** record Razorpay settlements with their lines, enter bank deposits, match them. A mismatch opens a discrepancy.
- **Trade invoices:** wholesale credit sales appear here once imported. Record money as it arrives. The order is marked paid when nothing is owed.
- **Parcel costs:** add courier and packing costs on an order if they were not entered at dispatch.
- **Ledger:** to correct a manual entry, **Reverse** it with a reason. Nothing is ever deleted.
- **Reports:** every amount opens the records behind it. **Download CSV** exports exactly what is on screen. Exports are logged.

## Marketing

- **Catalogue:** edit product text. Your edits are drafts until the owner publishes them.
- **Offers:** draft a dated code with eligible packs, minimum basket, use limit and budget. It stays inactive until the owner approves it. **Pause** stops a live offer.
- **Reports:** net sales, paid orders and average order value, overall and by channel; customers, repeat buyers and campaign results. Record campaign spend on the **Customers and campaigns** tab.

## Owner

Everything above, plus:

- **Publish draft** (product text) and **Publish price**, and **Roll back** if something is wrong.
- **Approve** offers.
- **Refunds:** on a website order (**Send refund**), enter the merchandise, GST and delivery amounts to refund, with a reason. A refund cannot exceed what is left on the order.
- **Payment review:** keep a late-paid order if there is stock, or refund it.
- **Delivery PINs:** serviceable PIN codes, fee and delivery days.
- **Team:** add people, change roles, disable leavers, reset access.
- **Exports:** price list and reports.

## Getting help

See the support contact in [handover.md](handover.md). When reporting a
problem, give the order number or lot code, what you did, and a screenshot.

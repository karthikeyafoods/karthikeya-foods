# Inventory and production guide

How stock moves from raw material to a sellable pack, and between the kitchen, the website and the stores. Every movement is recorded and audited. Nothing is approved automatically.

## 1. Where stock lives

| Stock | Where it is | Screen |
|---|---|---|
| Raw materials and packaging (groundnut, chilli, pouches, labels…) | Material lots, in g, ml or pieces | Staff → Production → Materials |
| Finished packs for the website, phone, WhatsApp and wholesale | **Main stock** (lots with a best-before date) | Staff → Inventory |
| Finished packs at a shop | That store's shelf | Staff → Stock by location and transfers |

The website only sells from main stock, and the till only sells from its own store's shelf, so one channel can never sell another's packs. Packs are always taken **earliest expiry first** (FEFO), and expired lots are never sold.

## 2. Buying materials

1. **Supplier**: Staff → Purchases and suppliers → *Add a supplier* (code, name, GSTIN if any, payment terms).
2. **Purchase order** (optional but recommended): add lines of material, quantity, price before GST and GST %. A draft is approved before goods arrive, or cancelled with a reason.
3. **Receive goods**: record what actually arrived. Each line becomes a material **lot** with its own lot code and best-before date. Against an approved order, the lot's cost is worked out from the order price; without an order, enter the cost if known.
4. Every new lot is **awaiting QC** and cannot be used yet.
5. **Supplier invoice**: record their invoice number, date, taxable value and GST. The due date comes from the supplier's terms.
6. **Pay the supplier**: amount, date, method and UTR/cheque number. The same reference is never recorded twice. Payments appear in the money ledger.
7. **Return to supplier**: takes the quantity out of the lot and records a debit note. A payment or debit note entered by mistake is reversed with a reason, never deleted.
8. Each supplier has a **statement** with a running balance and overdue invoices.

Stock found without a purchase (for example an opening count) is recorded under Production → Materials → *Record stock without a purchase*, with a reason.

## 3. Quality release of materials

Someone with quality approval (not the person who received the lot) opens Production → Materials and presses **Release** or **Reject** (with a reason) on each lot awaiting QC. Only released, in-date lots can be used.

## 4. Recipes (confidential)

- Recipes are visible only to people with the *recipes* permission. Others see that a version exists, not its contents.
- Enter a recipe under Production → Recipes: the product, the finished powder one batch gives (yield, in grams), each material and quantity, and optionally the method.
- **The system never fills in quantities. They must come from your own recipe book.**
- Saving creates a **draft**. A different person approves it; the previous approved version is retired and kept for history.
- The audit log records that a recipe changed, never the quantities.

## 5. Making a batch

1. **Plan**: Production → Batches → pack SKU and packs to make. The system scales the approved recipe to that many packs (packs × pack weight ÷ recipe yield).
2. **Check needs** (recipes permission): what the batch needs against usable stock.
3. **Start**: materials are issued from released, in-date lots, earliest expiry first. If anything is short, nothing is issued.
4. **Record packs made**: good packs, the finished lot code and best-before date as printed, and (for cost) labour and overhead. The system records the loss against the recipe yield. The finished lot is created but is **not sellable yet**.
5. **Release to stock**: a different person checks taste, seal, label and weight, then releases. The packs join main stock. **Reject** writes them off with a reason.
6. **Cancel** a planned or running batch with a reason; issued materials go back.

**Cost per pack** is shown only to people with the costs permission. It is marked **cost incomplete** when any material lot has no cost, or labour or overhead is missing. Batch cost is never copied into the product's cost automatically: the accountant sets unit costs under Finance → Costs.

## 6. Moving packs to a store (transfers)

1. **Request** (Stock by location and transfers): from main stock or a store, to a store, with packs and quantities. The requester must belong to one end.
2. **Approve or reject**: the sending side, not the requester.
3. **Dispatch**: packs leave the sender, earliest expiry first, all or nothing.
4. **Receive**: the receiving store counts what arrived: received, damaged and short. Only received packs go on its shelf; damaged and short are recorded.
5. A transfer can be cancelled before dispatch.

## 7. Counts, damage and expiry

- **Inventory** (main stock): correct a lot after a count, or write off damaged or expired packs, always with a reason.
- A lot becomes "written off" only when nothing is left in it anywhere.
- Low stock: materials with a low-stock level show **low**.

## 8. What the owner still has to provide

Real recipes and yields, material costs, labour and overhead per batch, suppliers and their terms, pack weights, and best-before periods. See OWNER_INPUTS_REQUIRED.md.

## 9. The launch plan

The launch catalogue is 10 podis, with Avasagingala and Kakarakaya Karam kept unpublished. The plan is 200 packets × 100 g. It is planning data only: no stock is created until a batch is actually made and released.

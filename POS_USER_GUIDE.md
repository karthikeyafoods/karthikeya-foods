# Store billing (till): user guide

Open **/pos** on the counter computer or tablet (or Staff menu → Store billing). You need the Cashier, Store Manager, Admin or Owner role and to be assigned to the store.
For multiple active tills, ask the administrator to select your counter in Employees. Close the shift before changing assignments.

Before the first day, the owner or admin sets up:

- the store under Staff → Stores and locations (name, address, GSTIN if registered, invoice prefix such as `KF1`);
- its counters;
- the packs that are sold in store, each published with a price and GST rate;
- stock moved to the store with a transfer (Staff → Stock by location and transfers).

## 1. Start of day: open a shift

1. Choose the store and counter.
2. Count the cash in the drawer and enter it as **opening cash**.
3. Press **Open shift**. A counter can have only one open shift.

## 2. Make a bill

1. **Scan** a barcode, or type the SKU and press Enter. Each scan adds one pack. You can also tap a product tile. Tiles show how many packs the store has.
2. Change quantities with − and +. Remove a line by taking it to 0.
3. **Discount** (if your role allows): enter it on the line. A price below the pack's minimum price needs a Store Manager. If a pack has no minimum price set, any discount on it needs a Store Manager.
4. Add the **customer's name and mobile** if they want them on the bill (required for credit).
5. **Take payment:**
   - **Cash**: enter the amount given; the change is shown.
   - **UPI / Card**: the payment starts as *pending*. Press **Received** once the customer's payment shows as successful on your UPI app or card machine, or **Failed** if it did not go through. A pending payment blocks completion, so a bill is never closed on an unconfirmed payment.
   - **Split**: add more than one payment (for example ₹100 UPI and the rest in cash). The till shows what is still open.
   - **Credit** (Store Manager only): the whole bill requires a matching approved trade account and available credit. It cannot be split.
6. Press **Complete bill**. The invoice number (for example `KF1/2026-27/00001`) is issued and the stock is taken from the store's shelf, earliest expiry first.

If the network drops while completing, press Complete again: the till sends the same bill key, so the bill is never created twice and the stock is never taken twice.

## 3. Print the receipt

After completing, choose **58 mm**, **80 mm** or **A4**. A4 can be saved as PDF from the print dialog. The receipt says "TAX INVOICE" only when the store has a GSTIN set; otherwise "INVOICE".

## 4. Hold and resume

- **Hold** parks the cart with a label (for example "Blue shirt") so you can serve the next customer.
- **Resume** brings it back.
- **Void** discards a held bill; a reason is recorded.
- A shift cannot be closed while bills are held.

## 5. Returns (Store Manager)

Open **Returns**, enter the invoice number, choose the packs and quantities coming back, and give a reason. You can choose for each pack:

- **Restock**: it goes back on the store's shelf.
- **Write off**: damaged or opened.

The refund is paid by cash, UPI or card and recorded against the shift. You cannot return more than was sold.

## 6. Cash in and out

Use **Drawer and shift** → *Pay in* or *Pay out* (for example change brought from the bank, or a small purchase), with a note. Every movement is recorded.

## 7. End of day

1. **Close shift**: count the cash and enter it. The till shows the expected cash (opening + cash sales − cash refunds ± pay in/out). Any difference needs a note.
2. **Day settlement** (Store Manager): totals by payment method, bills, returns and cash difference for the store and day. Use it to match the UPI app and card machine statements.

## Good to know

- The till never shows costs, margins or retailer prices.
- Every bill, payment, return, discount and cash movement is in the audit log.
- Not yet tried with real hardware: barcode scanners that type like a keyboard and thermal printers that print through the browser should work, but test the actual devices before opening.

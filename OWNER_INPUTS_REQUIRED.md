# Owner inputs required

The system is built not to guess business facts. These come from the owner (or someone the owner names). Until a value is entered, the system leaves the field empty, refuses the action, or flags the figure as incomplete. Nothing here is filled in with made-up values.

## Before launch (blocking)

| # | Input | Where it goes | What happens without it |
|---|---|---|---|
| 1 | Approved **selling price and MRP** for each of the 10 launch podis | Products → pack → price, then Publish | The pack cannot be bought on the website or at the till |
| 2 | **GST rate and HSN code** for each pack, confirmed by the accountant | Products → pack | The pack cannot be bought (no GST rate means not purchasable) |
| 3 | **Ingredients, allergens, storage, shelf life** and the veg mark for each product, matching the printed label | Products → content | Publishing is refused while required content is missing |
| 4 | **Product photos** | Products → photos (S3/CloudFront later) | Cards show without a photo |
| 5 | **FSSAI licence number** and the business address for labels and the website footer | Website/legal pages (text change) | Not shown; legally required on food labels and listings |
| 6 | **GSTIN** (if registered) for each store | Stores and locations | Till receipts say "INVOICE", not "TAX INVOICE" |
| 7 | Live **Razorpay** keys and webhook secret | Production settings (secret store) | Online checkout refuses orders |
| 8 | **Email sending domain** verified in Resend (DNS records at GoDaddy) | Production settings + GoDaddy | Customer emails are only recorded, not sent |
| 9 | **Hosting choice** (Lightsail or App Runner + RDS), an AWS account, and a monthly budget alert amount | AWS_DEPLOYMENT_GUIDE.md | No AWS deployment (Railway remains available) |
| 10 | **GoDaddy DNS access** at switch-over time | GoDaddy | Domain keeps pointing at the current host |
| 11 | **Policies**: delivery areas and fees, returns, refunds, privacy and terms, reviewed | Delivery management; legal pages | Placeholders remain |
| 12 | **Staff list**: names, roles and stores | Employees | Only the owner account exists |

## Before running production and stores (needed for those modules)

| # | Input | Where it goes |
|---|---|---|
| 13 | Real **stores**: name, address, PIN, phone, invoice prefix, counters (no fictional stores are created) | Stores and locations |
| 14 | **Recipes**: quantities per batch and yield, from the family recipe book; who approves them | Production → Recipes |
| 15 | **Pack weights** and **best-before periods** per product | Products; batch completion |
| 16 | **Suppliers** with GSTIN and payment terms; material list and minimum stock levels | Purchases and suppliers; Production → Materials |
| 17 | **Material costs** (from purchase orders or invoices), labour and overhead per batch | Purchases; batch completion |
| 18 | **Unit cost per pack** for reports, confirmed by the accountant | Finance → Costs |
| 19 | **Minimum selling prices** (below which a Store Manager must approve) | Products → pack price |
| 20 | **Retailer and distributor rates** (the default retailer margin is 25% of MRP; confirm or change), **credit limits** and payment terms | Products → price; Retailers and wholesale; Settings |
| 21 | Who may sell on **credit** at the till | Role assignment (Store Manager) |
| 22 | **Barcode** numbers printed on packs (GS1 or internal) | Products → pack |
| 23 | **Hardware**: barcode scanner and thermal printer models for the counters, to test before opening | — |
| 24 | **Expense headings**: confirm the defaults (rent, salaries, utilities…) suit the accountant | Finance → Expenses |

## Website content

| # | Input | Note |
|---|---|---|
| 25 | Announcement and banner text (English and Telugu), pictures | Website management. Only true, approved offers and claims; no reviews, ratings, awards or certifications unless real |
| 26 | Home-page story line | The current default says "Twelve podis to begin with…". The launch is now **10** podis, so please confirm new wording; it was left unchanged rather than rewritten without approval |
| 27 | "Our story" page text and any founder details | Kept as currently approved |
| 28 | Contact phone, WhatsApp number, email and hours | Contact page |

## Decisions

- Which environment goes live first (staging on AWS, or production staying on Railway for launch).
- Who holds the Super Admin account, and who holds the second (Admin) account for emergencies.
- How long to keep backups (suggested: 7 days of automatic backups plus 12 monthly copies).

# Runbook: rollback

Choose the smallest rollback that fixes the problem.

| Problem | Rollback | Who |
|---|---|---|
| Wrong product text or price is live | Catalogue rollback | Owner |
| A wrong manual finance entry | Ledger reversal | Owner, finance |
| A wrong offer is live | **Staff → Offers → Pause** | Owner, marketing |
| A bad release (errors, broken pages) | Application rollback | Developer |
| Damaged or lost data | Restore from backup | Developer, with the owner's go-ahead |

## Catalogue rollback (no deploy)

**Staff → Catalogue**: on the product, choose **Roll back product text** or
**Roll back price** on the pack, with a reason. The previously published
revision goes live at once. If there was none, the product is unpublished or the price goes back to
pending. Every rollback is in the audit log. API:
`POST /api/admin/catalogue/products/{slug}/rollback` and
`…/packs/{sku}/prices/rollback`.

## Ledger reversal (no deploy)

Ledger entries are never edited or deleted. **Staff → Finance → Ledger**: find
the entry and choose **Reverse**, with a reason. A reversal row cancels it. You
can reverse collections, payouts, bank deposits, expenses and marketing spend.
To reverse a payout, first **Unmatch** its bank deposit. Website captures and
refunds come from Razorpay and are not reversed by hand. A wrong refund is a
matter for Razorpay support.

## Application rollback

Migrations only ever add tables, columns and values. A test enforces this. So
the previous release runs correctly against the newer database, and an
application rollback never needs a database rollback.

1. Find the last good release. The host's deploy history shows it, as does the
   release noted before deploying (`/api/health` → `release`).
2. Redeploy that release, using the host's "promote previous deployment" or by
   deploying that commit. Do **not** run `db:migrate` from the older release.
3. Check `curl https://<site>/api/health`. `release` is the old one and `status`
   is `ok` or `attention`. With the scheduler secret, `checks.migrations.state`
   is `ahead`: the database has migrations the old release does not know. That
   is expected and safe.
4. Place a test order (staging) or watch the next orders (production). Then
   tell the owner what happened.
5. Fix forward: correct the bug in a new commit and release it through staging
   as usual.

### Practise it on staging

Before production launch, and after any release with a migration:

1. Note the release on staging (`/api/health`).
2. Deploy the new release, with its migrations.
3. Roll back to the noted release as above. Check `/api/health`, and do a quick
   order and staff sign-in.
4. Deploy the new release again.

Record the time and outcome in the release evidence.

## If a migration itself is wrong

Never edit or delete a migration that has run anywhere. Write a new migration
that corrects it (`npm run db:generate` after changing `src/lib/db/schema.ts`).
A migration that really must remove or rename something is split in two:

1. Release the code that stops using the old column or table.
2. In a later release, remove it, with the line marked `-- destructive: reviewed`.

Take a backup first.

## Restore from backup

For damaged or lost data, follow [backup-restore.md](backup-restore.md). Restore
into a new database, verify it, then switch `DATABASE_URL`. Entries made after
the backup (orders, payments, bank deposits) must be brought back from
Razorpay and the bank statement. List them before switching.

# Storefront and counter rollout

The business suite merged in PR #10 at e98f4f2. This follow-up keeps the existing product URLs. No hosting, DNS or live catalogue changes are part of this release.

## Storefront

The homepage uses “A spoonful of Andhra.” and “ప్రతి ముద్దలో మన ఇంటి రుచి”. The artwork in public/food is a serving illustration. Upload a verified photograph for each pack in Products to replace it. Check English and Telugu names, allergens and weight against the actual label before publishing.

Migration 0011 adds a nullable cashier counter and appends a draft for the two original untouched Coconut and Usiri records. It never changes published or manually revised copy. Check those separately in Staff → Products. Keep trial products unpublished until approved.

## Access and billing

- Close open shifts before changing store or counter assignments. In Employees, choose the store and the cashier counter. A single active till works automatically for an assigned store. Multiple counters require an explicit selection for cashiers. Supervisors retain their assigned stores.
- Restricted roles see local order queues, customer activity and stock by location. Use the store settlement screen for local totals. Central inventory, combined financial reports, dispatch, cancellations and refunds require an all-location role with the relevant permission.
- Approve a named trade account and credit limit in Retailers and wholesale. The registered mobile must identify exactly one active account. A manager can charge a whole counter bill to that account using the same name and mobile. Online customer profiles alone do not qualify.
- Test cash, verified UPI, declined payment, a held bill, a refund and shift settlement on the actual counter hardware before opening a store.

## API changes

Staff team records include counterId. On create or edit, pass the selected counter UUID with locationIds containing its store. A null counterId removes the explicit assignment. The counter must be active. Invalid selections return invalid_fields. A multi-counter cashier with no assignment receives no selectable tills.

The POS sale endpoint can return no_credit or credit_limit (409). Declines occur before stock or invoice changes. Account totals include both wholesale and retail credit sales. Order lists, counts, details and customer summaries respect the active locations belonging to the signed-in employee.

## Before DNS

Use PRODUCTION_READINESS_CHECKLIST.md. Keep the production domain disconnected until staging passes. Confirm live pack data, support details and approved policies. Check email, payments, database recovery, scheduled jobs, HTTPS and rollback on the intended host. Never copy test accounts or sample orders to production.

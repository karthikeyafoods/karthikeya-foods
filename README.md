# Karthikeya Foods

The website, store and owner dashboard for Karthikeya Foods. It is built to the
Release 1.0 developer sign-off (5 December 2026).

## Status

| Phase | Scope | State |
|---|---|---|
| 0 Foundations | Database schema and migrations, environment separation, staff sign-in with MFA, server-side roles, audit log, tests, CI | Done |
| 1 Catalogue and publishing | Revisions, owner publish and rollback, seed catalogue | Next |
| 2 Brand site | Public pages and design system | — |
| 3 Store | Database-backed checkout, payments, tracking, accounts | — |
| 4 Staff app | Inventory, fulfilment, orders, refunds, imports, marketing screens | — |
| 5 Finance and reporting | Ledger-based reports, CSV, reconciliation | — |
| 6 Handover | API specification, runbooks, restore demo | — |

The checkout, order, refund and import logic in `src/lib/commerce.ts` still
keeps its data in memory. Phase 3 moves it onto the database tables that
already exist in `src/lib/db/schema.ts`.

## Running it locally

Requires Node 24 or newer. No database install is needed: development uses an
embedded PostgreSQL (PGlite) stored in `./.data/dev`.

```bash
npm install
npm run staff:create -- --email you@example.com --name "Your Name" --role owner
npm run dev
```

`staff:create` prints a temporary password once. Sign in with
`POST /api/staff/session`, then set up an authenticator app with
`POST /api/staff/mfa/enrol` and confirm it with `POST /api/staff/mfa/verify`.
The staff sign-in screens arrive in Phase 4.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit and database tests (in-memory PostgreSQL) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run db:generate` | Create a migration after changing `src/lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` (a deployment step) |
| `npm run staff:create` | Create a staff account |

## Environments

See `.env.example`. `APP_ENV` is `development`, `staging` or `production`.
Staging and production refuse the embedded database, refuse the development
secret, and set secure cookies. Production also refuses payment keys that look
like test keys. Each environment needs its own database, `AUTH_SECRET` and
provider keys.

## Staff access

Every staff API call checks a server-side session. The session must have passed
both the password and the authenticator code. Roles come from the database:

| Role | Can |
|---|---|
| owner | Everything, including refunds, price exports and staff access |
| finance | Private prices, exports, full reports, orders, imports |
| fulfilment | Orders and imports (lots and packing come in Phase 4) |
| marketing | Aggregate report figures only |

Sign-ins, failed attempts, lockouts, exports, imports and refunds are written to
the `audit_events` table. Five wrong passwords lock an account for 15 minutes.

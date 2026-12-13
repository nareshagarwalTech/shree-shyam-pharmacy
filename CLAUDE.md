# Shree Shyam Pharmacy — Claude Code guide

A Next.js 14 + Supabase app for Shree Shyam Pharmacy (Ameerpet, Hyderabad). Public marketing site at `/`, password-protected staff dashboard at `/dashboard` for customer reminders, billing, payments, deliveries, cheques, and WhatsApp outreach.

## Stack

- **Next.js 16** + **React 19** (App Router, RSC where possible; most dashboard pages are `'use client'`)
- **TypeScript** strict mode, `@/*` path alias for project root
- **Tailwind CSS 3.4** + **lucide-react** icons
- **Supabase** (`@supabase/supabase-js`) — Postgres + (RLS disabled, see migrations 002/008/009)
- **date-fns 3** for date math, **exceljs** for Excel imports
- **ESLint 9** flat config (`eslint.config.mjs`)
- **PWA** via `components/ServiceWorkerRegistration.tsx` + `public/`

Deployed on **Vercel** (auto-deploy from `main`).

## Running locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run lint       # next lint
```

`.env.local` must be filled in before the dashboard works — see "Environment" below.

## Project layout

```
app/
  page.tsx                 # public landing
  (public)/...             # public-facing pages
  dashboard/               # STAFF tier — gated by APP_PASSWORD
    layout.tsx             # AuthProvider + ProtectedRoute wrapper
    page.tsx               # reminders home
    customers/             # customer CRUD + statements
    deliveries/            # daily delivery book
    payments/, pending/    # payment recording, FIFO allocation
    cheques/               # cheque ledger (migration 010, 015)
    reports/, daily-summary/, monthly-summary/, aging/, top-customers/
    history/               # reminder send history
    whatsapp/, broadcast/  # outreach (manual wa.me click-to-chat)
    groups/                # customer group tagging
  manager/                 # MANAGER tier — gated by MANAGER_PASSWORD (migration 016)
    layout.tsx             # ManagerAuthProvider + ManagerProtectedRoute wrapper
    page.tsx               # manager home (tile grid)
    daily-book/
      page.tsx             # daily transaction entry (CRUD)
      denomination/        # cash denomination counter → CASH COUNT entry
      sales-summary/       # by-date × channel pivot
      expense-summary/     # by-date × category pivot
      closing-balance/     # daily cash reconciliation
      banks/               # account balances + ledgers
        page.tsx           # overview of all accounts
        [id]/page.tsx      # full ledger for one account
      import/              # bulk Excel import (DAILYBOOK_SSP_*.xlsx)
      reconciliation/      # daily-book sales vs payments cross-check
  api/
    login/route.ts         # server-side password check — accepts tier='staff'|'manager'
    send-reminder/route.ts # records reminder send events
  offline/                 # PWA offline fallback

components/                # all UI (client components, flat — no nested folders)
lib/
  supabase.ts              # client + ALL TypeScript interfaces for tables/views
  constants.ts             # PHARMACY_INFO, status colors, WhatsApp templates
  whatsapp.ts              # wa.me URL builder + message formatting
  utils.ts                 # date/currency helpers
  sales-import.ts          # Excel → sales_transactions parser (uses exceljs)
  useEscapeKey.ts          # modal close hook

scripts/                   # one-off imports + SQL maintenance (see scripts/README.md)
supabase/
  schema.sql               # legacy v1 schema (medication-level) — kept for reference
  migrations/001…015.sql   # source of truth, applied in order via Supabase SQL editor

docs/                      # DATA_MIGRATION.md, WHATSAPP_INTEGRATION.md
```

## Data model (high level)

The DB is **sales-driven**, not medication-driven. Reminders are computed per customer from their latest sale.

Core tables (migration 001):
- `customers` — `phone` is the natural key (unique among `is_active = true`)
- `groups` + `customer_groups` — many-to-many tagging (9 seeded system groups)
- `sales_transactions` — one row per bill/feed; `reminder_date` computed by DB trigger from `feed_date + for_days`
- `import_batches` — audit of every Excel upload
- `reminders` — history of sent reminders (status: queued/sent/delivered/read/failed/cancelled)

Added later:
- `payments` (migration 005) — source of truth for received money; one bill can have many payments (FIFO allocation)
- `message_templates` (006/007) — refill / due / marketing templates with locale variants
- `cheques`, `banks`, `parties` (010, 011, 015) — separate cheque-tracking ledger with deposit schedule
- `accounts`, `expense_categories`, `sale_channels`, `daily_entries`, `cash_denominations` (migration 016) — manager-tier Daily Book; ops-side accounting parallel to customer-side payments

Views the UI reads from:
- `customer_next_reminder` — one row per customer, drives the dashboard (status enum: `overdue | urgent | soon | ok | paused | opted_out | no_sales`)
- `customer_balance`, `customer_aging`, `top_customers`
- `daily_collections`, `monthly_collections`
- `cheque_summary`, `cheque_party_summary`, `cheque_deposit_schedule`
- `daily_book_sales_summary`, `daily_book_expense_summary`, `daily_book_bank_ledger`, `daily_book_account_balances`, `daily_book_closing_balance`, `daily_book_payment_reconciliation` (migration 016)

All TypeScript interfaces live in [lib/supabase.ts](lib/supabase.ts) — keep them in sync when migrations change.

**Staff tables are locked to the server** (migration 039): RLS on with no policies, and no anon/authenticated grants. The browser `supabase` client in `lib/supabase.ts` talks to the logged-in gateway `/api/db` (`app/api/db/[...path]/route.ts`), which checks the `/api/login` token (`x-staff-token` header) and forwards to Supabase with the service-role key. App code still just calls `supabase.from(...)`. Manager-only Daily Book tables need a manager token (list in the gateway); `app_*` tables are not reachable through it. Any new staff table needs RLS on + `REVOKE ALL ... FROM anon, authenticated` in its migration.

Auth is **two-tier shared password**:
- `APP_PASSWORD` → staff tier, gates `/dashboard/*`
- `MANAGER_PASSWORD` → manager tier, gates `/manager/*`

Both checked server-side in `/api/login` (body: `{ password, tier?: 'staff' | 'manager' }`). Sessions stored in `localStorage` (24h staff, 12h manager). This is single-tenant by design — not a multi-user identity system.

## Environment

Required in `.env.local` (template at `.env.local.example`):

```
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...    # server-only, for scripts/
APP_PASSWORD=<staff-shared-password>       # gates /dashboard/*
MANAGER_PASSWORD=<manager-shared-password> # gates /manager/* (added with migration 016)
```

`lib/supabase.ts` falls back to placeholder strings if env vars are missing, so `next build` doesn't blow up on Vercel preview deployments — but actual queries will fail until the real values are set.

In Vercel: set the same vars in Project → Settings → Environment Variables.

## Conventions

- **Components are client-side by default** in the dashboard tree. Use `'use client'` at the top.
- **No nested component folders** — everything sits flat in `components/`.
- **Status enums must match SQL** — `ReminderStatus` in `lib/supabase.ts`, `STATUS_CONFIG` in `lib/constants.ts`, and the `customer_next_reminder` view all need to agree.
- **Phone format** — always `91XXXXXXXXXX` (12 digits, no `+`) for `wa.me` links; see `lib/whatsapp.ts`.
- **Currency** — INR, displayed with `lucide-react`'s `IndianRupee` icon, not the ₹ glyph.
- **Dates** — `date-fns` only. Display format `dd MMM yyyy` (see `DATE_FORMAT`).
- **Imports** — use `@/...` absolute paths, not relative chains.
- **Don't add per-user auth** — the model is single shared password, not per-user identity. Staff data access goes through `/api/db`; never point the browser client straight at Supabase again.

## Adding a new dashboard page

1. Create `app/dashboard/<slug>/page.tsx` with `'use client'`.
2. Wrap UI in the existing `DashboardHeader` for nav consistency.
3. Read from Supabase via the singleton in `lib/supabase.ts`. If you need a new shape, add the interface to that file and a matching view in a new migration.
4. Add a link from `app/dashboard/page.tsx` (or wherever the entry point lives).

## Adding a new table / view

1. Create the next migration: `supabase/migrations/0XX_<name>.sql`.
2. Apply it manually in the Supabase SQL editor (project `lkptnswaxvswzsnkspdb`) — there is no migration runner.
3. Mirror the new types in `lib/supabase.ts`.
4. Staff tables: `ENABLE ROW LEVEL SECURITY` and `REVOKE ALL ... FROM anon, authenticated` (see 039). If only the manager pages use it, add it to `MANAGER_ONLY` in the gateway.

## Data imports

- `scripts/import-master-data.mjs` — bulk customer import from `CUSCELLDATA.xlsx`
- `scripts/import-delivery-book.mjs` — daily sales upload
- Both need `SUPABASE_SERVICE_ROLE_KEY` (bypass RLS) — load `.env.local` and run with `node scripts/<file>.mjs`.

See `docs/DATA_MIGRATION.md` for the full v1 → v2 migration story.

## WhatsApp

Uses **`wa.me` click-to-chat** — free, manual. Staff opens WhatsApp, sends the message, then clicks "Mark Sent" in `/dashboard/whatsapp` to log the send into `reminders`. No Cloud API integration. Templates in `lib/constants.ts` (English, Telugu, Hindi).

See `docs/WHATSAPP_INTEGRATION.md` if a real API is later added.

## Customer app (`mobile/`, migration 028)

`mobile/` is a separate Expo (React Native) app for **customers** ("Parchi", name in `mobile/brand.json`). It is the one deliberate exception to the shared-password / no-RLS model:

- Customers sign in with Supabase phone OTP; the `app_*` tables (migration 028) have **RLS enabled** and customers write only via `SECURITY DEFINER` RPCs (`app_place_order`, `app_claim_payment`, …).
- These tables are not readable with the browser anon key. Staff reach them via `/api/online-orders` (service-role key, `lib/supabase-admin.ts`), authorised by the signed token `/api/login` now returns (`lib/staff-token.ts`).
- Keep customer data in `app_*` tables; don't enable RLS on the existing staff tables.
- `mobile/` is excluded from the root tsconfig, ESLint and Vercel build (`.vercelignore`). It has its own `package.json`; see `mobile/README.md`.
- Test against the DEV Supabase project `ypfhudxxyrdskgbikkys`, not live.
- Migrations 030–033 extend it: 030 offers/coupons (manager page `/manager/offers`, `/api/offers`; discount clamped by trigger, store-wide cap in `app_settings.max_discount_percent`), 031 push tokens + notification prefs (`lib/push.ts`, cron `/api/cron/offer-pushes` run by `.github/workflows/offer-pushes.yml`), 032 secure share links (public page `/s/<token>`, `/api/share/[token]`), 033 family members, more record kinds, dose log (`app_log_dose`). 034 account deletion (`/api/account/delete`; orders kept with `user_id` NULL). 035 loyalty points: ledger lots earned when an order is paid/completed, rewards = offers with `points_cost`, swapped for personal codes (`app_reward_codes`) that work in the coupon box. 036 itemised estimates: `app_orders.estimate_items` (JSONB lines; `quoted_amount` = sum of available lines, set by `/api/online-orders` PATCH), `quoted_at`, view `app_customer_order_counts`. `/dashboard/online-orders` is the order board (status tabs, search, `components/OrderEstimateEditor.tsx`, new-order sound/desktop alerts via `lib/useNewOrderAlerts.ts`, which only fire while the page is open). 037 counter-bill points: a trigger on `sales_transactions` (`app_sync_bill_points`) gives points to the app customer with the same phone (last 10 digits) for bills dated from their join day; edits/deletes adjust them; a bill matching an earned app order (±2 days, ±₹2) is skipped, and vice versa. Toggle `app_settings.points_counter_bills`. This trigger only writes `app_*` tables. 038 in-app chat: `app_messages` (one conversation per customer; customers send via `app_send_message`, photos in `prescriptions/<uid>/chat/`), staff inbox `/dashboard/messages` + `/api/messages` (reply pushes via `pushChatReply`), view `app_message_threads`. App screen `mobile/src/app/chat.tsx` also has Call and WhatsApp buttons (WhatsApp can't place calls from inside another app). 040 refer a friend (039 is PR 4's staff-table lockdown): each customer gets a code (`app_customers.referral_code`), share link `/r/<code>` (web invite page) and QR in `mobile/src/app/refer.tsx`; a new customer claims a code at sign-up (`app_claim_referral`); when their first purchase (app order or counter bill) reaches `referral_min_order` within `referral_window_days`, a ledger trigger gives both sides `referral_points` (kind 'referral'), and a refund takes both back. Guards: referrer needs a paid purchase, no self/repeat/existing-shop-customer claims, daily and lifetime caps, 10 wrong codes a day. 041 manager points tracker `/manager/points` + `/api/points` (manager tier only): views `app_points_customers`, `app_points_history`, `app_points_redemptions`; `app_admin_adjust_points` (kind 'adjust', required reason and typed name in `admin_reason`/`adjusted_by`, optional customer-visible `note`) and `app_admin_refund_reward` (cancels an unused reward code, gives points back). Ledger rows are never edited; undo = opposite change. 042 shop receipts: customers send a bill photo + number/date/amount (`app_submit_receipt`, photos in `prescriptions/<uid>/receipts/`, screen `mobile/src/app/receipts.tsx`); the manager reviews them in the Receipts tab of `/manager/points` (`app_admin_review_receipt`, view `app_receipt_queue` with best shop-bill match). Approved + matched: `app_receipts.sale_id` makes that customer the bill's owner in `app_sync_bill_points` (works even with counter-bill points off). Approved without a match: one 'earn' row with `receipt_id`. Approved receipts count for referrals. Guards: bill age `receipt_max_age_days`, one live claim per bill number, bills that already earned refused, daily/pending caps.
- 043 delivery addresses: `app_addresses` (Home/Work/Other, house/street/area/landmark/pincode, map pin lat/lng, one default copied into `app_customers.address/landmark`, max 10). App screens `mobile/src/app/addresses.tsx`, `address/edit.tsx` (map via react-native-maps, current location + reverse geocode via expo-location; `address-map.web.tsx` is a web stand-in). Checkout picks a saved address; `app_set_order_address` copies it onto the order (`address_id`, `delivery_landmark`, `delivery_lat/lng`). Delivery area is enforced in the DB (`app_delivery_area_problem`, error `address:outside_area`): pins must be within `delivery_radius_km` of `store_lat/store_lng`; typed addresses are checked by pincode (`delivery_pincode_prefixes`, `delivery_extra_pincodes`), editable in the Online Orders settings card. Staff order view links to Google Maps. Android builds need `GOOGLE_MAPS_ANDROID_KEY` (EAS env); iOS uses Apple Maps, no key.
- Extra env vars: `CRON_SECRET` (Vercel + GitHub secret), optional `EXPO_ACCESS_TOKEN` (Vercel); app builds need `EAS_PROJECT_ID` and `GOOGLE_SERVICES_JSON`.

## Things NOT to do

- Don't call Supabase directly from the browser with the anon key for staff data — it is locked (migration 039). Use the `supabase` client (goes via `/api/db`) or a server route.
- Don't change `customers.phone` uniqueness logic without checking import scripts and the `customer_next_reminder` view.
- Don't rename `ReminderStatus` enum values — they're used as object keys in `STATUS_CONFIG`.
- Don't introduce a state management library (Redux/Zustand) — current pages use local `useState` + Supabase queries; keep that pattern.
- Don't add per-staff accounts — the product is intentionally single shared password.

## Useful refs

- Repo: https://github.com/nareshagarwalTech/shree-shyam-pharmacy
- Supabase project ref: `lkptnswaxvswzsnkspdb`
- Latest migrations to know: 012 (customer reminder fields), 014 (reminder view excel-first), 015 (cheque ledger period)

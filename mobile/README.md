# Parchi — customer ordering app (Android + iOS)

Expo (React Native) app for Shree Shyam Pharmacy customers: sign in with phone
OTP, send a prescription photo or a typed medicine list, get a price from the
pharmacist, then pay by UPI (or cash) and pick up / get delivery.

- **Display name** lives in [`brand.json`](brand.json) (`displayName`). Change it there to rename the app.
- **Bundle ID / package**: `com.shreeshyampharmacy.app` (pharmacy-based, survives a rename).
- **Backend**: the same Supabase project as the website. Customer tables come from
  [`supabase/migrations/028_customer_app.sql`](../supabase/migrations/028_customer_app.sql)
  and have RLS on. Staff manage orders at `/dashboard/online-orders` on the website.

## Order flow

1. Customer places order → status `placed`.
2. Staff enters medicines amount + delivery fee on `/dashboard/online-orders` → `quoted`.
3. Customer pays with any UPI app (deep link to the pharmacy UPI ID, no gateway) and enters the UTR → payment `claimed`
   (or confirms for cash → `confirmed`).
4. Staff verifies the UTR in the bank app → payment `paid`; then `ready` / `out_for_delivery` → `completed`.

## Run it

```bash
cd mobile
npm install
cp .env.example .env.local   # fill in the DEV Supabase URL + anon key
npx expo start               # scan the QR with Expo Go, or press w for web
```

Use the **DEV** Supabase project (`ypfhudxxyrdskgbikkys`) only. Apply migration 028
there first, then in Supabase → Authentication → Sign In / Providers → Phone, add
test phone numbers + fixed OTPs so you can sign in without an SMS provider.

## Checks

```bash
npx tsc --noEmit
npx eslint .
```

## Building for the stores

Uses EAS (cloud builds, no Mac needed for iOS):

```bash
npx eas-cli@latest build --platform android   # .aab for Play Store
npx eas-cli@latest build --platform ios       # needs an Apple Developer account
```

Before launch: real SMS provider for OTP (e.g. MSG91/Twilio in Supabase Auth),
privacy policy URL, app icon/splash artwork, and the UPI ID set in the dashboard.

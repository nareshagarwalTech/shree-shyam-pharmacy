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

Uses EAS (cloud builds, no Mac needed for iOS). Profiles are in [`eas.json`](eas.json):
`preview` makes an installable APK for testers, `production` makes store builds
(build numbers go up automatically; the store version is `version` in `app.config.ts`).

One-time setup (needs the pharmacy's Expo, Apple and Google accounts):

```bash
npx eas-cli@latest login
npx eas-cli@latest init                      # creates the EAS project; put its id in EAS_PROJECT_ID
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value https://<ref>.supabase.co
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <publishable key>
npx eas-cli@latest env:create --environment production --name EAS_PROJECT_ID --value <uuid>
npx eas-cli@latest env:create --environment production --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json
npx eas-cli@latest credentials                # iOS: let EAS make certificates + the APNs push key
```

Repeat the `env:create` lines for `--environment preview` (point it at the DEV project).

Each release:

```bash
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --profile production --platform android   # Play internal track, as a draft
npx eas-cli@latest submit --profile production --platform ios       # TestFlight / App Store Connect
```

Store requirements already in the app: in-app account deletion (Account, Delete
account; server side is `/api/account/delete`, migration 034), privacy policy at
`/privacy`, account-deletion page at `/delete-account`, no microphone or broad
storage permissions. Before launch the live Supabase project needs migrations
028 to 034, a phone OTP provider (MSG91 or Twilio) and a test phone number with
a fixed code for App Review.

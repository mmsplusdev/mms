# MMS PLUS

Pay-per-read publishing for maritime, trade and business intelligence. Readers top up a prepaid credit wallet (1 credit = ₦10) and unlock stories one at a time. Writers keep 80% of every paid read and are paid out every Thursday; the platform keeps 20%.

- **Readers:** buy credits with Paystack, unlock stories, save them, comment, refer friends for bonus credits, and ask for a refund if a story is broken.
- **Creators and publishers:** write in Markdown with image uploads, save drafts, submit for review, track earnings and request payouts to a Nigerian bank account.
- **Admins:** review stories, pay or reject payouts, decide refund requests, manage users, pricing, credit packages and fraud alerts, run reports with CSV exports, and read the audit log.

## How it is built

| Part | What it uses |
| --- | --- |
| Front end | React 19, React Router, Tailwind CSS 4, built with Vite |
| API | Express 5, deployed to Vercel as one function |
| Database | Postgres: Neon in production, PGlite on your machine and in tests |
| Payments and payouts | Paystack (checkout, webhooks, bank account check, transfers) |
| Email | Resend |
| Image uploads | Vercel Blob |
| Scheduled jobs | Vercel Schedules (Thursday payouts, daily clean-up) |

Money is stored as whole kobo and every balance change is written to a ledger inside a database transaction, so a credit can't be spent twice and a payout can't be paid twice. Sessions are signed, httpOnly cookies. Every admin action is written to the audit log.

```
server/        Express app: routes/, services/, db/ (migrations), seed/ (demo data)
src/           React app: pages/, components/, lib/ (API client, session, formatting)
scripts/       migrate, seed, create-admin, and the Vercel build
tests/         API tests that run against an in-memory database and a fake Paystack
```

## Run it locally

You need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The first run creates a local database in `data/pglite`, adds demo users and stories, and prints the demo logins and password in the terminal. To start over, stop the server and delete `data/pglite`.

Without keys, nothing is sent anywhere: buying credits is switched off, emails are printed in the terminal, and writers paste image links instead of uploading. To try real payments, copy `.env.example` to `.env.local` and add a Paystack **test** secret key.

| Command | What it does |
| --- | --- |
| `npm run dev` | API and front end with hot reload |
| `npm test` | API and wallet tests |
| `npm run lint` | Type-check everything |
| `npm run build` | Build the front end into `dist/` |
| `npm run db:migrate` | Apply database migrations to `DATABASE_URL` |
| `npm run db:seed` | Add demo data (refuses to run against production) |
| `npm run admin:create` | Create an admin or promote an existing user |

## Deploy on Vercel

The project deploys as static files plus one Node function for `/api`, using `npm run vercel-build` (set in `vercel.json`). Each build applies any new database migrations before the new version goes live.

1. **Import the repository** into Vercel. Leave the framework preset as "Other"; `vercel.json` sets the build.
2. **Add a Neon database** from the Vercel Marketplace (Storage → Neon) and connect it to the project. This sets `DATABASE_URL`.
3. **Add two Blob stores** (Storage → Blob):
   - a public one for cover images and ad images. This sets `BLOB_READ_WRITE_TOKEN`.
   - a private one for paid videos, PDFs and captions. Connect it with the environment variable prefix `BLOB_PRIVATE`, which sets `BLOB_PRIVATE_STORE_ID` and `BLOB_PRIVATE_WEBHOOK_PUBLIC_KEY` (a store connected the older way gives `BLOB_PRIVATE_READ_WRITE_TOKEN` instead; either works). Readers then get short-lived signed links once they have paid.
4. **Set environment variables** (see `.env.example` for all of them):
   - `SESSION_SECRET`: `openssl rand -base64 48`
   - `CRON_SECRET`: `openssl rand -hex 24`
   - `PAYSTACK_SECRET_KEY` and `PAYSTACK_PUBLIC_KEY` (a matching pair: both test or both live), `RESEND_API_KEY`, `EMAIL_FROM`, and optionally `EMAIL_REPLY_TO` (a support inbox for replies)
   - `ADMIN_EMAILS`: comma-separated addresses that become super admins on each production build (store it as a Secret; it never goes in the repository). Missing accounts are created with `ADMIN_INITIAL_PASSWORD` if you set one, otherwise their owners use “Forgot password”.
   - `APP_URL`: your public address, for example `https://www.mmsplus.online`
   - For a Preview with sample data only: `SEED_DEMO_DATA=true` and `DEMO_PASSWORD` (sample accounts sign in with email and password like anyone else)
5. **Deploy.** Accounts in `ADMIN_EMAILS` become super admins during the build. To create one by hand instead, run this against the production database:
   ```bash
   DATABASE_URL="<production connection string>" npm run admin:create
   ```
6. **Set up Paystack** (Settings → API Keys & Webhooks):
   - Webhook URL: `https://<your-domain>/api/webhooks/paystack`
   - For automatic Thursday payouts, turn off the OTP for transfers (Settings → Preferences), then switch on automatic payouts in Admin → Pricing & settings. Until then, payouts wait in Admin → Payouts for you to pay by hand and mark as paid.
7. **Verify your sending domain in Resend** (Domains → Add domain, then add the DNS records it shows at your registrar) and use that domain in `EMAIL_FROM`. Until the domain is verified, Resend refuses to send from it.
8. **Fill in the email footer** in Admin → Pricing & settings: social links (each one adds an icon to every email) and the postal address. Admin → Emails previews every email and can send you a test.

Preview builds skip database migrations, because previews share the production database unless Neon gives each one its own branch. Set `PREVIEW_MIGRATIONS=true` for Preview once they do.

### Email

Every email is built in `server/email/templates.ts` and rendered by `server/email/layout.ts`: a white, table-based layout that works in Gmail, Outlook and Apple Mail, with the logo, social icons and a footer. Images live in `public/email/` as PNG, because most mail apps do not show SVG.

Emails fall into categories (`server/email/categories.ts`). Security, receipts and account decisions always send. The rest follow each person's email preferences, and every optional email carries:

- an **Unsubscribe** link to `/email/preferences`, signed for that person and category, so it works without signing in. Opening the page changes nothing (mail scanners open links); the reader confirms with a button.
- **one-click unsubscribe headers** (RFC 8058), so Gmail and Apple Mail show their own Unsubscribe button. Those POST to `/api/email/one-click`.

Readers can change the same switches under Account → Email. Every send is recorded in `email_log`, including the ones skipped because the recipient switched that category off.

### Scheduled jobs

Two schedules are defined in the build output and run in Lagos time:

| Job | When | What it does |
| --- | --- | --- |
| `thursday-payouts` | Thursdays 10:00 | Moves this week's payout requests into the queue and, if automatic payouts are on, sends them through Paystack |
| `maintenance` | Daily 03:30 | Expires abandoned checkouts and clears old rate-limit, token and webhook records |

Both call `/api/cron/*` with `Authorization: Bearer $CRON_SECRET` and are safe to run twice. New schedules start switched off in Preview deployments; turn them on in the project's Schedules tab if you want to test them there.

## Self-hosting

`npm start` runs the same app on any Node server. Set `DATABASE_URL`, `SESSION_SECRET` and `APP_URL`, run `npm run build` first (it applies migrations itself when it starts), and call the two `/api/cron/*` jobs from your own scheduler.

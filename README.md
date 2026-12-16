# Adido Procurement

A procurement sourcing website and operations workspace for AdidoGroup.

## Current implementation
- Mobile-first public website and sourcing request form.
- Worker API backed by Cloudflare D1.
- Customer tracking using a request reference and one-time tracking key.
- Admin sign-in using deployment secrets.
- Admin request, supplier, quotation, order and payment workflows.
- Customer-safe quotation and receipt views; supplier costs and margins remain admin-only.
- Printable receipt view suitable for saving as PDF from a phone.

## Stack
- Cloudflare Workers with Static Assets
- Cloudflare D1
- Vanilla HTML, CSS and JavaScript (no build step)

## Local setup
1. Install Node.js and Wrangler: `npm install`.
2. Create a D1 database: `npx wrangler d1 create adido-procurement-db`.
3. Put the returned database ID in `wrangler.toml`.
4. Apply schema: `npx wrangler d1 migrations apply adido-procurement-db --local`.
5. Set local secrets in `.dev.vars` (never commit this file):
   - `ADMIN_PASSWORD`
   - `ADMIN_SESSION_SECRET` (long random string)
6. Run `npm run dev`.

## Production configuration
1. Create a new D1 database dedicated to this project. Do not reuse databases from AdidoGroup, Adido Serve or Adido Homes.
2. Add its ID to `wrangler.toml`.
3. Run `npx wrangler d1 migrations apply adido-procurement-db --remote`.
4. Set secrets:
   - `npx wrangler secret put ADMIN_PASSWORD`
   - `npx wrangler secret put ADMIN_SESSION_SECRET`
5. Deploy with `npm run deploy`.

The Cloudflare API token used by GitHub Actions should be scoped to this account and project. Never put secrets in source code or GitHub commits.

## Admin
Open `/admin` and sign in with the password configured as `ADMIN_PASSWORD`. Configure a strong unique password and session secret before exposing the admin route publicly.

## Customer tracking
After submitting a request, the customer receives a request reference and a private tracking key. They must keep both. The key is shown once and is required alongside the reference to view status.

## Important first-release limitations
- Email/WhatsApp notifications and file uploads require provider/storage credentials and are not falsely represented as active.
- Customer quotation approval is recorded by an administrator after receiving customer confirmation.
- Payments are recorded manually. No payment gateway is connected.
- For receipts, use the browser's Print / Save as PDF function.
- Before handling real customer data, configure backups, review access controls, and complete the deployment checklist.

## Deployment
GitHub Actions deploys the Worker on pushes to `main` once `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are configured as repository Actions secrets.

# Aurora account API (Cloudflare Worker)

This is a separate Worker from the Discord bot Worker. Do not paste this over the Discord bot code.

## Required setup
1. Create a new Worker named `aurora-auth-api`.
2. Create a D1 database named `aurora-auth-db` and bind it to the Worker as `DB`.
3. Add Worker secrets: `RATE_LIMIT_SECRET` (at least 32 random bytes) and `RESEND_API_KEY`.
4. Add Worker variables: `EMAIL_FROM` (a sender address verified in Resend) and `APP_BASE_URL` (the HTTPS origin of this Worker, for example `https://aurora-auth-api.your-subdomain.workers.dev`).
5. Apply `schema.sql` to a new D1 database.
6. Apply `migrations/0002_email_verification_and_password_reset.sql` after the original schema. This adds the verification timestamp and one-time token table.
7. Deploy `index.js`.
8. Test `/health`, then configure the Worker's HTTPS URL in Aurora Launcher → Settings → Account API URL.

## Account flows
- Registration creates an inactive account and emails a one-time verification link. The user must verify before logging in. Verification links expire after 24 hours.
- Forgot password emails a one-time reset link. Reset links expire after one hour and revoke existing sessions.
- Passwords use PBKDF2-SHA-256 with a per-user random salt. Session tokens are random; only SHA-256 token hashes are stored in D1. The Electron launcher stores its session token using `safeStorage`.
- Login attempts and email actions share an IP rate limit of 10 requests per 15-minute window.

## Important
- Resend requires a verified sender domain/address. Email delivery will fail until `RESEND_API_KEY` and `EMAIL_FROM` are configured correctly.
- The Worker and D1 database are not deployed by editing this repository. Apply the migration before deploying the updated Worker.
- This is still a draft implementation and has not been security-reviewed or tested in a Windows build. Do not advertise it as production-ready. Email change, account deletion, MFA, monitoring, and abuse controls beyond the basic IP limit are not implemented.

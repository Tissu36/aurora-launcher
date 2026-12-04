# Aurora account API (Cloudflare Worker)

This is a separate Worker from the Discord bot Worker. Do not paste this over the Discord bot code.

## Required Cloudflare setup
1. Create a **new** Worker named `aurora-auth-api`.
2. Create a D1 database named `aurora-auth-db`.
3. In the Worker settings, add a D1 binding named `DB` pointing to that database.
4. Add a Worker secret named `RATE_LIMIT_SECRET` containing a long random value (at least 32 random bytes).
5. Run `schema.sql` against the D1 database.
6. Deploy `index.js`. Test `https://YOUR-WORKER.workers.dev/health`; it should return `{"ok":true,"service":"aurora-auth"}`.

The launcher must be configured with the deployed Worker URL in Settings → Account API URL.

## Security notes
- Passwords are never stored in plaintext; PBKDF2-SHA-256 is used with a per-account random salt and 310,000 iterations.
- Session tokens are random, only their SHA-256 hashes are stored in D1, and the desktop app stores its token using Electron safeStorage.
- Requests are rate-limited to 10 per source IP per 15-minute window using a keyed hash of the IP.
- The API currently supports registration, login, session lookup, and logout only.
- Email verification, password reset, account deletion, and production monitoring are not implemented yet. Do not advertise this as a finished public account service until those are added and tested.

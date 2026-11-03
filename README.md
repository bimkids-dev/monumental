# Bim Kids Platform

Node 24 / Express / SQLite website for discovering and managing Barbados kids camps.
The November release adds historical camp browsing with a default-on **Only Show Current
Camps** checkbox and clear ended badges. See `RELEASE-NOTES-2026-11-03.md` before deploying.
This package is based on the recovered September release; compare it with the current GitHub
version before upload so any later changes are retained. September security, data integrity
and email-delivery changes are documented in `RELEASE-NOTES-2026-09-07.md`.

## Run and test

```bash
npm ci
npm run build
npm start
```

Set environment variables using `.env.example` as a reference (the server does not automatically
load that file). On first boot, set ADMIN_EMAIL and a strong ADMIN_PASSWORD. Local development
without a Resend key logs test email links. Use synthetic details for testing.

`npm test` requires bash, curl, Python 3 with Pillow and Node 24. It runs isolated temporary
servers/databases, all seven existing suites, security regressions, archive regressions and
React render checks: 378 checks in total.

## Files

- `server.js`: Express API, authentication, ownership checks, SQLite migrations and SEO.
- `mailer.js`: encrypted persistent email queue and retries.
- `src/app.jsx`: React frontend source.
- `build.js`: compiles source to `public/app.js` and updates its version in `public/index.html`.
- `public/index.html`: HTML shell, styles and analytics loader.
- `seed-camps.json`, `seed-contacts.json`: initial listing data.
- `BIMKIDS-HANDOVER.md`: project context and operating constraints.

## Deployment

Upload the changed files together through the existing GitHub workflow. Use Node 24,
`npm ci && npm run build` as the build command and `npm start` as the start command.
The prebuilt bundle is included for hosts that start with `node server.js`.

Keep DATA_DIR on the existing persistent disk. Do not upload or erase production data, change
JWT_SECRET during this upgrade, or replace uploaded media. Back up the database and uploads before
applying migrations. The release ZIP contains code only, with no database or uploaded media.

Set NODE_ENV=production, APP_URL to the canonical HTTPS site, RESEND_API_KEY to the real key,
and EMAIL_FROM to a verified domain sender. Inspect Admin → Messages for saved contact submissions
and delivery failures. Failed emails retry within a 45-minute delivery window; expired account links
need a fresh request. Successful provider acceptance does not prove inbox delivery.

The November archive update adds no migrations, dependencies or environment variables.

For an upgrade from a version older than September: JWTs expire after 30 minutes and are revoked
when account credentials change. Existing sessions must sign in again. Previously approved, outstanding claim links are invalidated
and reset for admin review; review and reapprove legitimate requests. Migrations preserve listings,
accounts, leads and media. Deleted seed listings stay deleted after deletion under this release.

Live Render/DNS settings, domain redirects, backups and real inbox delivery were not modified or
verified here. The local browser connection was blocked, so live visual/mobile checks remain.

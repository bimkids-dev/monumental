# BimKids — 7 September 2026 fixed release

This is a code release for Adam to upload through the existing GitHub → Render workflow.
It has not been deployed. The original uploads are unchanged. The design, primary navigation
and parent/organiser journeys are retained.

## Deployment: read first

1. Keep a recoverable backup of the existing SQLite database and uploaded media using the
   established hosting backup procedure. Do not copy a live SQLite database without its WAL
   state; use SQLite's online backup facility or a consistent stopped-service snapshot.
2. Extract `BimKids_2026-09-07_Fixed.zip`. Upload the files listed below from `bimkids-platform/`
   into the matching paths in the existing repository, together in one commit. Do not upload
   the enclosing folder as a new nested project. Do not upload any database or `node_modules`.
3. Use Node **24.x**. Render build command: `npm ci && npm run build`; start command: `npm start`.
   `npm start` also builds, and the ZIP includes the generated bundle for direct `node server.js`
   startup. The runtime files must ship together: uploading only `server.js` will not work.
4. Preserve the existing persistent-disk `DATA_DIR`, `JWT_SECRET`, admin credentials and media.
   Set `NODE_ENV=production`. Check `APP_URL=https://bimkids.net`, the real `RESEND_API_KEY`, and a
   verified-domain `EMAIL_FROM`. `.env.example` is documentation; do not copy its dummy values
   over live settings. No real credentials are included in this release.
5. After deployment, sign in again, review pending claims, and check Admin → Messages for
   contact submissions and delivery failures. Test a legitimate enquiry and account link with
   controlled inboxes; confirm arrival, including spam folders. Check desktop/mobile browsing,
   filters → camp → Back, photo ordering, review toggles and password changes.

### One-time upgrade effects

- Existing JWT sessions are invalidated; users must sign in again.
- Outstanding claim setup links from the old implementation are invalidated. Previously
  approved claims return to pending review. Reapprove legitimate requests to issue safe links.
  Already transferred listings are not transferred again; stale claims are rejected.
- Accounts, listings, enquiries and media are retained. Migrations add security/delivery tables
  and session versions. A local upgrade from the original schema preserved all existing fields
  in the tested users, camps and leads tables.
- Intentional seed deletion is remembered from this release onward. Historical deletions cannot
  be inferred from the old database, so a previously deleted seed may still need deleting once
  after this upgrade. Future restarts will respect that deletion.

## Changed and new files to upload

Runtime/build files (all required together):

```
server.js
mailer.js
build.js
src/app.jsx
public/index.html
public/app.js
package.json
package-lock.json
```

Documentation/configuration reference:

```
.env.example
BIMKIDS-HANDOVER.md
README.md
RELEASE-NOTES-2026-09-07.md
```

Tests:

```
tests/analytics_tests.sh
tests/claim_tests.sh
tests/frontend_render.cjs
tests/full_check.sh
tests/imgads_tests.sh
tests/isolate.py
tests/july12_tests.sh
tests/mail_stub.cjs
tests/reviews_tests.sh
tests/run_all.sh
tests/security_regressions.py
tests/sqlite_fixture.py
tests/test_support.py
tests/wa_tests.sh
```

Other files in the ZIP are unchanged reference/project assets. No files need deleting.

## Fixes included

- Claim approval and completion recheck the actual owner and claim state, reject ineligible
  account collisions safely, close competing claims and use database transactions. A new
  claimant cannot overwrite an established organiser account or inherit unrelated enquiries.
- Async route failures reach a controlled JSON error handler instead of crashing Express.
- Password changes/resets and sensitive identity changes revoke stale sessions. Password changes
  issue a replacement session. Expiry prompts sign-in while retaining the mounted editor draft.
- Complete contact messages are stored before email delivery and visible in Admin Messages.
  Enquiry responses distinguish saved/queued from provider-accepted delivery.
- Email is queued durably with encrypted bodies, provider timeouts, bounded retries and visible
  failures. Attempts are capped at six within 45 minutes; admins can retry within that window.
  Sent/expired payloads are removed; delivery metadata is pruned after 30 days. Expired account
  links need a fresh request. Provider acceptance does not guarantee inbox arrival.
- User-controlled email HTML is escaped. Production email configuration failures queue visibly
  instead of printing sensitive account links as development mail.
- Deleted seed keys are retained through listing/account deletions and skipped at later startup.
- Review state reaches the dashboard correctly; verification rechecks publication/moderation,
  uses hashed tokens and expires after 24 hours. Legacy links are accepted only within that age.
- Enquiries preserve ages through 19 and reject invalid values. Dates are actual calendar dates;
  partial updates validate the final date pair. Lifecycle comparisons use Barbados dates.
- Public reads/actions share visibility rules; draft/disabled listings reject public enquiries.
- Photo ordering requires each existing photo exactly once. Organiser responses include owner
  contact/claim metadata. Dashboard notification URLs select the appropriate permitted tab.
- Unknown public pages return 404. Sensitive routes are uncached/unindexed with no referrer;
  analytics is suppressed there and the public analytics URL excludes query parameters.
- React is compiled/bundled locally; browser Babel/CDN React are removed. CSP is enabled.
  Lockfile dependencies are updated and the tested Node runtime requirement is explicit.
- Browse filters persist in parent state and shareable URLs. Pricing and media/publication
  wording now reflect actual behaviour. Protected document opening retains the user's click
  activation before its asynchronous fetch.
- The test runner isolates databases and fixtures, waits for readiness, reports failing exits,
  generates both image fixture sets and terminates only its own server processes.

## Verification

- Original suites: **301 passed, 0 failed** (131 core, 45 July, 26 claims, 19 ads,
  19 analytics, 17 WhatsApp, 44 reviews).
- New security/API regressions: **41 passed, 0 failed**, including simulated email outages,
  queued delivery across restart, competing claims, session revocation and deletion across restart.
- React render checks: **8 passed, 0 failed**, including teen-age options, dashboard deep links
  and restored browse parameters. These are render tests, not browser interactions.
- Original-schema upgrade exercise: **5 checks passed**, preserving account/camp/enquiry fields,
  invalidating legacy sessions and confirming database integrity/foreign keys.
- `npm run build` succeeded. `npm audit` reported **0 known vulnerabilities** for this lockfile
  on 7 September 2026. This result does not establish that the application is completely secure.
- All tests used disposable databases and synthetic identities; email was intercepted locally.

To rerun the shipped checks: Node 24, bash, curl, Python 3 and Pillow are required. Run
`npm ci`, `npm run build`, then `npm test`. The upgrade exercise additionally used the original
uploaded version as its starting server; it is distinct from the shipped repeatable test runner.

## Remaining follow-ups

The uploaded code cannot establish live Render/DNS/TLS settings, verified sender records, real
inbox delivery, GA4 property redaction, backups or restoration. Confirm those in the live services;
the www → apex redirect remains a hosting task. No production services were changed here.

The browser connection to the local test server was blocked, so no visual/mobile or keyboard
interaction pass is claimed. A comprehensive keyboard/accessibility pass (label associations,
modal focus management and focus restoration) remains follow-up work. Broader growth work such
as pagination, storage quotas, abandoned-upload cleanup and automated backup/restore monitoring
also remains; no speculative database rewrite or new primary user flows were introduced.

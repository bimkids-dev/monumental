# Bim Kids test suites

378 checks across ten suites. Server tests use isolated temporary projects and databases,
with synthetic identities and intercepted email. They never use production storage.

## Running them

Requires Node 24, Python 3 with Pillow, bash and curl.

```bash
npm ci
npm run build
npm test
```

The runner creates both image fixture sets, waits for server readiness and stops only the
processes it starts. A failure returns a nonzero exit code. Do not use broad process-kill
commands or point tests at a production `DATA_DIR`.

## The suites

| Suite | Checks | Covers |
|---|---|---|
| `full_check.sh` | 131 | Auth, camps, claims, leads, SEO, price units, output escaping |
| `july12_tests.sh` | 45 | Media handling, visibility rules, seasons |
| `claim_tests.sh` | 26 | Claim flow end to end |
| `imgads_tests.sh` | 19 | Image ads (600×600 validation, zones, approval) |
| `analytics_tests.sh` | 19 | View/share tracking, dedupe, Barbados day boundaries |
| `wa_tests.sh` | 17 | WhatsApp contact routing and number normalization |
| `reviews_tests.sh` | 44 | Reviews + parent recommendations |
| `security_regressions.py` | 41 | Ownership, sessions, private listings and encrypted email delivery |
| `camp_archive_regressions.py` | 15 | Current/archive visibility, inclusive Barbados dates, details and sitemap |
| `frontend_render.cjs` | 21 | Browse filters, historical date overlap, badges and URL restoration |

React render checks exercise the actual components but are not visual browser tests.
These suites ship with the project; the production server does not run or import them.

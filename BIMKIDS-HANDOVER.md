# Bim Kids — Developer Handover

**Purpose of this document:** everything a new AI assistant (or human developer) needs to
take over development of Bim Kids from a cold start. It is self-contained — it does not assume
access to any prior chat history, container, or memory. Read it top to bottom before touching code.

**Last updated:** 3 November 2026. Latest build: `BimKids_2026-11-03_Camp_Archive.zip`.

This release is tested locally and is not yet deployed. Read `RELEASE-NOTES-2026-11-03.md`
for the exact changed-file list. It was built from the recovered September package; the
October GitHub version has not been compared. Preserve any later repository changes when
integrating this update. `RELEASE-NOTES-2026-09-07.md` retains the earlier upgrade requirements.
The feature inventory below includes historical deployment information; November archive
behaviour becomes live only after deployment.

---

## 0. How to work on this project (read this first)

The developer (Adam) works with an AI assistant as sole developer. The working loop is:

1. Adam uploads the current build (a zip) plus the two live files (`server.js`, `public/index.html`).
2. The assistant makes changes **in a scratch copy**, never assuming the live files are a starting
   point to redesign — they are the current production state.
3. The assistant **runs the test suite** before packaging anything.
4. The assistant packages a new zip (named by date) and tells Adam **exactly which files changed**.
5. Adam uploads only the changed files to GitHub via the web UI; Render auto-deploys.

**What an AI assistant needs to do this well:** a code-execution / sandbox environment with Node.js,
the ability to run bash and the shell test scripts, and file up/download. If you (the assistant reading
this) do **not** have a sandbox that can run `node server.js` and `bash tests/run_all.sh`, say so plainly
to Adam — you can still read code and propose diffs, but you cannot verify them the way the previous
workflow did, and every change ships less safely. Do not pretend a change is tested if you could not run
the tests.

**Preferences Adam works to:** lead with the answer then a short reason; no flattery or padding; be
directly told when an idea is weak and given the better option; never guess a number — say where it
comes from instead; Caribbean/UK spelling, plain direct business tone in any copy. For data questions,
pull the actual figures before drawing conclusions and say when a sample is too small to act on.

---

## 1. What Bim Kids is

**bimkids.net** — a Barbados kids-camp discovery platform. Parents search camps by age, activity,
parish, price, season and date range; organizers claim and manage their own listings. Adam runs it
(marketing background, based in Barbados); his partner is co-founder. **~61 camps currently live.**

- **Repo:** github.com/bimkids-dev/bimkids-platform (private)
- **Hosting:** Render, **Hobby workspace plan** ($0/mo + compute; 5 GB bandwidth, 2 custom domains).
  Auto-deploys from GitHub.
- **Email:** Resend (transactional only).
- **Business model:** free listings forever. Revenue = Featured tier + 600×600 image ads, sold offline.

---

## 2. Architecture

A single Node 24 / Express app with SQLite:

- `server.js`: API, auth, schema/migrations, SEO and server-rendered discovery content.
- `mailer.js`: encrypted durable email queue, delivery attempts and retries.
- `src/app.jsx`: editable React 18 frontend source, preserving Island Sage styling and navigation.
- `public/index.html`: HTML shell, CSS and privacy-limited analytics loader.
- `build.js`: esbuild compilation; `public/app.js` is the generated local browser bundle.
- `npm run build` compiles JSX before shipping. `npm start` also builds automatically.
  Do not edit the generated bundle directly or restore browser Babel/CDN React.

Other files: `seed-camps.json` (array of camp records), `seed-contacts.json` (keyed by exact camp
name), `public/` assets, `tests/` (see §7).

- **DB:** SQLite via Node's built-in `node:sqlite`, stored at `DATA_DIR` (Render persistent disk
  `/var/data`).
- **Design language "Island Sage":** sage `#7A8B75`, sand, charcoal `#2E2E2E`, terracotta `#C96B4A`.
  Headings Plus Jakarta Sans, body Inter. Content container `.wrap` = max-width 1180px.

### Render environment variables (do not change casually)
```
JWT_SECRET          secret for signing auth tokens
DATA_DIR=/var/data  persistent disk path (DB + uploads live here)
ADMIN_EMAIL         seeds the admin account on first boot only
ADMIN_PASSWORD      seeds the admin password on first boot only (min 10 chars)
APP_URL=https://bimkids.net   full protocol, NO www, NO trailing slash
RESEND_API_KEY      Resend transactional email key
EMAIL_FROM          sender address — SEE §9, this is a known live issue
```
`APP_URL` feeds canonical tags, sitemap URLs, OG tags and every email link. A wrong value (e.g. a
www/non-www mismatch) breaks Search Console indexing. It has already caused an incident — leave it
exactly `https://bimkids.net`.

Note: `ADMIN_EMAIL`/`ADMIN_PASSWORD` only create the admin account the first time the DB is empty.
Admin notifications and login use the admin account's **current** email from the database, so if Adam
changes his admin login email in-app, notifications follow it automatically.

---

## 3. Deploy workflow (critical safety rules)

1. Change files in a scratch copy and test.
2. Adam uploads the changed files via the **GitHub web UI**.
3. Render auto-deploys; watch the deploy log for migration confirmation lines.

**Hard rules — a violation can destroy live data:**
- **Deploys replace code only.** The database and uploaded images live on Render's persistent disk
  and are never touched by a deploy. The zip deliberately contains **no `data/` folder**. Never upload
  a `data/` folder to GitHub. **Never wipe or reset the database** — all schema changes are done by
  in-place migrations that preserve data.
- Failed Render deploys don't take the site down; the previous version keeps serving. "Internal system
  error" on deploy is usually a transient Render-side issue — retry or clear build cache.

---

## 4. Feature inventory (all built, tested, live unless noted)

**Public site:** home with hero + full search card (search text, age, activity, parish, max price,
season, date range — identical filter set to /browse); browse with multi-select age/activity/parish,
price, season (summer/easter/christmas) and a "running between" date-range filter; camp listings
(description, typical day, what to bring, flyer, organizer, Leaflet map, photo gallery, similar camps);
compact camp cards; share button (native/WhatsApp/copy, tracked); server-injected Open Graph previews
so shared links unfurl with the flyer.

**November archive update (not yet deployed):** Browse has a checked-by-default **Only Show
Current Camps** checkbox. Unticking it includes ended camps, including those more than 30 days
old, and the date-range filter finds camps that overlap the selected period. Ended cards and
profiles carry a badge; profiles state that dates and prices are for reference. Camps remain
current through their end date in Barbados; upcoming and undated camps are included. Clear
filters restores current-only browsing. The checkbox and dates persist in the browse URL and
when returning from a listing. Homepage featured camps and similar suggestions stay current.

**Organizer profiles:** each **claimed** organizer has a public profile at `/organizers/:id` — profile
photo, contact name as the heading, organization name, an **About** free-text bio (credentials,
training, experience; links & profanity rejected), derived trust badges, and their other camps. Linked
from "Who runs it" on each listing. Unclaimed seed listings have **no** profile (404) — nobody has
verified or written anything about them.

**Contact & enquiries:** per-camp preferred contact method (Email or WhatsApp, one only). Claimed camps
use the organizer's stored choice (WhatsApp requires a verified phone); unclaimed fall back to the seed
directory details. WhatsApp uses click-to-chat (`wa.me`) with a prefilled message. All enquiries are
recorded as leads regardless of channel. **Enquiry emails to organizers set Reply-To to the enquiring
parent's address**, so the organizer can just hit Reply.

**Reviews & recommendations (two separate systems):**
- *Parent Recommended* — a one-tap "Recommend this camp" button (fills amber to "✓ You recommend this
  camp", with an "X people recommend this camp" count). No account. Keyed per browser (anonymous
  localStorage id), with an IP ceiling of 5 browsers per network per camp as the abuse bound.
- *Reviews* — text only, no stars. No account: submit with a display name + email, click the emailed
  link, publishes instantly. Guards: 24h per-email cooldown, per-camp IP cooldown, profanity filter,
  no links, rate limit, email ban list, Report button, per-camp on/off switch. Organizers get an email
  and can reply publicly once per review.

**Organizer accounts:** registration + email verification + password reset; every camp has an unclaimed
seed account; a **claim flow** converts it in place; admin-created camps are also claimable (admin never
owns listings); camp editor (all fields, seasons, preferred contact, price per week/day/programme); media
manager (up to 10 photos + flyer + banner, auto-compressed; **media recommended, never required**); phone
verification (admin-driven); Request Featured button.

**Admin console:** camps (create/edit/publish/delete, featured toggle, per-camp reviews on/off);
accounts; claims; reports; one-way admin→organizer messages; leads with done-tracking; analytics tab
(date ranges, per-camp views with deltas, shares, enquiries, conversion %, daily chart, pages,
referrers — anonymous, deduped per visitor per Barbados day); image ads (600×600, two-up); featured
requests panel; review moderation.

**Admin email notifications:** the admin's current login email is emailed on eight event types — new
claim, new organizer registration, new review published, review reported, listing reported, featured
request, contact form, and organizer-resolved-message. **Enquiries deliberately do NOT email admin**
(too noisy at volume — they live in the Leads tab). Helper is `notifyAdmin()`.

**SEO:** `robots.txt`; dynamic `/sitemap.xml`; per-route title + canonical; server-rendered camp AND
organizer content (see §5); JSON-LD (Organization + WebSite sitewide, Event + BreadcrumbList per camp);
real 404s for unknown slugs and for bare `/camps/`, `/organizers/`; GA4 installed (`G-8QXK2C06SL`).

---

## 5. Known issues & hard-won lessons (read before editing)

- **JSX is now compiled before deployment.** Edit `src/app.jsx`, run `npm run build`, and ship
  the generated bundle and updated HTML together.
- **`res.send()` string replacements must be functions.** Camp copy and prices contain `$`
  (e.g. "$350 BBD/week"). A literal `$&`/`$'`/`$1` in a JS replacement **string** splices in matched
  text. Always pass a function: `.replace(re, () => value)`. This bug has bitten before.
- **JSON-LD must escape `<`.** `JSON.stringify` escapes JSON but not HTML, so a camp field containing
  `</script>` used to break out of the `<script type="application/ld+json">` block and execute — a
  stored XSS. **Fixed** by replacing `<` with `\u003c` in the JSON-LD output. If you add any new
  `<script>`-embedded JSON, apply the same escape. (Regression-tested in `full_check.sh`.)
- **Render SQLite is stricter than local.** `PRAGMA writable_schema` / editing `sqlite_master` is
  blocked on Render and has crashed a deploy. To change a CHECK constraint, do a portable table rebuild
  (create new table → copy rows → drop old → rename). Proven examples are in server.js (priceUnit and
  recommendations migrations).
- **www vs non-www duplication (OPEN).** Google Search Console reports "Duplicate without user-selected
  canonical" because both `bimkids.net` and `www.bimkids.net` serve independently with no 301 between
  them. Canonical tags are a hint, not enforcement. **The fix is a Render/DNS-level redirect, not a code
  change.** Not yet done.
- **HSTS/cert errors can be network-specific.** A browser "Be careful, something doesn't look right"
  HSTS block with no bypass looks identical whether the cause is Render/DNS or a captive portal /
  intercepting proxy on the *visitor's* network. Confirm from outside the reporting device's network
  (change networks, use ssllabs.com/ssltest, or GSC crawl history) before assuming a Render-side cert
  failure. This has already been a false alarm once — the site was fine; the network was intercepting TLS.

---

## 6. Security posture

September fixes: claim isolation and collision handling, session revocation, escaped enquiry emails,
public visibility checks, expiring hashed review links, deleted-seed tombstones, durable encrypted
email delivery and CSP. Dependency audit returned zero known vulnerabilities for this lockfile on
7 September 2026. This is not a guarantee of complete security; production configuration and
visual/browser flows remain to be checked after deployment.

### Historical audit (18 August 2026)

An adversarial audit was run against a **local instance** (never the live site). Passing: SQL injection
(prepared statements throughout), JWT forgery (alg:none and weak-secret guesses rejected), privilege
escalation (mass-assigning `role:admin` at registration is ignored — role is forced to `camp`), IDOR /
cross-tenant access (organizers can't touch each other's camps, leads or private documents), admin-endpoint
authorization, login brute-force (rate-limited), and path traversal (static serving can't escape the
uploads dir). One real stored XSS was found (JSON-LD breakout, above) and fixed.

**Two open, non-urgent items:**
- Registration reveals whether an email already exists ("An account with this email already exists"),
  while login and forgot-password are properly generic. Minor user-enumeration vector. Fix: return the
  same generic message and email the existing user instead. UX tradeoff — Adam's call.
- Test the whole app for output-escaping whenever adding a new server-rendered surface; the XSS slipped
  through precisely because no test covered escaping. Four regression tests now exist — keep that habit.

---

## 7. Test suites

Live in `tests/` at the repo root. They ship in the zip but **Render never runs them** (nothing in
server.js references `tests/`, no test deps in package.json). **378 checks** cover the original
suites, security/API regressions, camp archives and React rendering. Server checks run against
the real server.js on a throwaway `DATA_DIR`.

| Suite | ~Tests | Covers |
|---|---|---|
| `full_check.sh` | 131 | Core: auth, camps, claims, leads, SEO surfaces, price units, **XSS/output escaping** |
| `july12_tests.sh` | 45 | Media, visibility rules, seasons |
| `claim_tests.sh` | 26 | Claim flow end-to-end |
| `imgads_tests.sh` | 19 | Image ads |
| `analytics_tests.sh` | 19 | View/share tracking, dedupe, day boundaries |
| `wa_tests.sh` | 17 | WhatsApp contact routing |
| `reviews_tests.sh` | 44 | Reviews + recommendations |
| `security_regressions.py` | 41 | Ownership, sessions, visibility, encrypted email delivery |
| `camp_archive_regressions.py` | 15 | Current/archive visibility, Barbados dates, detail pages, sitemap |
| `frontend_render.cjs` | 21 | Browse filters, archive badges, URL restoration and existing UI checks |

**Running them:** Node 24, Python 3 with Pillow, bash and curl are required.

```bash
npm ci
npm run build
npm test
```

The runner includes the 301 original checks, 41 focused security/API checks, 15 camp archive
checks and 21 React render checks. Every shell suite runs in an isolated temporary project/database, generates both fixture
sets, polls server readiness, stops only its own process and reports a nonzero exit on failure.
SQLite fixture writes use Node's SQLite implementation. Do not reintroduce broad process-kill
commands or tests pointed at production storage. Frontend render checks are not visual browser tests.


---

## 8. Key implementation facts (avoid re-learning these)

- **Slug generation** (`slugify` in server.js): lowercases, strips smart quotes/apostrophes, drops
  accented characters, replaces non-alphanumerics with hyphens, and appends `-2`, `-3`… on collisions
  (insertion order in `seed-camps.json` decides which wins). Replicate this exactly if generating
  external URLs (e.g. outreach links).
- **Seed data:** `seed-camps.json` is an array (order matters for slug collisions). `seed-contacts.json`
  is keyed by the exact camp-name string, with possibly-empty `email`/`phone`.
- **Adding camps:** append to `seed-camps.json`; a migration inserts only rows not already present
  (matched by a stable `seedKey`), so no wipe is needed and existing listings aren't duplicated.
- **`ORGANIZER_STATS_ENABLED = false`** in server.js — organizer-facing view stats are built but gated
  off. Don't reference organizer stats in any copy until this is flipped to true.
- **Trust badges are derived, never self-assigned:** Contact Verified = verified phone; CPR = a verified
  document on the account. Unclaimed seed accounts show no badges.
- **Public visibility** (`CAMP_PUBLIC_WHERE`): the owner must not be disabled, the camp must be
  published, and any configured media requirements must be satisfied. End dates do not make a
  published camp private. Details, organizer pages and the sitemap retain published archives.
- **Current camps** (`CAMP_CURRENT_WHERE`): end date is blank or on/after today's Barbados date.
  `/api/camps` defaults to current camps; `?includeEnded=1` explicitly includes archives. The
  frontend requests all public camps and applies the default-on current-only filter in Browse.
  Similar suggestions always use the current rule. No archive migration or new setting is needed.

---

## 9. Outstanding / next up (roughly prioritized)

1. **`EMAIL_FROM` deliverability (LIVE ISSUE, verify first).** The default is
   `Bim Kids <onboarding@resend.dev>` — Resend's shared sandbox domain, which has poor deliverability
   and may land organizer/parent mail in spam. Adam has since reported mail arriving from
   `notifications@bimkids.net`, which suggests `EMAIL_FROM` **is** set on Render — **confirm this in the
   Render dashboard** before assuming it's fine. If unset in production, delivery now queues visibly in Admin Messages; fix configuration promptly.
   The queue cannot compensate indefinitely for an invalid sender or missing credentials. Resend is transactional only; a separate `@bimkids.net` mailbox (Google Workspace / Zoho
   free tier) is the intended path for manual outreach, keeping Resend out of it. Merge SPF/DKIM/DMARC
   carefully if a new mail provider is added.
2. **www → non-www 301 redirect.** Render/DNS-level fix (§5). Clears the GSC duplicate-canonical report.
3. **Precompile JSX — completed in September.** Source is now `src/app.jsx`; run `npm run build`.
4. **"Submit a Camp" public form.** Strategic: shifts camp intake from manual hunting to inbound.
   (Current intake is manual: periodic WhatsApp group exports → extract → append to seed file. Scraping
   WhatsApp groups is ruled out — ToS + brand risk.)
5. **Flip `ORGANIZER_STATS_ENABLED` to true** when ready (a claim incentive: "see your views").
6. **Test isolation and both fixture generators — completed in September.**
7. **Registration email-enumeration hardening** (§6) — optional.
8. **Add organizer profiles to the sitemap** once a few have real About bios (thin pages risk soft 404s,
   so wait until there's content).
9. **Post-deploy SEO validation:** after any indexing-related change, run URL Inspection in Search
   Console on 2–3 camp pages to confirm Google sees the server-rendered content, then request indexing.
   Recovery is gradual (weeks, not days).
10. **Christmas campaign:** ~80% budget parents / ~20% organizers; boost roundups, not individual camps;
    late-Sept organizer burst → late-Oct/Nov parent push.

---

## 10. Files to hand over with this document

- This file (`BIMKIDS-HANDOVER.md`).
- The latest build zip (`BimKids_2026-11-03_Camp_Archive.zip` or newer) — the full project minus `node_modules`/`data`.
- If working file-by-file: use the exact changed-file list in the release notes; the server now
  requires `mailer.js`, and the frontend also needs its source, build script and generated bundle.

When a batch of changes ships, update this document's feature inventory (§4) and outstanding list (§9)
in the same pass — it's much cheaper than reconstructing context from scratch next time.

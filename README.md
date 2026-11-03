# Bim Kids Platform

One Node.js app that serves both the public site and a secure JSON API.
SQLite database (built into Node 18+ via `node:sqlite` — no native modules, nothing extra to install on the host).

## What's inside

```
server.js            The entire backend (API + static site serving)
seed-camps.json      53 real 2026 Barbados camps, loaded on first boot
public/index.html    The full React frontend (Island Sage design)
package.json         4 small dependencies, zero native builds
.env.example         Environment variables to set on your host
```

## Security model (tested)

- **Passwords** are hashed with bcrypt at 12 rounds (`bcryptjs`). Plaintext is never stored or logged. This is the standard, free best practice.
- **Sessions** are signed JWT tokens, 24-hour expiry. The signing secret comes from `JWT_SECRET` or is auto-generated once and kept in `DATA_DIR/jwt-secret.key`.
- **Ownership** is enforced server-side on every write: a camp account can only create, edit or delete its **own** listings. Admin can edit or delete **any** listing.
- **Trust controls are admin-only**: `featured` status and all verification badges are silently stripped from non-admin requests. Camps cannot self-award "Business Verified".
- **Admin account controls**: disable (account keeps data, listings vanish from the public site, login and existing tokens blocked immediately) or delete (account + listings removed permanently).
- **Email verification**: new organizer accounts must click an emailed link before they can sign in. Links are single-use, expire after 24 hours, and only a SHA-256 hash of each token is stored (a database leak can't be replayed).
- **Password reset**: self-service via emailed link — single-use, 1-hour expiry, same hashed-token storage. Completing a reset also invalidates any other outstanding links, and old passwords stop working immediately.
- **Brute-force protection**: login/registration/reset requests limited to 20 attempts per 15 minutes per IP; lead submissions to 30 per 15 minutes.
- **Login errors never reveal whether an email exists.**
- **SQL injection**: every query uses prepared statements; all input is validated and length-capped.
- **Headers**: helmet is on (CSP disabled because the SPA loads React from a CDN — see note below).
- Admin cannot disable or delete their own account (no lock-out foot-gun).

## Run locally

```bash
npm install
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=SomethingLong123 npm start
# open http://localhost:3000
```

First boot creates the admin account and seeds the 53 camps (owned by admin).
Delete `data/` to reset everything.

## Deploy (Render — free tier works)

1. Push this folder to a GitHub repo (private is fine).
2. In Render: **New → Web Service** → connect the repo.
   - Build command: `npm install`
   - Start command: `npm start`
3. Add a **Persistent Disk** (1 GB is plenty), mount path `/var/data`.
4. Environment variables:
   - `ADMIN_EMAIL` — your admin login email
   - `ADMIN_PASSWORD` — long password (10+ chars minimum, use more)
   - `DATA_DIR` — `/var/data`
   - `JWT_SECRET` — any long random string (`openssl rand -hex 48`)
5. Deploy. Your site is live at `https://your-app.onrender.com`.

Railway is nearly identical (add a Volume, point `DATA_DIR` at its mount path).

**Important:** without a persistent disk, the database resets on every deploy.
The `DATA_DIR` env var pointed at the mounted disk is what makes data permanent.

## Embed in Wix

1. In the Wix editor: **Add → Embed Code → Embed a site (iframe)**.
2. Enter your Render URL.
3. Stretch to full width; set a generous height (or use Wix's full-page embed).

Because the entire app (browse, camp profiles, sign-in, dashboards) lives at one
URL, a single iframe carries everything. You can also skip Wix entirely and point
a subdomain (e.g. `camps.yourdomain.com`) straight at Render — Render supports
custom domains with free SSL.

## Email setup (verification + password reset)

The platform sends two kinds of email: account verification and password reset.
It uses **Resend** (free tier: 3,000 emails/month, no card needed).

1. Sign up at resend.com and create an **API Key**.
2. Set these environment variables on Render:
   - `RESEND_API_KEY` — the key
   - `APP_URL` — your live site URL (links in emails point here)
   - `EMAIL_FROM` — the sandbox `Bim Kids <onboarding@resend.dev>` only delivers
     to your own Resend account email. For real organizers, add and verify your
     domain in Resend (Settings -> Domains, add two DNS records), then use
     something like `Bim Kids <hello@yourdomain.com>`.
3. Redeploy.

**Dev mode:** if `RESEND_API_KEY` is empty, nothing is sent — each email's
content and link are printed to the server log instead, so you can test the
whole flow locally (or on Render, via the Logs tab) before configuring Resend.

The admin account (created from env vars) is pre-verified. Any accounts that
existed before this feature are grandfathered as verified by the automatic
database migration.

## Advertising ("Advertise with us")

Image ads — standard 300×600 (IAB Half Page, same as a vertical Google display
ad) — across three zones, each an independent rotating pool:

- **Homepage** — one slot above the parish band
- **Search results** — one slot inline after the sixth camp card
- **Camp profile pages** — one slot below each camp's organizer section

Each zone holds up to **5 concurrently active ads**; every page load randomly
picks one from that zone's pool, so five advertisers share a zone's impressions
roughly equally. Advertisers can buy one zone, any combination, the **all-three
bundle**, or **Exclusive** — which requires every slot to be free and then takes
over every zone site-wide. The pool caps and exclusivity rules are enforced by
the server at activation time; the Admin Console's Ads tab shows live pool
usage (e.g. "Search 3/5 slots used").

Flow: business submits via **Advertise with us** (footer, or the small link
under any ad) with their contact details, link, chosen placements and their
300×600 artwork (PNG/JPEG, under 1.5 MB — dimensions are enforced on upload,
both in the browser and again on the server by inspecting the actual file
bytes). It lands in the Ads tab as *pending* with a preview. You arrange
payment offline (Stripe isn't available to Barbados businesses), then approve
with a 30/60/90-day duration. Ads auto-expire, can be ended early or
re-activated, and click counts are tracked per ad for reporting to advertisers.

Safety: uploads are byte-inspected (a script renamed to .png is rejected),
links must be http/https (no script injection), advertiser contact details are
never exposed in the public API, and deleting an ad removes its image from disk.

## Claiming a listing

The 53 seeded camps were built from flyers, not organizer submissions — there's
no email on file to auto-verify against. So claiming is admin-mediated:

1. On any unclaimed camp's profile page, a banner reads "Is this your camp?"
   Anyone can click **Claim this listing** and submit their name, email, phone,
   and how they're connected to the camp.
2. It lands in your Admin Console's **Claims** tab as *pending*.
3. You review it — since you know these businesses, you're the trust check. No
   automated matching happens; use your judgment.
4. **Approve** sends the requester an email with a secure link to set a
   password. Ownership only transfers once they click it and prove they
   control that inbox — approval alone doesn't hand over the listing.
   - Exception: if the email already belongs to a verified Bim Kids account,
     the transfer happens immediately on approval (they've already proven that
     inbox once).
5. **Reject** sends a polite notice and leaves the listing unclaimed.

Once claimed, the organizer manages that listing exactly like any other
account — full edit access to their own camp, no access to anyone else's.
Admin retains edit access to every listing regardless of claim status.

## What's new in the July 12 build

**Camp URLs.** Every camp now has a permanent, shareable URL like `/camps/ocean-explorers`.
These can be opened, refreshed, bookmarked and shared directly. Organizer profiles live
at `/organizers/<id>`, and there are `/about` and `/faq` pages (FAQ is linked quietly in
the footer, not the main nav).

**Mobile.** A full density pass so the site no longer feels oversized on phones — tighter
padding, smaller hero/type, horizontally scrollable admin tables, and a fix for the phone
input field breaking its bounds.

**Camp lifecycle.** Camps carry real start/end dates (validated — no more free-text junk).
After the end date a "Camp ended" tab shows on the listing; 30 days after the end date the
camp drops out of search until the organizer updates the date. Nothing is deleted.

**Photos & media.** Organizers upload a profile photo (required before listing), 3–10 camp
photos (2 MB each, reorderable, click to enlarge), a flyer (shown prominently), and an
optional banner for the listing header. Files live in a per-organizer folder and are removed
from disk when deleted. Organizer-created camps stay hidden from search until they have at
least 3 photos and a flyer.

**Account self-service.** Organizers can change their login email (confirmed via a link to
the new address), change their organization name (which clears any Business Verified badge and
lets them re-request verification), upload private documents (CPR/First Aid/qualifications,
kept on file for the Bim Kids team only), request a verification review, and delete their own
account (password + typed DELETE + emailed confirmation link + a final "account deleted" email).

**Enquiries.** The Request Information form now takes a number of children (1–5+) and each
child's age (0–15). A copy of every enquiry is emailed to the camp's own address while also
being recorded on Bim Kids. Only camps whose owner is verified can receive enquiries.

**Admin.** New Log tab shows every change made on the site, text-only, with the organizer's
name and admin changes marked as Admin, filterable by date range. The Accounts tab now shows
verified/unverified status, registration date & time, each account's camp names (not just a
count), a document viewer, and a verification-requested flag. Disabling an account takes a
reason and emails the organizer; deleting emails them too. Claims show a direct link to the
camp and a ✓/✗ on whether the claimant's email matches an email found in the listing.

**Security & housekeeping.** All accounts auto-log-out after 30 minutes. Date fields and
other inputs are validated server-side. The "Parent Recommended" badge and the favourite-star
were removed. The Advertise submission now re-encodes artwork client-side to avoid the
intermittent network error on large images.

## Day-to-day## Day-to-day

- **You (admin):** sign in via *Organizer Sign In* with your `ADMIN_EMAIL`. You get the Admin Console: all listings (edit anything, star = featured), all enquiries, and the Accounts tab (disable / enable / delete organizer accounts).
- **Camp organizers:** register via *List Your Camp*, then manage only their own listings and see only their own enquiries. They cannot set badges or featured status — those are yours.
- **Parents:** browse and send enquiries; no account needed.
- The 53 seeded camps belong to the admin account. When a real organizer registers and adds their own listing, delete your seeded duplicate from the console.

## Notes & honest limits

- **CSP is disabled** because the frontend loads React/Babel from a CDN and uses inline scripts. Acceptable for launch; tightening it would mean pre-building the frontend.
- Node prints an `ExperimentalWarning` for `node:sqlite` — harmless, it's stable in practice on Node 22.
- Keep `ADMIN_PASSWORD` long and unique. Anyone with it controls every listing.

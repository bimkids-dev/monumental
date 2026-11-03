# BimKids — 3 November 2026 camp archive update

Browse now starts with **Only Show Current Camps** checked. Unticking it includes ended
camps, and the existing date-range search can find camps from the selected past period.
Ended listings have a prominent badge and remain available as historical references.

This release is tested locally and has not been deployed. Its starting point is the recovered
`BimKids_2026-09-07_Fixed.zip`. The October 21 GitHub version has not been inspected or compared,
so this package is not evidence that all subsequent repository changes are included. Compare
the four runtime files below with the current repository and retain any later changes before
uploading. The older September release notes remain included for upgrade context.

## Behaviour

- The browse checkbox is on by default. Clear filters restores that default.
- Unticking it shows current and ended published camps, subject to all other filters.
- Date searching uses overlap: a camp matches when any of its dates fall within the chosen
  period, including the start and end boundaries. Untick the checkbox to search past camps.
- Ended cards say **Ended**; camp profiles and server-rendered pages say **Camp ended** and
  explain that the dates and prices are for reference.
- A camp is current through the end of its end date in Barbados. Upcoming camps and camps
  without an end date remain current.
- The checkbox and date filters persist in shareable browse URLs, on refresh and when returning
  from a camp profile. `onlyCurrent=false` in the URL opts into archives.
- Published camps no longer disappear after 30 days. Their pages, organizer listings and
  sitemap entries remain available. Homepage featured camps and similar suggestions stay current.
- Draft camps, disabled owners and listings failing configured media requirements stay private.

## Changed files relative to the September package

Upload these four runtime files together, at the matching paths in the existing repository:

```text
server.js
src/app.jsx
public/index.html
public/app.js
```

Documentation and test changes, also included:

```text
BIMKIDS-HANDOVER.md
README.md
RELEASE-NOTES-2026-11-03.md                  (new)
tests/README.md
tests/camp_archive_regressions.py            (new)
tests/frontend_render.cjs
tests/july12_tests.sh
tests/run_all.sh
```

The archive contains the complete project, including unchanged supporting files. Extract the
`bimkids-platform` folder and use its contents; do not create another nested project folder.
`public/app.js` is generated from `src/app.jsx`. Rebuild with `npm run build` after merging any
source changes, and include the regenerated bundle and HTML hash in the same commit.

This feature adds no dependencies, environment variables or database migrations. Preserve the
existing runtime files, configuration and persistent data. If the deployed site predates the
September architecture, use the complete September runtime/build file list and upgrade notes;
the four-file list above describes only this November change relative to that package.

The public list API defaults to current camps. `GET /api/camps?includeEnded=1` explicitly returns
published archives too. The frontend uses this endpoint so toggling the checkbox is immediate.

## Validation

- `npm run build` passed.
- `npm test`: **378 passed, 0 failed** — 301 original checks, 41 security/API regressions,
  15 archive regressions and 21 React render checks.
- Nine additional DOM interaction checks passed for checkbox clicks, historical dates,
  archive badges, profile navigation, Back, refresh, URL restoration and Clear filters.
  These ran against the actual React app with synthetic API responses in jsdom; no production
  dependency was added. They do not establish visual browser behaviour.
- Archive API tests include drafts/disabled owners, Barbados midnight boundaries, old listings,
  direct links, organizer pages, sitemap and persistence after restart.
- All server tests used disposable databases and intercepted email. No live data or settings
  were changed. The local browser connection was unavailable, so visual desktop/mobile QA
  remains to be completed after deployment.

## Quick check after deployment

1. Open Browse with a clean URL: the checkbox is checked and ended camps are hidden.
2. Untick it: ended camps appear with badges. Choose a past period and confirm the matching camps.
3. Open an ended camp: its badge and reference notice are visible. Go back: the search is retained.
4. Refresh the archive search, then clear filters: the checkbox returns to checked.
5. Check the checkbox, badge and date inputs on desktop and mobile.

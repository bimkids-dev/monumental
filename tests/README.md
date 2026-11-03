# Bim Kids test suites

297 tests across seven suites. They run against the real `server.js` on a throwaway
`DATA_DIR`, so they never touch development or production data.

## Running them

```bash
python3 tests/make_fixtures.py     # once per machine — writes /tmp/imgs.json
bash tests/run_all.sh              # everything, sequentially
```

Or one at a time from the repo root:

```bash
bash tests/full_check.sh
```

## The suites

| Suite | Tests | Covers |
|---|---|---|
| `full_check.sh` | 127 | Auth, camps, claims, leads, SEO surfaces, price units |
| `july12_tests.sh` | 45 | Media handling, visibility rules, seasons |
| `claim_tests.sh` | 26 | Claim flow end to end |
| `imgads_tests.sh` | 19 | Image ads (600×600 validation, zones, approval) |
| `analytics_tests.sh` | 19 | View/share tracking, dedupe, Barbados day boundaries |
| `wa_tests.sh` | 17 | WhatsApp contact routing and number normalization |
| `reviews_tests.sh` | 44 | Reviews + parent recommendations |

## Rules that save time

**Kill stray servers in a separate command before running.** Chaining `pkill` with the
suite returns -1 and the kill doesn't land:

```bash
pkill -f "node server.js"    # its own command
sleep 2
bash tests/full_check.sh     # then run
```

A suite returning all-empty results, or failing en masse, is almost always a leftover
server holding the port — **rerun clean before debugging anything.** This has cost real
time more than once.

**Boot wait is 5.5s.** The server runs several migrations at startup. Suites that wait
less produce phantom failures where early tests fail and later ones pass.

**Fixtures.** `make_fixtures.py` generates `/tmp/imgs.json` (base64 PNGs plus a minimal
PDF for reject-testing). `full_check.sh` and `july12_tests.sh` need it; `imgads_tests.sh`
generates its own images inline.

## Note on the runtime

These files ship inside the repo so they survive container resets, but Render never runs
them — nothing in `server.js` references `tests/`, and no test dependency is in
`package.json`. They add a few KB to the deploy and nothing else.

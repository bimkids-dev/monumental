#!/bin/bash
if [ -z "${BIMKIDS_TEST_CHILD:-}" ]; then
  python3 "$(dirname "$0")/isolate.py" "$0"
  exit $?
fi
wait_ready(){
  for i in $(seq 1 200); do
    kill -0 "$1" 2>/dev/null || { echo "Server exited during startup" >&2; exit 1; }
    curl -sf "http://localhost:$2/api/camps" >/dev/null && return
    sleep 0.1
  done
  echo "Server readiness timed out" >&2; exit 1
}
trap 'for pid in ${SRV:-} ${SRV2:-}; do kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; done' EXIT
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
rm -rf /tmp/an && mkdir -p /tmp/an
DATA_DIR=/tmp/an ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3360 node server.js > /tmp/an.log 2>&1 &
SRV=$!; wait_ready "$SRV" 3360
B=localhost:3360; J='Content-Type: application/json'
pass=0; fail=0
jq(){ python3 -c "import json,sys; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
chk(){ if [ "$1" == "$2" ]; then echo "  ✓ $3"; pass=$((pass+1)); else echo "  ✗ $3 — expected [$2] got [$1]"; fail=$((fail+1)); fi; }

TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}'|jq "d['token']")
CID=$(curl -s $B/api/camps|jq "d['camps'][0]['id']")
V1="aaaaaaaaaaaaaaaaaaaaaaaa"; V2="bbbbbbbbbbbbbbbbbbbbbbbb"
TODAY=$(python3 -c "import time,datetime; print((datetime.datetime.utcnow()-datetime.timedelta(hours=4)).strftime('%Y-%m-%d'))")

echo "=== DEDUPE ==="
for i in 1 2 3 4 5; do curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V1\",\"events\":[{\"kind\":\"camp\",\"target\":\"$CID\"}]}" >/dev/null; done
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[c['views'] for c in d['camps'] if c['id']==$CID][0]")
chk "$N" 1 "five refreshes from one visitor = 1 view"
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V2\",\"events\":[{\"kind\":\"camp\",\"target\":\"$CID\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[c['views'] for c in d['camps'] if c['id']==$CID][0]")
chk "$N" 2 "second visitor makes it 2"

echo "=== DAY BOUNDARY ==="
YDAY=$(python3 -c "import datetime; print((datetime.datetime.utcnow()-datetime.timedelta(hours=4)-datetime.timedelta(days=1)).strftime('%Y-%m-%d'))")
python3 - <<PYEOF
import sqlite_fixture as sqlite3
db=sqlite3.connect('/tmp/an/bimkids.db')
db.execute("INSERT OR IGNORE INTO analytics_events (kind,target,visitorId,day) VALUES ('camp','$CID','$V1','$YDAY')")
db.commit()
PYEOF
N=$(curl -s "$B/api/admin/analytics?from=$YDAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[c['views'] for c in d['camps'] if c['id']==$CID][0]")
chk "$N" 3 "same visitor yesterday counts separately (2-day range = 3)"
DAYS=$(curl -s "$B/api/admin/analytics?from=$YDAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "len(d['daily'])")
chk "$DAYS" 2 "daily series has both days"

echo "=== PAGES / REFS ==="
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V1\",\"events\":[{\"kind\":\"page\",\"target\":\"home\"},{\"kind\":\"ref\",\"target\":\"instagram.com\"}]}" >/dev/null
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V1\",\"events\":[{\"kind\":\"page\",\"target\":\"home\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[p['views'] for p in d['pages'] if p['page']=='home'][0]")
chk "$N" 1 "page views deduped too"
R=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[r['ref'] for r in d['refs']][0]")
chk "$R" "instagram.com" "referrer recorded"

echo "=== JUNK REJECTED ==="
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V2\",\"events\":[{\"kind\":\"page\",\"target\":\"evil-page\"},{\"kind\":\"camp\",\"target\":\"999999\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "len([p for p in d['pages'] if p['page']=='evil-page'])")
chk "$N" 0 "unknown page names ignored"
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"badvid!\",\"events\":[{\"kind\":\"page\",\"target\":\"browse\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "len([p for p in d['pages'] if p['page']=='browse'])")
chk "$N" 0 "malformed visitor id ignored"
curl -s -X POST $B/api/track -H "$J" -A "Googlebot/2.1" -d "{\"vid\":\"cccccccccccccccccccccccc\",\"events\":[{\"kind\":\"camp\",\"target\":\"$CID\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[c['views'] for c in d['camps'] if c['id']==$CID][0]")
chk "$N" 2 "bot user-agents don't count"

echo "=== ACCESS CONTROL ==="
C=$(curl -s -o /dev/null -w "%{http_code}" "$B/api/admin/analytics" )
chk "$C" 401 "analytics requires auth"
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"o@an.bb","password":"OrgPassword2026!","organizerName":"AnOrg"}' >/dev/null
VT=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/an.log|tail -1|sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$VT">/dev/null
TO=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"o@an.bb","password":"OrgPassword2026!"}'|jq "d['token']")
C=$(curl -s -o /dev/null -w "%{http_code}" "$B/api/admin/analytics" -H "Authorization: Bearer $TO")
chk "$C" 403 "organizers cannot access admin analytics"
C=$(curl -s -o /dev/null -w "%{http_code}" "$B/api/my/stats" -H "Authorization: Bearer $TO")
chk "$C" 403 "organizer stats gated off (feature flag)"
C=$(curl -s "$B/api/admin/analytics?from=2026-09-01&to=2026-08-01" -H "Authorization: Bearer $TA"|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "backwards range rejected"

echo "=== SHARES ==="
for i in 1 2 3; do curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V1\",\"events\":[{\"kind\":\"share\",\"target\":\"$CID\"}]}" >/dev/null; done
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[c.get('shares') for c in d['camps'] if c['id']==$CID][0]")
chk "$N" 1 "three share taps from one visitor = 1 share"
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V2\",\"events\":[{\"kind\":\"share\",\"target\":\"$CID\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "[c.get('shares') for c in d['camps'] if c['id']==$CID][0]")
chk "$N" 2 "second visitor's share counts"
curl -s -X POST $B/api/track -H "$J" -d "{\"vid\":\"$V2\",\"events\":[{\"kind\":\"share\",\"target\":\"999999\"}]}" >/dev/null
N=$(curl -s "$B/api/admin/analytics?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "sum(c.get('shares',0) for c in d['camps'])")
chk "$N" 2 "share for a non-existent camp ignored"

echo "=== OLD-TABLE MIGRATION ==="
kill $SRV 2>/dev/null; sleep 1
rm -rf /tmp/anmig && mkdir -p /tmp/anmig
python3 - <<PYEOF3
import sqlite_fixture as sqlite3
db=sqlite3.connect('/tmp/anmig/bimkids.db')
db.execute('''CREATE TABLE analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('camp','page','ref')),
  target TEXT NOT NULL, visitorId TEXT NOT NULL, day TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(kind, target, visitorId, day))''')
db.execute("INSERT INTO analytics_events (kind,target,visitorId,day) VALUES ('camp','1','x'*24,'2026-07-10')")
db.commit()
PYEOF3
DATA_DIR=/tmp/anmig ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3361 node server.js > /tmp/anmig.log 2>&1 &
SRV2=$!; wait_ready "$SRV2" 3361
grep -q "rebuilt to accept share events" /tmp/anmig.log && { echo "  ✓ old table migrated on boot"; pass=$((pass+1)); } || { echo "  ✗ migration didn't run"; fail=$((fail+1)); }
OLD=$(python3 -c "
import sqlite_fixture as sqlite3
db=sqlite3.connect('/tmp/anmig/bimkids.db')
print(db.execute(\"SELECT COUNT(*) FROM analytics_events WHERE kind='camp'\").fetchone()[0])")
chk "$OLD" 1 "pre-migration data preserved"
CID2=$(curl -s localhost:3361/api/camps|jq "d['camps'][0]['id']")
curl -s -X POST localhost:3361/api/track -H "$J" -d "{\"vid\":\"$V1\",\"events\":[{\"kind\":\"share\",\"target\":\"$CID2\"}]}" >/dev/null
NS=$(python3 -c "
import sqlite_fixture as sqlite3
db=sqlite3.connect('/tmp/anmig/bimkids.db')
print(db.execute(\"SELECT COUNT(*) FROM analytics_events WHERE kind='share'\").fetchone()[0])")
chk "$NS" 1 "share events accepted after migration"
kill $SRV2 2>/dev/null

echo ""
echo "ANALYTICS RESULT: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

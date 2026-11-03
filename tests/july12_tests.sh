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
rm -rf data/*
ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3301 node server.js > /tmp/srv.log 2>&1 &
SRV=$!; wait_ready "$SRV" 3301
B=localhost:3301; J='Content-Type: application/json'
pass=0; fail=0
chk(){ if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  ✓ $3"; else fail=$((fail+1)); echo "  ✗ $3 — expected [$2] got [$1]"; fi; }
PHOTO=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['photo'])")
FLYER=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['flyer'])")
BANNER=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['banner'])")
AVATAR=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['avatar'])")
PDF=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['pdf'])")
jq(){ python3 -c "import json,sys;d=json.load(sys.stdin);print($1)"; }

# Fixture camp dates are relative to today, not hardcoded: a fixed endDate
# silently expires and then cascades into ~16 failures across the visibility,
# media, leads and badge sections once the date passes.
FIX_START=$(python3 -c "import datetime;print((datetime.date.today()-datetime.timedelta(days=30)).isoformat())")
FIX_END=$(python3 -c "import datetime;print((datetime.date.today()+datetime.timedelta(days=120)).isoformat())")

TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}' | jq "d['token']")

echo "=== SLUGS & URLS ==="
CID=$(curl -s $B/api/camps | jq "d['camps'][0]['id']")
SLUG=$(curl -s $B/api/camps | jq "d['camps'][0]['slug']")
chk "$([ -n "$SLUG" ] && echo ok)" ok "seeded camp has a slug ($SLUG)"
GOT=$(curl -s $B/api/camps/slug/$SLUG | jq "d['camp']['id']")
chk "$GOT" "$CID" "fetch by slug returns the same camp"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/camps/slug/does-not-exist-xyz)
chk "$C" 404 "unknown slug 404s"

echo "=== DATE VALIDATION ==="
# register + verify an organizer
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"org@camp.bb","password":"OrgPassword2026!","organizerName":"Test Org","contactName":"Tess"}' >/dev/null
VT=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/srv.log | tail -1 | sed 's/.*token=//')
curl -s "$B/api/auth/verify-email?token=$VT" >/dev/null
TO=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"org@camp.bb","password":"OrgPassword2026!"}' | jq "d['token']")
# profile photo is now OPTIONAL — camp create should succeed without one
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"No Photo Camp"}')
chk "$C" 201 "camp create works WITHOUT profile photo (now optional)"
curl -s -X POST $B/api/me/photo -H "$J" -H "Authorization: Bearer $TO" -d "{\"image\":\"$AVATAR\"}" >/dev/null
# bad date rejected
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"Bad Date Camp","startDate":"not-a-date"}' | jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "invalid startDate rejected: $C"
# end before start rejected
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"Reversed","startDate":"2026-08-01","endDate":"2026-07-01"}' | jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "end-before-start rejected"
# good camp
NEWID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Ocean Explorers\",\"startDate\":\"$FIX_START\",\"endDate\":\"$FIX_END\",\"desc\":\"contact us at reef@camp.bb\"}" | jq "d['camp']['id']")
# new organizer camps start as DRAFTS — publish for the visibility tests below
curl -s -X PUT $B/api/my/camps/$NEWID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
chk "$([ -n "$NEWID" ] && echo ok)" ok "valid camp created (#$NEWID)"
NSLUG=$(curl -s $B/api/camps/$NEWID -H "Authorization: Bearer $TO" | jq "d['camp']['slug']" 2>/dev/null)
chk "$NSLUG" "ocean-explorers" "new camp gets readable slug"

echo "=== MEDIA NEVER REQUIRED (recommended only) ==="
# a bare organizer camp — zero photos, zero flyer — is publicly visible once published
VIS=$(curl -s $B/api/camps | jq "any(c['id']==$NEWID for c in d['camps'])")
chk "$VIS" "True" "published organizer camp visible with NO photos and NO flyer"
# media still uploads fine (for the rest of the suite)
for i in 1 2 3; do curl -s -X POST $B/api/my/camps/$NEWID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"photo\",\"image\":\"$PHOTO\"}" >/dev/null; done
curl -s -X POST $B/api/my/camps/$NEWID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"flyer\",\"image\":\"$FLYER\"}" >/dev/null
VIS=$(curl -s $B/api/camps | jq "any(c['id']==$NEWID for c in d['camps'])")
chk "$VIS" "True" "still visible after adding media"

echo "=== MEDIA LIMITS & CLEANUP ==="
NP=$(curl -s $B/api/camps/$NEWID | jq "len(d['camp']['photos'])")
chk "$NP" 3 "3 photos present"
# add up to 10, then 11th rejected
for i in 4 5 6 7 8 9 10; do curl -s -X POST $B/api/my/camps/$NEWID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"photo\",\"image\":\"$PHOTO\"}" >/dev/null; done
C=$(curl -s -X POST $B/api/my/camps/$NEWID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"photo\",\"image\":\"$PHOTO\"}" | jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "11th photo rejected (max 10)"
# spoofed type rejected
C=$(curl -s -X POST $B/api/my/camps/$NEWID/media -H "$J" -H "Authorization: Bearer $TO" -d '{"kind":"photo","image":"data:image/png;base64,bm90YXJlYWxpbWFnZQ=="}' | jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "corrupt/spoofed image rejected"
# delete a photo -> file removed from disk
FIRST=$(curl -s $B/api/camps/$NEWID | jq "d['camp']['photos'][0]" | sed 's#/uploads/##')
curl -s -X DELETE "$B/api/my/camps/$NEWID/media?kind=photo&file=$FIRST" -H "Authorization: Bearer $TO" >/dev/null
test -f "data/uploads/$FIRST" && echo "  ✗ file still on disk" && fail=$((fail+1)) || { echo "  ✓ deleted photo removed from disk"; pass=$((pass+1)); }
# reorder
P=$(curl -s $B/api/camps/$NEWID | jq "json.dumps(d['camp']['photos'])")
REV=$(python3 -c "import json;a=json.loads('$P');a.reverse();print(json.dumps(a))")
C=$(curl -s -o /dev/null -w "%{http_code}" -X PUT $B/api/my/camps/$NEWID/photo-order -H "$J" -H "Authorization: Bearer $TO" -d "{\"photos\":$REV}")
chk "$C" 200 "photo reorder accepted"

echo "=== ENDED / INACTIVE VISIBILITY ==="
# The API now (correctly) forbids SETTING a past end date, so to test the read-side
# visibility filter we write a past end date directly into the DB, the way an
# organically-aged camp would reach this state over time.
python3 -c "
from pathlib import Path
import sqlite_fixture as sqlite3
db=sqlite3.connect('data/bimkids.db')
db.execute(\"UPDATE camps SET endDate='2020-01-01' WHERE id=$NEWID\")
db.commit(); db.close()
"
ENDED=$(curl -s $B/api/my/camps -H "Authorization: Bearer $TO" | jq "next(c['ended'] for c in d['camps'] if c['id']==$NEWID)")
chk "$ENDED" "True" "past end date sets ended=true (read-side)"
VIS=$(curl -s $B/api/camps | jq "any(c['id']==$NEWID for c in d['camps'])")
chk "$VIS" "False" "ended camp hidden from default current search"
# update end date to a valid FUTURE date -> visible again
curl -s -X PUT $B/api/my/camps/$NEWID -H "$J" -H "Authorization: Bearer $TO" -d "{\"endDate\":\"$FIX_END\"}" >/dev/null
VIS=$(curl -s $B/api/camps | jq "any(c['id']==$NEWID for c in d['camps'])")
chk "$VIS" "True" "updating end date to the future restores visibility"

echo "=== LEADS: CHILDREN + VERIFIED GATE + COPY ==="
# lead to verified org camp works
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/leads -H "$J" -d "{\"campId\":$NEWID,\"name\":\"Parent P\",\"email\":\"p@par.com\",\"childrenCount\":\"2\",\"ages\":[6,9]}")
chk "$C" 201 "lead to verified-owner camp accepted"
LA=$(curl -s $B/api/my/leads -H "Authorization: Bearer $TO" | jq "d['leads'][0]['childAge']")
chk "$LA" "2 children, ages 6, 9" "children count + ages recorded"
grep -q "New enquiry: Ocean Explorers" /tmp/srv.log && { echo "  ✓ enquiry email copied to camp owner"; pass=$((pass+1)); } || { echo "  ✗ no owner copy email"; fail=$((fail+1)); }
# create an UNVERIFIED org and camp -> its leads are gated
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"unv@camp.bb","password":"UnvPassword2026!","organizerName":"Unv Org"}' >/dev/null; UVT=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/srv.log | tail -1 | sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$UVT" >/dev/null
# Seed camps are now individual UNCLAIMED accounts. A seed camp accepts enquiries
# only if it has a directory email on file; otherwise the request is blocked (button greyed).
ENABLED_ID=$(curl -s $B/api/camps | python3 -c "import json,sys; print(next((c['id'] for c in json.load(sys.stdin)['camps'] if c['requestsEnabled']), 0))")
DISABLED_ID=$(curl -s $B/api/camps | python3 -c "import json,sys; print(next((c['id'] for c in json.load(sys.stdin)['camps'] if not c['requestsEnabled']), 0))")
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/leads -H "$J" -d "{\"campId\":$ENABLED_ID,\"name\":\"P\",\"email\":\"p@par.com\",\"childrenCount\":\"1\",\"ages\":[7]}")
chk "$C" 201 "enquiry to seed camp WITH directory email accepted"
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/leads -H "$J" -d "{\"campId\":$DISABLED_ID,\"name\":\"P\",\"email\":\"p@par.com\",\"childrenCount\":\"1\",\"ages\":[7]}")
chk "$C" 403 "enquiry to seed camp WITHOUT email blocked (button greyed)"

echo "=== LOG + DATE RANGE ==="
TODAY=$(date +%Y-%m-%d)
LOGN=$(curl -s "$B/api/admin/log?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA" | jq "len(d['log'])")
chk "$([ "$LOGN" -gt 0 ] && echo ok)" ok "log has entries today ($LOGN rows)"
HASCREATE=$(curl -s "$B/api/admin/log?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA" | jq "any('camp.create' in r['action'] for r in d['log'])")
chk "$HASCREATE" "True" "camp.create logged"
HASNAME=$(curl -s "$B/api/admin/log?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA" | jq "any(r['userName']=='Test Org' for r in d['log'])")
chk "$HASNAME" "True" "log records organizer name"
# old range -> empty
OLDN=$(curl -s "$B/api/admin/log?from=2020-01-01&to=2020-01-02" -H "Authorization: Bearer $TA" | jq "len(d['log'])")
chk "$OLDN" 0 "date range filter excludes other days"

echo "=== NAME CHANGE CLEARS BUSINESS BADGE ==="
# admin gives business badge to org's camp, then org renames -> badge cleared
curl -s -X PUT $B/api/my/camps/$NEWID -H "$J" -H "Authorization: Bearer $TA" -d '{"badges":{"business":true}}' >/dev/null
HAS=$(curl -s $B/api/camps/$NEWID | jq "d['camp']['badges'].get('business',False)")
chk "$HAS" "True" "admin set Business Verified badge"
curl -s -X PUT $B/api/me -H "$J" -H "Authorization: Bearer $TO" -d '{"organizerName":"Renamed Org"}' >/dev/null
HAS=$(curl -s $B/api/camps/$NEWID | jq "d['camp']['badges'].get('business',False)")
chk "$HAS" "False" "renaming organization cleared Business Verified badge"

echo "=== CHANGE EMAIL FLOW ==="
curl -s -X POST $B/api/me/change-email -H "$J" -H "Authorization: Bearer $TO" -d '{"password":"OrgPassword2026!","newEmail":"neworg@camp.bb"}' >/dev/null
ET=$(grep -o "confirm-email?token=[a-f0-9]*" /tmp/srv.log | tail -1 | sed 's/.*token=//')
chk "$([ ${#ET} -eq 64 ] && echo 64)" 64 "change-email sends confirmation token"
curl -s -X POST $B/api/auth/confirm-email-change -H "$J" -d "{\"token\":\"$ET\"}" >/dev/null
NT=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"neworg@camp.bb","password":"OrgPassword2026!"}' | jq "d.get('token','')")
chk "$([ -n "$NT" ] && echo ok)" ok "can log in with new email after confirm"
TO=$NT

echo "=== DOCUMENTS (PRIVATE) ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/me/documents -H "$J" -H "Authorization: Bearer $TO" -d "{\"label\":\"First Aid\",\"file\":\"$PDF\"}")
chk "$C" 201 "PDF document uploaded"
DID=$(curl -s $B/api/me/documents -H "Authorization: Bearer $TO" | jq "d['documents'][0]['id']")
# owner can fetch
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/me/documents/$DID/file -H "Authorization: Bearer $TO")
chk "$C" 200 "owner can view own document"
# another org cannot
TU=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"unv@camp.bb","password":"UnvPassword2026!"}' | jq "d.get('token','')")
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/me/documents/$DID/file -H "Authorization: Bearer $TU")
chk "$C" 404 "other organizer cannot fetch someone's document"
# admin can view via admin route
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/admin/documents/$DID/file -H "Authorization: Bearer $TA")
chk "$C" 200 "admin can view documents"

echo "=== SELF-DELETE FLOW ==="
curl -s -X POST $B/api/me/request-delete -H "$J" -H "Authorization: Bearer $TO" -d '{"password":"OrgPassword2026!","confirm":"DELETE"}' >/dev/null
DT=$(grep -o "confirm-delete?token=[a-f0-9]*" /tmp/srv.log | tail -1 | sed 's/.*token=//')
chk "$([ ${#DT} -eq 64 ] && echo 64)" 64 "self-delete sends confirmation token"
# wrong confirm word rejected
C=$(curl -s -X POST $B/api/me/request-delete -H "$J" -H "Authorization: Bearer $TO" -d '{"password":"OrgPassword2026!","confirm":"delete"}' | jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "self-delete requires exact DELETE"
curl -s -X POST $B/api/auth/confirm-delete -H "$J" -d "{\"token\":\"$DT\"}" >/dev/null
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/auth/login -H "$J" -d '{"email":"neworg@camp.bb","password":"OrgPassword2026!"}')
chk "$C" 401 "deleted account can no longer log in"
test -d "data/uploads/org-2" && echo "  ✗ org upload dir remains" && fail=$((fail+1)) || { echo "  ✓ org media dir cleaned on delete"; pass=$((pass+1)); }

echo "=== DISABLE WITH REASON EMAIL ==="
# recreate a simple org to disable
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"dis@camp.bb","password":"DisPassword2026!","organizerName":"Dis Org"}' >/dev/null
DAID=$(curl -s $B/api/admin/accounts -H "Authorization: Bearer $TA" | jq "[a['id'] for a in d['accounts'] if a['email']=='dis@camp.bb'][0]")
curl -s -X PATCH $B/api/admin/accounts/$DAID -H "$J" -H "Authorization: Bearer $TA" -d '{"disabled":true,"reason":"Spam listings"}' >/dev/null
grep -q "account has been disabled" /tmp/srv.log && { echo "  ✓ disable sends email"; pass=$((pass+1)); } || { echo "  ✗ no disable email"; fail=$((fail+1)); }
grep -q "Spam listings" /tmp/srv.log && { echo "  ✓ disable reason included in email"; pass=$((pass+1)); } || { echo "  ✗ reason missing"; fail=$((fail+1)); }
LOGREASON=$(curl -s "$B/api/admin/log?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA" | jq "any('Spam listings' in r['details'] for r in d['log'])")
chk "$LOGREASON" "True" "disable reason recorded in log"

echo "=== ADMIN ACCOUNTS ENRICHMENT ==="
ACC=$(curl -s $B/api/admin/accounts -H "Authorization: Bearer $TA")
HASCREATED=$(echo "$ACC" | jq "all('createdAt' in a for a in d['accounts'])")
chk "$HASCREATED" "True" "accounts include registration datetime"
HASCAMPS=$(echo "$ACC" | jq "any(len(a.get('camps',[]))>0 for a in d['accounts'])")
chk "$HASCAMPS" "True" "accounts include camp name lists"

echo "=== 30-MIN TOKEN TTL ==="
grep -q 'TOKEN_TTL = "30m"' server.js && { echo "  ✓ token TTL is 30m"; pass=$((pass+1)); } || { echo "  ✗ TTL wrong"; fail=$((fail+1)); }

echo ""
echo "JULY12 RESULT: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

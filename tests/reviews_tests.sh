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
rm -rf /tmp/rv && mkdir -p /tmp/rv
DATA_DIR=/tmp/rv ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3380 APP_URL=https://bimkids.net node server.js > /tmp/rv.log 2>&1 &
SRV=$!; sleep 5.5
B=localhost:3380; J='Content-Type: application/json'
pass=0; fail=0
jq(){ python3 -c "import json,sys; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
chk(){ if [ "$1" == "$2" ]; then echo "  ✓ $3"; pass=$((pass+1)); else echo "  ✗ $3 — expected [$2] got [$1]"; fail=$((fail+1)); fi; }
TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}'|jq "d['token']")
CID=$(curl -s $B/api/camps|jq "d['camps'][0]['id']")
CID2=$(curl -s $B/api/camps|jq "d['camps'][1]['id']")
CID3=$(curl -s $B/api/camps|jq "d['camps'][2]['id']")
verify_token(){ grep -o "api/reviews/verify?token=[a-f0-9]*" /tmp/rv.log | tail -1 | sed 's/.*token=//'; }

echo "=== SUBMIT + EMAIL-VERIFY PUBLISH ==="
R=$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"Sarah M","email":"sarah@example.com","body":"Fantastic camp, kids loved it"}')
chk "$(echo "$R"|jq "d['ok']")" "True" "review submits (pending)"
N=$(curl -s $B/api/camps/$CID/reviews|jq "d['count']")
chk "$N" 0 "not public before email-verify"
VT=$(verify_token)
curl -s "$B/api/reviews/verify?token=$VT" >/dev/null
N=$(curl -s $B/api/camps/$CID/reviews|jq "d['count']")
chk "$N" 1 "public after email-verify"
chk "$(curl -s $B/api/camps/$CID/reviews|jq "'rating' in d['reviews'][0]")" "False" "reviews no longer carry a star rating"
BODY=$(curl -s $B/api/camps/$CID/reviews|jq "d['reviews'][0]['body']")
chk "$BODY" "Fantastic camp, kids loved it" "body stored"
EML=$(curl -s $B/api/camps/$CID/reviews|jq "'email' in d['reviews'][0]")
chk "$EML" "False" "email NOT exposed publicly"

echo "=== REVIEW TEXT NOW REQUIRED ==="
chk "$(curl -s -X POST $B/api/camps/$CID2/reviews -H "$J" -d '{"displayName":"Quick","email":"quick@example.com"}'|jq "'error' in d")" "True" "review with no text is rejected"
curl -s -X POST $B/api/camps/$CID2/reviews -H "$J" -d '{"displayName":"Quick","email":"quick@example.com","body":"Short but real"}' >/dev/null
VT=$(verify_token); curl -s "$B/api/reviews/verify?token=$VT" >/dev/null
chk "$(curl -s $B/api/camps/$CID2/reviews|jq "d['count']")" 1 "review with text publishes"

echo "=== IP COOLDOWN (per camp per IP) ==="
# a fresh email, same camp+IP as an existing review -> blocked
C=$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"Diff Person","email":"different@example.com","body":"some text"}'|jq "'error' in d")
chk "$C" "True" "second review to same camp from same IP is blocked"

echo "=== VALIDATION ==="
chk "$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"X","email":"bad","body":"some text"}'|jq "'error' in d")" "True" "bad email rejected"
chk "$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"X","email":"a@b.com"}'|jq "'error' in d")" "True" "empty review body rejected"
chk "$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"","email":"a@b.com","body":"some text"}'|jq "'error' in d")" "True" "empty display name rejected"
chk "$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"X","email":"a@b.com","body":"visit http://spam.com now"}'|jq "'error' in d")" "True" "links in body rejected"
chk "$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"X","email":"a@b.com","body":"this camp is shit"}'|jq "'error' in d")" "True" "profanity rejected"

echo "=== COOLDOWN (24h per email, across camps) ==="
curl -s -X POST $B/api/camps/$CID3/reviews -H "$J" -d '{"displayName":"Repeat","email":"repeat@example.com","body":"some text"}' >/dev/null
VT=$(verify_token); curl -s "$B/api/reviews/verify?token=$VT" >/dev/null
# same email, DIFFERENT camp -> still blocked by the per-email 24h rule
C=$(curl -s -X POST $B/api/camps/$CID2/reviews -H "$J" -d '{"displayName":"Repeat","email":"repeat@example.com","body":"text"}'|jq "'error' in d")
chk "$C" "True" "same email blocked within 24h even on a different camp"

echo "=== BAN ==="
curl -s -X POST $B/api/admin/review-bans -H "$J" -H "Authorization: Bearer $TA" -d '{"email":"sarah@example.com"}' >/dev/null
chk "$(curl -s $B/api/camps/$CID/reviews|jq "any(r['displayName']=='Sarah M' for r in d['reviews'])")" "False" "banning hides existing reviews"
C=$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"Sarah again","email":"sarah@example.com","body":"some text"}'|jq "'error' in d")
chk "$C" "True" "banned email cannot submit"
# ban applied between submit and verify blocks publish
curl -s -X POST $B/api/admin/review-bans -H "$J" -H "Authorization: Bearer $TA" -d '{"email":"laterban@example.com"}' >/dev/null
curl -s -X POST $B/api/review-bans -H "$J" >/dev/null 2>&1
# unban
curl -s -X DELETE "$B/api/admin/review-bans/sarah@example.com" -H "Authorization: Bearer $TA" >/dev/null
chk "$(curl -s $B/api/admin/reviews -H "Authorization: Bearer $TA"|jq "any(b['email']=='sarah@example.com' for b in d['bans'])")" "False" "unban works"

echo "=== REPORT ==="
RID=$(curl -s $B/api/camps/$CID2/reviews|jq "d['reviews'][0]['id']")
curl -s -X POST $B/api/reviews/$RID/report -H "$J" -d '{"reason":"spam"}' >/dev/null
chk "$(curl -s $B/api/admin/reviews -H "Authorization: Bearer $TA"|jq "[r['reportCount'] for r in d['reviews'] if r['id']==$RID][0]")" 1 "report increments count"
curl -s -X POST $B/api/reviews/$RID/report -H "$J" -d '{"reason":"again"}' >/dev/null
chk "$(curl -s $B/api/admin/reviews -H "Authorization: Bearer $TA"|jq "[r['reportCount'] for r in d['reviews'] if r['id']==$RID][0]")" 1 "same IP can't double-report"

echo "=== ADMIN MODERATION ==="
curl -s -X PATCH $B/api/admin/reviews/$RID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"remove"}' >/dev/null
chk "$(curl -s $B/api/camps/$CID2/reviews|jq "any(r['id']==$RID for r in d['reviews'])")" "False" "removed review hidden from public"
curl -s -X PATCH $B/api/admin/reviews/$RID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"restore"}' >/dev/null
chk "$(curl -s $B/api/camps/$CID2/reviews|jq "any(r['id']==$RID for r in d['reviews'])")" "True" "restored review visible again"

echo "=== PER-CAMP TOGGLE ==="
curl -s -X PATCH $B/api/admin/camps/$CID/reviews-toggle -H "$J" -H "Authorization: Bearer $TA" -d '{"off":true}' >/dev/null
C=$(curl -s -X POST $B/api/camps/$CID/reviews -H "$J" -d '{"displayName":"Blocked","email":"blocked@example.com","body":"some text"}'|jq "'error' in d")
chk "$C" "True" "reviews-off blocks new submissions"
curl -s -X PATCH $B/api/admin/camps/$CID/reviews-toggle -H "$J" -H "Authorization: Bearer $TA" -d '{"off":false}' >/dev/null

echo "=== ORGANIZER REPLY ==="
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"revorg@x.bb","password":"RevOrgPass2026!","organizerName":"RevOrg"}' >/dev/null
VE=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/rv.log|tail -1|sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$VE">/dev/null
TO=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"revorg@x.bb","password":"RevOrgPass2026!"}'|jq "d['token']")
OCID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"Reply Test Camp"}'|jq "d['camp']['id']")
curl -s -X PUT $B/api/my/camps/$OCID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
curl -s -X POST $B/api/camps/$OCID/reviews -H "$J" -d '{"displayName":"Parent P","email":"parentp@example.com","body":"Good but pricey"}' >/dev/null
VT=$(verify_token); curl -s "$B/api/reviews/verify?token=$VT" >/dev/null
ORID=$(curl -s $B/api/camps/$OCID/reviews|jq "d['reviews'][0]['id']")
grep -q "New review for Reply Test Camp" /tmp/rv.log && { echo "  ✓ organizer emailed about the review"; pass=$((pass+1)); } || { echo "  ✗ no organizer email"; fail=$((fail+1)); }
curl -s -X POST $B/api/my/reviews/$ORID/reply -H "$J" -H "Authorization: Bearer $TO" -d '{"reply":"Thanks! We offer sibling discounts."}' >/dev/null
chk "$(curl -s $B/api/camps/$OCID/reviews|jq "d['reviews'][0]['reply']")" "Thanks! We offer sibling discounts." "organizer reply shows publicly"
C=$(curl -s -X POST $B/api/my/reviews/$ORID/reply -H "$J" -H "Authorization: Bearer $TA" -d '{"reply":"visit www.spam.com"}'|jq "'error' in d")
chk "$C" "True" "links in reply rejected"
# other organizer cannot reply
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"other@x.bb","password":"OtherPass2026!","organizerName":"Other"}' >/dev/null
VE=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/rv.log|tail -1|sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$VE">/dev/null
TX=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"other@x.bb","password":"OtherPass2026!"}'|jq "d['token']")
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/my/reviews/$ORID/reply -H "$J" -H "Authorization: Bearer $TX" -d '{"reply":"hijack"}')
chk "$C" 403 "another organizer cannot reply to your review"

echo "=== ACCESS CONTROL ==="
chk "$(curl -s -o /dev/null -w '%{http_code}' $B/api/admin/reviews)" 401 "admin reviews require auth"
chk "$(curl -s -o /dev/null -w '%{http_code}' $B/api/admin/reviews -H "Authorization: Bearer $TO")" 403 "organizer can't access admin reviews"

echo "=== RECOMMENDATIONS (per browser, IP as ceiling) ==="
VA=aaaaaaaaaaaaaaaaaaaa1111; VB=bbbbbbbbbbbbbbbbbbbb2222; VC=cccccccccccccccccccc3333
RC=$(curl -s $B/api/camps/$CID3|jq "d['camp']['recommendCount']")
chk "$RC" 0 "new camp starts with no recommendations"
R=$(curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d "{\"vid\":\"$VA\"}")
chk "$(echo "$R"|jq "(d['recommended'], d['count'])")" "(True, 1)" "first recommendation counts"
R=$(curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d "{\"vid\":\"$VA\"}")
chk "$(echo "$R"|jq "(d['recommended'], d['count'])")" "(False, 0)" "same browser tapping again undoes it"
curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d "{\"vid\":\"$VA\"}" >/dev/null
# a SECOND browser on the same network must also be able to recommend
R=$(curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d "{\"vid\":\"$VB\"}")
chk "$(echo "$R"|jq "(d['recommended'], d['count'])")" "(True, 2)" "a different browser on the same network can also recommend"
chk "$(curl -s $B/api/camps/$CID3|jq "d['camp']['recommendCount']")" 2 "count exposed on the camp object"
chk "$(curl -s "$B/api/recommendations/mine?vid=$VA"|jq "$CID3 in d['campIds']")" "True" "browser sees its own recommendations"
chk "$(curl -s "$B/api/recommendations/mine?vid=$VC"|jq "d['campIds']")" "[]" "a fresh browser sees none of them"
chk "$(curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d '{}'|jq "'error' in d")" "True" "missing browser id rejected"
chk "$(curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d '{"vid":"not-hex!"}'|jq "'error' in d")" "True" "malformed browser id rejected"
# IP ceiling still bounds abuse: 5 browsers max per network per camp
for v in 1111111111111111dddd 2222222222222222dddd 3333333333333333dddd; do
  curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d "{\"vid\":\"$v\"}" >/dev/null
done
chk "$(curl -s -X POST $B/api/camps/$CID3/recommend -H "$J" -d '{"vid":"9999999999999999dddd"}'|jq "'error' in d")" "True" "IP ceiling blocks the 6th browser on one network"
chk "$(curl -s $B/api/camps/$CID3|jq "d['camp']['recommendCount']")" 5 "count stops at the per-network ceiling"
# a different camp from the same network is unaffected
curl -s -X POST $B/api/camps/$CID2/recommend -H "$J" -d "{\"vid\":\"$VA\"}" >/dev/null
chk "$(curl -s $B/api/camps/$CID2|jq "d['camp']['recommendCount']")" 1 "same browser can recommend a different camp"
# unknown camp / unpublished
chk "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/camps/999999/recommend -H "$J" -d '{}')" 404 "unknown camp rejected"
# per-camp switch also freezes recommendations
curl -s -X PATCH $B/api/admin/camps/$CID3/reviews-toggle -H "$J" -H "Authorization: Bearer $TA" -d '{"off":true}' >/dev/null
chk "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/api/camps/$CID3/recommend -H "$J" -d '{}')" 403 "per-camp off switch blocks recommendations too"
curl -s -X PATCH $B/api/admin/camps/$CID3/reviews-toggle -H "$J" -H "Authorization: Bearer $TA" -d '{"off":false}' >/dev/null
# recommendations are independent of reviews
chk "$(curl -s $B/api/camps/$CID3/reviews|jq "d['count']")" 1 "review count is separate from recommend count"

echo ""
echo "REVIEWS RESULT: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

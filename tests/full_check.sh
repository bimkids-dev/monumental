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
ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3350 node server.js > /tmp/fc.log 2>&1 &
SRV=$!; wait_ready "$SRV" 3350
B=localhost:3350; J='Content-Type: application/json'
pass=0; fail=0
chk(){ if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  ✓ $3"; else fail=$((fail+1)); echo "  ✗ $3 — expected [$2] got [$1]"; fi; }
jq(){ python3 -c "import json,sys;d=json.load(sys.stdin);print($1)"; }
PHOTO=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['photo'])")
FLYER=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['flyer'])")
BANNER=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['banner'])")
AVATAR=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['avatar'])")
PDF=$(python3 -c "import json;print(json.load(open('/tmp/imgs.json'))['pdf'])")
FUTURE_START=$(python3 -c "import datetime;print((datetime.date.today()+datetime.timedelta(days=10)).isoformat())")
FUTURE_END=$(python3 -c "import datetime;print((datetime.date.today()+datetime.timedelta(days=40)).isoformat())")
PAST=$(python3 -c "import datetime;print((datetime.date.today()-datetime.timedelta(days=5)).isoformat())")
TODAY=$(date +%Y-%m-%d)
TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}' | jq "d['token']")

echo "=== AUTH & SESSION ==="
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"org@camp.bb","password":"OrgPassword2026!","organizerName":"Test Org","contactName":"Tess"}' >/dev/null
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/auth/login -H "$J" -d '{"email":"org@camp.bb","password":"OrgPassword2026!"}')
chk "$C" 403 "login blocked before email verification"
VT=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/fc.log|tail -1|sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$VT">/dev/null
TO=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"org@camp.bb","password":"OrgPassword2026!"}'|jq "d['token']")
chk "$([ ${#TO} -gt 100 ] && echo ok)" ok "verified organizer can log in, gets token"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/me -H "Authorization: Bearer $TO")
chk "$C" 200 "/me works with token"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/me)
chk "$C" 401 "/me without token → 401"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/me -H "Authorization: Bearer garbage.token.here")
chk "$C" 401 "bad token → 401"

echo "=== PROFILE PHOTO NOW OPTIONAL ==="
# Create a camp WITHOUT a profile photo — should now succeed
CID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"No Photo Camp\",\"startDate\":\"$FUTURE_START\",\"endDate\":\"$FUTURE_END\"}"|jq "d.get('camp',{}).get('id','ERR')")
chk "$([ "$CID" != "ERR" ] && [ -n "$CID" ] && echo ok)" ok "camp created WITHOUT profile photo (now optional)"
curl -s -X PUT $B/api/my/camps/$CID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
# photo upload still works when they choose to
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/me/photo -H "$J" -H "Authorization: Bearer $TO" -d "{\"image\":\"$AVATAR\"}")
chk "$C" 200 "profile photo upload works with valid token"
HASPHOTO=$(curl -s $B/api/me -H "Authorization: Bearer $TO"|jq "bool(d['user'].get('profilePhoto'))")
chk "$HASPHOTO" "True" "profile photo saved on account"

echo "=== DATE VALIDATION ==="
# backwards dates rejected
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Backwards\",\"startDate\":\"$FUTURE_END\",\"endDate\":\"$FUTURE_START\"}"|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "end-before-start rejected: $C"
# past end date rejected
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"PastCamp\",\"startDate\":\"$PAST\",\"endDate\":\"$PAST\"}"|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "past end date rejected: $C"
# non-real date rejected
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"JunkDate","startDate":"2026-13-45"}'|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "impossible calendar date rejected"
# valid future dates accepted
C2=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Good Dates\",\"startDate\":\"$FUTURE_START\",\"endDate\":\"$FUTURE_END\"}"|jq "d.get('camp',{}).get('id','ERR')")
chk "$([ "$C2" != "ERR" ] && echo ok)" ok "valid future dates accepted"

echo "=== EDIT: past-date rules on update ==="
# editing OTHER fields on a camp keeps working
C=$(curl -s -o /dev/null -w "%{http_code}" -X PUT $B/api/my/camps/$CID -H "$J" -H "Authorization: Bearer $TO" -d '{"subtitle":"Updated subtitle"}')
chk "$C" 200 "editing non-date fields works"
# changing endDate to a past date rejected
C=$(curl -s -X PUT $B/api/my/camps/$CID -H "$J" -H "Authorization: Bearer $TO" -d "{\"endDate\":\"$PAST\"}"|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "changing end date to the past rejected on edit"
# changing endDate to a valid future date works
C=$(curl -s -o /dev/null -w "%{http_code}" -X PUT $B/api/my/camps/$CID -H "$J" -H "Authorization: Bearer $TO" -d "{\"endDate\":\"$FUTURE_END\"}")
chk "$C" 200 "changing end date to a future date works"

echo "=== CAMP FIELD PARAMETERS ==="
BIGID_PRE=placeholder
BIGID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Full Params\",\"category\":\"Sports\",\"subtitle\":\"Sub\",\"age\":[4,11],\"parish\":\"St. James\",\"area\":\"Holetown\",\"price\":350,\"priceUnit\":\"programme\",\"dates\":\"Jul-Aug\",\"weeks\":\"Daily\",\"grp\":\"Small\",\"desc\":\"Desc\",\"day\":\"9-3\",\"bring\":\"towel\",\"startDate\":\"$FUTURE_START\",\"endDate\":\"$FUTURE_END\"}"|jq "d['camp']['id']")
curl -s -X PUT $B/api/my/camps/$BIGID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
FULL=$(curl -s $B/api/camps/$BIGID)
chk "$(echo $FULL|jq "d['camp']['age']")" "[4, 11]" "age range stored"
chk "$(echo $FULL|jq "d['camp']['parish']")" "St. James" "parish stored"
chk "$(echo $FULL|jq "d['camp']['priceUnit']")" "programme" "priceUnit stored"
chk "$(echo $FULL|jq "d['camp']['day']")" "9-3" "typical day stored"
chk "$(echo $FULL|jq "d['camp']['bring']")" "towel" "what-to-bring stored"
# trust badges silently stripped from non-admin
curl -s -X PUT $B/api/my/camps/$BIGID -H "$J" -H "Authorization: Bearer $TO" -d '{"badges":{"business":true},"featured":true}' >/dev/null
chk "$(curl -s $B/api/camps/$BIGID|jq "d['camp']['badges'].get('business',False)")" "False" "non-admin cannot self-assign business badge"
chk "$(curl -s $B/api/camps/$BIGID|jq "d['camp']['featured']")" "False" "non-admin cannot self-feature"
# admin CAN
curl -s -X PUT $B/api/my/camps/$BIGID -H "$J" -H "Authorization: Bearer $TA" -d '{"badges":{"business":true},"featured":true}' >/dev/null
chk "$(curl -s $B/api/camps/$BIGID|jq "d['camp']['featured']")" "True" "admin can feature a camp"

echo "=== MEDIA (photos/flyer/banner) ==="
for i in 1 2 3; do curl -s -X POST $B/api/my/camps/$BIGID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"photo\",\"image\":\"$PHOTO\"}" >/dev/null; done
curl -s -X POST $B/api/my/camps/$BIGID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"flyer\",\"image\":\"$FLYER\"}" >/dev/null
curl -s -X POST $B/api/my/camps/$BIGID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"banner\",\"image\":\"$BANNER\"}" >/dev/null
chk "$(curl -s $B/api/camps/$BIGID|jq "len(d['camp']['photos'])")" 3 "3 photos uploaded"
chk "$(curl -s $B/api/camps/$BIGID|jq "bool(d['camp']['flyer'])")" "True" "flyer uploaded"
chk "$(curl -s $B/api/camps/$BIGID|jq "bool(d['camp']['banner'])")" "True" "banner uploaded"
FIRST=$(curl -s $B/api/camps/$BIGID|jq "d['camp']['photos'][0]"|sed 's#/uploads/##')
curl -s -X DELETE "$B/api/my/camps/$BIGID/media?kind=photo&file=$FIRST" -H "Authorization: Bearer $TO" >/dev/null
chk "$(curl -s $B/api/camps/$BIGID|jq "len(d['camp']['photos'])")" 2 "photo deleted"
test -f "data/uploads/$FIRST" && { echo "  ✗ file remains on disk"; fail=$((fail+1)); } || { echo "  ✓ deleted photo removed from disk"; pass=$((pass+1)); }

echo "=== LEADS (children + ages + gate) ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/leads -H "$J" -d "{\"campId\":$BIGID,\"name\":\"Parent\",\"email\":\"p@p.com\",\"childrenCount\":\"3\",\"ages\":[5,7,9]}")
chk "$C" 201 "lead with 3 children accepted (verified owner)"
chk "$(curl -s $B/api/my/leads -H "Authorization: Bearer $TO"|jq "d['leads'][0]['childAge']")" "3 children, ages 5, 7, 9" "children/ages recorded"

echo "=== CLAIMS ==="
SEED=$(curl -s $B/api/camps|jq "[c['id'] for c in d['camps'] if c['unclaimed']][0]")
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/claims -H "$J" -d "{\"campId\":$SEED,\"name\":\"Claimer\",\"email\":\"claim@x.com\"}")
chk "$C" 201 "claim submitted"
CLID=$(curl -s $B/api/admin/claims -H "Authorization: Bearer $TA"|jq "d['claims'][0]['id']")
curl -s -X PATCH $B/api/admin/claims/$CLID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"approve"}' >/dev/null
chk "$(grep -c "claim-account?token" /tmp/fc.log)" 1 "approval emails a claim link"

echo "=== ADMIN LOG / ACCOUNTS / ADS ==="
chk "$([ $(curl -s "$B/api/admin/log?from=$TODAY&to=$TODAY" -H "Authorization: Bearer $TA"|jq "len(d['log'])") -gt 0 ] && echo ok)" ok "admin log populated"
chk "$(curl -s $B/api/admin/accounts -H "Authorization: Bearer $TA"|jq "any('camps' in a for a in d['accounts'])")" "True" "accounts include camp lists"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/admin/log -H "Authorization: Bearer $TO")
chk "$C" 403 "non-admin cannot read admin log"

echo "=== PUBLIC VISIBILITY ==="
chk "$([ $(curl -s $B/api/camps|jq "len(d['camps'])") -ge 53 ] && echo ok)" ok "public camps list served"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/camps/slug/nonexistent-xyz)
chk "$C" 404 "unknown slug 404s"

echo "=== DRAFT MODE ==="
DID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Draft Camp\",\"endDate\":\"$FUTURE_END\"}"|jq "d['camp']['id']")
chk "$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"tmp"}'|jq "d['camp']['published']")" "False" "new organizer camps start as drafts"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/camps/$DID)
chk "$C" 404 "draft camp not fetchable publicly by id"
VIS=$(curl -s $B/api/camps | jq "any(c['id']==$DID for c in d['camps'])")
chk "$VIS" "False" "draft hidden from public list"
curl -s -X PUT $B/api/my/camps/$DID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/camps/$DID)
chk "$C" 200 "publishing makes it publicly fetchable"
curl -s -X PUT $B/api/my/camps/$DID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":false}' >/dev/null
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/camps/$DID)
chk "$C" 404 "unpublishing hides it again"

echo "=== ORGANIZER IDENTITY FROM ACCOUNT ==="
curl -s -X PUT $B/api/my/camps/$DID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true,"organizer":"Fake Corp","lead":"Fake Person"}' >/dev/null
ORG=$(curl -s $B/api/camps/$DID | jq "d['camp']['organizer']")
chk "$ORG" "Test Org" "non-admin cannot override organizer name — comes from account"

echo "=== REPORTS ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/reports -H "$J" -d "{\"campId\":$DID,\"reason\":\"Dates look wrong\",\"email\":\"tip@p.com\"}")
chk "$C" 201 "report submitted"
C=$(curl -s -X POST $B/api/reports -H "$J" -d "{\"campId\":$DID,\"reason\":\"\"}"|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "empty reason rejected"
RID=$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "d['reports'][0]['id']")
chk "$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "d['reports'][0]['status']")" "open" "report visible to admin as open"
curl -s -X PATCH $B/api/admin/reports/$RID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"resolve"}' >/dev/null
chk "$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "[r['status'] for r in d['reports'] if r['id']==$RID][0]")" "resolved" "admin can resolve a report"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/admin/reports -H "Authorization: Bearer $TO")
chk "$C" 403 "non-admin cannot view reports"

echo "=== PHONE VERIFICATION ==="
curl -s -X PUT $B/api/me -H "$J" -H "Authorization: Bearer $TO" -d '{"phone":"246-555-0101"}' >/dev/null
R=$(curl -s -X POST $B/api/me/request-phone-verification -H "$J" -H "Authorization: Bearer $TO"|jq "d.get('ok',False)")
chk "$R" "True" "phone verification requested"
grep -q "phone verification words" /tmp/fc.log && { echo "  ✓ 3-word code emailed"; pass=$((pass+1)); } || { echo "  ✗ no code email"; fail=$((fail+1)); }
OID=$(curl -s $B/api/admin/accounts -H "Authorization: Bearer $TA"|jq "[a['id'] for a in d['accounts'] if a['email']=='org@camp.bb'][0]")
CODE=$(curl -s $B/api/admin/accounts -H "Authorization: Bearer $TA"|jq "[a['phoneVerifyCode'] for a in d['accounts'] if a['id']==$OID][0]")
chk "$(echo $CODE|wc -w)" 3 "admin sees the 3-word code ($CODE)"
curl -s -X PATCH $B/api/admin/accounts/$OID -H "$J" -H "Authorization: Bearer $TA" -d '{"phoneVerified":true}' >/dev/null
chk "$(curl -s $B/api/camps/$DID|jq "d['camp']['badges'].get('contact',False)")" "True" "Contact Verified badge appears on their listing"
# changing phone clears it
curl -s -X PUT $B/api/me -H "$J" -H "Authorization: Bearer $TO" -d '{"phone":"246-555-9999"}' >/dev/null
chk "$(curl -s $B/api/camps/$DID|jq "d['camp']['badges'].get('contact',False)")" "False" "changing phone number removes the Contact Verified badge"

echo "=== DOCUMENT VERIFICATION → CPR BADGE ==="
curl -s -X POST $B/api/me/documents -H "$J" -H "Authorization: Bearer $TO" -d "{\"label\":\"CPR cert\",\"file\":\"$PDF\",\"filename\":\"cpr-2026.pdf\"}" >/dev/null
DOCID=$(curl -s $B/api/me/documents -H "Authorization: Bearer $TO"|jq "d['documents'][0]['id']")
chk "$(curl -s $B/api/me/documents -H "Authorization: Bearer $TO"|jq "d['documents'][0]['originalName']")" "cpr-2026.pdf" "original filename stored & shown"
chk "$(curl -s $B/api/camps/$DID|jq "d['camp']['badges'].get('firstaid',False)")" "False" "no CPR badge before admin verifies"
curl -s -X PATCH $B/api/admin/documents/$DOCID -H "$J" -H "Authorization: Bearer $TA" -d '{"verified":true}' >/dev/null
chk "$(curl -s $B/api/camps/$DID|jq "d['camp']['badges'].get('firstaid',False)")" "True" "verified document grants CPR badge on listings"
curl -s -X DELETE $B/api/me/documents/$DOCID -H "Authorization: Bearer $TO" >/dev/null
chk "$(curl -s $B/api/camps/$DID|jq "d['camp']['badges'].get('firstaid',False)")" "False" "deleting the verified document removes the CPR badge"

echo "=== PROFANITY FILTER ==="
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d '{"name":"Test Camp","desc":"this is shit content"}'|jq "d.get('flaggedWords',[])")
chk "$C" "['shit']" "banned word in camp description rejected with the word returned"
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Pass The Class Camp\",\"desc\":\"passing classes with bass and grass assessments\",\"endDate\":\"$FUTURE_END\"}"|jq "d.get('camp',{}).get('id','ERR')")
chk "$([ "$C" != "ERR" ] && echo ok)" ok "substrings (pass/class/bass/assessments) do NOT trip the filter"
C=$(curl -s -X POST $B/api/reports -H "$J" -d "{\"campId\":$DID,\"reason\":\"this fucking camp\"}"|jq "d.get('flaggedWords',[])")
chk "$C" "['fucking']" "banned word in report rejected"

echo "=== PHOTO REPORT ==="
PHOTOPATH=$(curl -s $B/api/camps/$BIGID|jq "d['camp']['photos'][0]")
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/reports -H "$J" -d "{\"campId\":$BIGID,\"reason\":\"Photo reported as inappropriate\",\"photo\":\"$PHOTOPATH\"}")
chk "$C" 201 "photo report accepted"
GOT=$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "[r['photo'] for r in d['reports'] if r['photo']][0]")
chk "$GOT" "$PHOTOPATH" "admin sees the reported photo path"
C=$(curl -s -X POST $B/api/reports -H "$J" -d "{\"campId\":$BIGID,\"reason\":\"bad photo\",\"photo\":\"https://evil.com/x.jpg\"}" >/dev/null; curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "[r['photo'] for r in d['reports'] if 'evil' in r['photo']]")
chk "$C" "[]" "external photo URLs stripped (only site uploads accepted)"

echo "=== CONTACT FORM ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/contact -H "$J" -d '{"name":"Jane Doe","email":"jane@x.com","message":"Do you list Easter camps too?"}')
chk "$C" 201 "contact form accepted"
grep -q "Contact Form on BimKids.net" /tmp/fc.log && { echo "  ✓ admin email sent with correct subject"; pass=$((pass+1)); } || { echo "  ✗ no admin email"; fail=$((fail+1)); }
grep -q "We received your message" /tmp/fc.log && { echo "  ✓ copy sent to the sender"; pass=$((pass+1)); } || { echo "  ✗ no sender copy"; fail=$((fail+1)); }
C=$(curl -s -X POST $B/api/contact -H "$J" -d '{"name":"Spam","email":"s@x.com","message":"visit https://spam.example now"}'|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "links in contact form rejected"
C=$(curl -s -X POST $B/api/contact -H "$J" -d '{"name":"Spam","email":"s@x.com","message":"check www.spam.example"}'|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "www links rejected too"
C=$(curl -s -X POST $B/api/contact -H "$J" -d '{"name":"X","email":"x@x.com","message":"you are a bitch"}'|jq "d.get('flaggedWords',[])")
chk "$C" "['bitch']" "banned words rejected in contact form"

echo "=== ADMIN MESSAGES ==="
MID=$(curl -s -X POST $B/api/admin/messages -H "$J" -H "Authorization: Bearer $TA" -d "{\"userId\":$OID,\"body\":\"Please update your camp dates.\"}"|jq "d.get('id','ERR')")
chk "$([ "$MID" != "ERR" ] && echo ok)" ok "admin sends a message (#$MID)"
GOT=$(curl -s $B/api/my/admin-messages -H "Authorization: Bearer $TO"|jq "d['messages'][0]['history'][0]['body']")
chk "$GOT" "Please update your camp dates." "organizer sees the message"
# another organizer cannot resolve it
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"other@camp.bb","password":"OtherPassword2026!","organizerName":"Other Org"}' >/dev/null
OVT=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/fc.log|tail -1|sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$OVT">/dev/null
TU=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"other@camp.bb","password":"OtherPassword2026!"}'|jq "d['token']")
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/my/admin-messages/$MID -H "$J" -H "Authorization: Bearer $TU" -d '{"action":"resolve"}')
chk "$C" 404 "another organizer cannot touch the message"
curl -s -X PATCH $B/api/my/admin-messages/$MID -H "$J" -H "Authorization: Bearer $TO" -d '{"action":"resolve"}' >/dev/null
GOT=$(curl -s $B/api/admin/messages -H "Authorization: Bearer $TA"|jq "[(m['status'],m['resolvedSeen']) for m in d['messages'] if m['id']==$MID][0]")
chk "$GOT" "('resolved', 0)" "organizer resolve sets resolved + unseen notification for admin"
grep -q "organizer resolved your message" /tmp/fc.log && { echo "  ✓ admin notified by email of resolution"; pass=$((pass+1)); } || { echo "  ✗ no resolution email"; fail=$((fail+1)); }
curl -s -X PATCH $B/api/admin/messages/$MID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"ack"}' >/dev/null
GOT=$(curl -s $B/api/admin/messages -H "Authorization: Bearer $TA"|jq "[m['resolvedSeen'] for m in d['messages'] if m['id']==$MID][0]")
chk "$GOT" 1 "admin acknowledges the resolution"
curl -s -X PATCH $B/api/admin/messages/$MID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"reactivate","body":"The dates are still wrong."}' >/dev/null
GOT=$(curl -s $B/api/my/admin-messages -H "Authorization: Bearer $TO"|jq "[(m['status'],len(m['history'])) for m in d['messages'] if m['id']==$MID][0]")
chk "$GOT" "('open', 2)" "admin reactivates with a follow-up note"
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/admin/messages -H "Authorization: Bearer $TO")
chk "$C" 403 "non-admin cannot list admin messages"

echo "=== SEASON TAG ==="
SID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Xmas Kids Camp\",\"season\":\"christmas\",\"endDate\":\"$FUTURE_END\"}"|jq "d['camp']['id']")
chk "$(curl -s -X PUT $B/api/my/camps/$SID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}'|jq "d['camp']['season']")" "christmas" "season stored and returned"
curl -s -X PUT $B/api/my/camps/$SID -H "$J" -H "Authorization: Bearer $TO" -d '{"season":"easter"}' >/dev/null
chk "$(curl -s $B/api/camps/$SID|jq "d['camp']['season']")" "easter" "season updatable"
C=$(curl -s -X PUT $B/api/my/camps/$SID -H "$J" -H "Authorization: Bearer $TO" -d '{"season":"halloween"}'|jq "d['camp']['season']")
chk "$C" "summer" "invalid season falls back to summer"
chk "$(curl -s $B/api/camps|jq "[c.get('season') for c in d['camps'][:3]][0]")" "summer" "seeds default to summer"

echo "=== PHONE VERIFY COOLDOWN ==="
# org already requested + was granted + phone changed earlier; request fresh now
R=$(curl -s -X POST $B/api/me/request-phone-verification -H "$J" -H "Authorization: Bearer $TO"|jq "d.get('ok',False)")
chk "$R" "True" "fresh verification request accepted"
C=$(curl -s -X POST $B/api/me/request-phone-verification -H "$J" -H "Authorization: Bearer $TO"|jq "d.get('error','')")
chk "$(echo $C | grep -c 'request again in')" 1 "second request within 3 days blocked with wait message"

echo "=== CONTACT EMAIL FIELDS ==="
curl -s -X POST $B/api/contact -H "$J" -d '{"name":"Field Tester","email":"fields@x.com","message":"Checking full fields"}' >/dev/null
grep -q "Name: Field Tester" /tmp/fc.log && { echo "  ✓ name in admin email"; pass=$((pass+1)); } || { echo "  ✗ name missing"; fail=$((fail+1)); }
grep -q "Email: fields@x.com" /tmp/fc.log && { echo "  ✓ email in admin email"; pass=$((pass+1)); } || { echo "  ✗ email missing"; fail=$((fail+1)); }

echo "=== UNCLAIMED ENQUIRY Q&A NOTE ==="
SEEDMAIL_ID=$(curl -s $B/api/camps | python3 -c "import json,sys; print(next((c['id'] for c in json.load(sys.stdin)['camps'] if c['unclaimed'] and c['contactMethod']=='email'), 0))")
curl -s -X POST $B/api/leads -H "$J" -d "{\"campId\":$SEEDMAIL_ID,\"name\":\"QA Parent\",\"email\":\"qa@p.com\",\"childrenCount\":\"1\",\"ages\":[8]}" >/dev/null
grep -q "Q: Why am I getting this email?" /tmp/fc.log && { echo "  ✓ Q&A note present in unclaimed enquiry email"; pass=$((pass+1)); } || { echo "  ✗ Q&A note missing"; fail=$((fail+1)); }
grep -q "claim your camp listing for free" /tmp/fc.log && { echo "  ✓ claim invitation wording present"; pass=$((pass+1)); } || { echo "  ✗ claim wording missing"; fail=$((fail+1)); }

echo "=== ADMIN DELETE REPORTED PHOTO ==="
NP_BEFORE=$(curl -s $B/api/camps/$BIGID|jq "len(d['camp']['photos'])")
RID2=$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "[r['id'] for r in d['reports'] if r['photo'] and r['status']=='open'][0]")
RPHOTO=$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "[r['photo'] for r in d['reports'] if r['id']==$RID2][0]")
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/reports/$RID2 -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"delete-photo"}')
chk "$C" 200 "delete-photo action accepted"
NP_AFTER=$(curl -s $B/api/camps/$BIGID|jq "len(d['camp']['photos'])")
chk "$NP_AFTER" "$((NP_BEFORE-1))" "photo removed from the listing"
REL=$(python3 -c "print('$RPHOTO'.replace('/uploads/',''))")
test -f "data/uploads/$REL" && { echo "  ✗ file still on disk"; fail=$((fail+1)); } || { echo "  ✓ file deleted from disk"; pass=$((pass+1)); }
chk "$(curl -s $B/api/admin/reports -H "Authorization: Bearer $TA"|jq "[r['status'] for r in d['reports'] if r['id']==$RID2][0]")" "resolved" "report auto-resolved"
grep -q "reported as inappropriate and has been removed" /tmp/fc.log && { echo "  ✓ organizer notified by email"; pass=$((pass+1)); } || { echo "  ✗ no organizer email"; fail=$((fail+1)); }
C=$(curl -s -X PATCH $B/api/admin/reports/$RID2 -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"delete-photo"}'|jq "d.get('error','')")
chk "$([ -n "$C" ] && echo ok)" ok "deleting twice fails safely"

echo "=== ADMIN-CREATED CAMPS ARE CLAIMABLE ==="
AC=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TA" -d '{"name":"Admin Made Camp","organizer":"Real Org Name"}'|jq "d['camp']")
chk "$(echo $AC | python3 -c "import json,sys,ast; d=ast.literal_eval(sys.stdin.read()); print(d['unclaimed'])")" "True" "admin-created camp is unclaimed (claimable)"
ACID=$(echo $AC | python3 -c "import json,sys,ast; print(ast.literal_eval(sys.stdin.read())['id'])")
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/claims -H "$J" -d "{\"campId\":$ACID,\"name\":\"Real Org\",\"email\":\"realorg@x.bb\",\"phone\":\"246-000-0000\",\"message\":\"my camp\"}")
chk "$C" 201 "the admin-created camp can be claimed"
C=$(curl -s -X PUT $B/api/my/camps/$ACID -H "$J" -H "Authorization: Bearer $TA" -d '{"subtitle":"edited by admin"}'|jq "d['camp']['subtitle']")
chk "$C" "edited by admin" "admin can still edit it"

echo "=== FEATURED REQUESTS ==="
FCID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Feat Req Camp\",\"endDate\":\"$FUTURE_END\"}"|jq "d['camp']['id']")
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/my/camps/$FCID/request-featured -H "$J" -H "Authorization: Bearer $TO" -d '{}')
chk "$C" 201 "organizer requests featured"
grep -q "has requested a" /tmp/fc.log && { echo "  ✓ admin emailed about the request"; pass=$((pass+1)); } || { echo "  ✗ no admin email"; fail=$((fail+1)); }
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/my/camps/$FCID/request-featured -H "$J" -H "Authorization: Bearer $TO" -d '{}')
chk "$C" 409 "second request blocked while pending"
FRID=$(curl -s $B/api/my/featured-requests -H "Authorization: Bearer $TA"|jq "[r['id'] for r in d['requests'] if r['campId']==$FCID][0]")
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/featured-requests/$FRID -H "$J" -H "Authorization: Bearer $TA" -d '{}')
chk "$C" 200 "admin marks it handled"
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/my/camps/$FCID/request-featured -H "$J" -H "Authorization: Bearer $TU" -d '{}')
chk "$C" 403 "another organizer cannot request for someone else's camp"
curl -s -X PUT $B/api/my/camps/$FCID -H "$J" -H "Authorization: Bearer $TA" -d '{"featured":true}' >/dev/null
C=$(curl -s -X POST $B/api/my/camps/$FCID/request-featured -H "$J" -H "Authorization: Bearer $TO" -d '{}'|jq "d.get('error','')")
chk "$(echo $C | grep -c 'already featured')" 1 "already-featured camp cannot request"

echo "=== LINK PREVIEWS (OPEN GRAPH) ==="
OGID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"OG Preview Camp\",\"subtitle\":\"Preview sub\",\"endDate\":\"$FUTURE_END\"}"|jq "d['camp']['id']")
for i in 1 2 3; do curl -s -X POST $B/api/my/camps/$OGID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"photo\",\"image\":\"$PHOTO\"}" >/dev/null; done
curl -s -X POST $B/api/my/camps/$OGID/media -H "$J" -H "Authorization: Bearer $TO" -d "{\"kind\":\"flyer\",\"image\":\"$FLYER\"}" >/dev/null
curl -s -X PUT $B/api/my/camps/$OGID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
BSLUG=$(curl -s $B/api/camps/$OGID|jq "d['camp']['slug']")
BNAME=$(curl -s $B/api/camps/$OGID|jq "d['camp']['name']")
OG=$(curl -s $B/camps/$BSLUG)
chk "$(echo "$OG" | grep -c "og:title\" content=\"$BNAME")" 1 "camp page og:title carries the camp name"
chk "$(echo "$OG" | grep -c 'og:image" content="[^"]*uploads/')" 1 "camp with media previews its own image (not the default)"
chk "$(echo "$OG" | grep -c 'twitter:card')" 1 "twitter card tags present"
chk "$(curl -s $B/camps/never-existed | grep -c 'Find Trusted Kids Camps')" 2 "unknown slug falls back to site preview"
chk "$(curl -s $B/ | grep -c 'og:site_name" content="Bim Kids"')" 1 "homepage has site-level tags"
chk "$(curl -s $B/camps/$BSLUG | grep -c 'data-bimkids-app')" 1 "app still renders normally with tags injected"

echo "=== SIMILAR CAMPS ==="
# pick a category with at least 4 live camps
SIMCAT=$(curl -s $B/api/camps | python3 -c "
import json,sys
from collections import Counter
d=json.load(sys.stdin)['camps']
c=Counter(x['category'] for x in d if not x['ended'])
print(next(k for k,v in c.most_common() if v>=4))")
SRC=$(curl -s $B/api/camps | python3 -c "
import json,sys
d=json.load(sys.stdin)['camps']
print(next(c['id'] for c in d if c['category']=='$SIMCAT' and not c['featured']))")
SIM=$(curl -s $B/api/camps/$SRC/similar)
chk "$(echo "$SIM"|jq "len(d['camps'])")" 3 "returns up to 3 suggestions"
chk "$(echo "$SIM"|jq "all(c['category']=='$SIMCAT' for c in d['camps'])")" "True" "all suggestions share the category"
chk "$(echo "$SIM"|jq "any(c['id']==$SRC for c in d['camps'])")" "False" "never suggests the camp itself"
# featured-first: mark one same-category camp featured
FID=$(curl -s $B/api/camps | python3 -c "
import json,sys
d=json.load(sys.stdin)['camps']
print(next(c['id'] for c in d if c['category']=='$SIMCAT' and c['id']!=$SRC))")
curl -s -X PUT $B/api/my/camps/$FID -H "$J" -H "Authorization: Bearer $TA" -d '{"featured":true}' >/dev/null
chk "$(curl -s $B/api/camps/$SRC/similar|jq "d['camps'][0]['id']")" "$FID" "featured camp comes first"
# popularity ranks the rest: give a non-featured sibling 5 view-days
POPID=$(curl -s $B/api/camps | python3 -c "
import json,sys
d=json.load(sys.stdin)['camps']
print(next(c['id'] for c in d if c['category']=='$SIMCAT' and c['id'] not in ($SRC,$FID)))")
python3 - <<PYEOF2
import sqlite_fixture as sqlite3, datetime
db=sqlite3.connect('data/bimkids.db')
for i in range(5):
    day=(datetime.datetime.utcnow()-datetime.timedelta(hours=4)-datetime.timedelta(days=i)).strftime('%Y-%m-%d')
    db.execute("INSERT OR IGNORE INTO analytics_events (kind,target,visitorId,day) VALUES ('camp',?,?,?)",(str($POPID),'d'*24,day))
db.commit()
PYEOF2
chk "$(curl -s $B/api/camps/$SRC/similar|jq "d['camps'][1]['id']")" "$POPID" "most-viewed camp ranks right after featured"
# ended camps vanish from suggestions
python3 -c "
import sqlite_fixture as sqlite3
db=sqlite3.connect('data/bimkids.db')
db.execute(\"UPDATE camps SET endDate='2026-01-01' WHERE id=$POPID\")
db.commit()"
chk "$(curl -s $B/api/camps/$SRC/similar|jq "any(c['id']==$POPID for c in d['camps'])")" "False" "ended camps are never suggested"

echo "=== SEO SURFACES ==="
chk "$(curl -s $B/robots.txt | grep -c 'Sitemap:')" 1 "robots.txt present with sitemap pointer"
chk "$(curl -s $B/sitemap.xml | grep -c "camps/$BSLUG")" 1 "sitemap includes camp URLs"
DRAFTSLUG=$(curl -s $B/api/my/camps -H "Authorization: Bearer $TO" | python3 -c "
import json,sys
print(next((c['slug'] for c in json.load(sys.stdin)['camps'] if not c['published']), 'no-draft'))")
if [ "$DRAFTSLUG" != "no-draft" ]; then
  chk "$(curl -s $B/sitemap.xml | grep -c "camps/$DRAFTSLUG")" 0 "drafts stay out of the sitemap"
fi
chk "$(curl -s $B/camps/$BSLUG | grep -c "<title>$BNAME — Bim Kids</title>")" 1 "camp page gets its own title"
chk "$(curl -s $B/camps/$BSLUG | grep -c 'rel="canonical"')" 1 "canonical tag present"
chk "$(curl -s $B/camps/$BSLUG | grep -c '"@type": "Event"\|"@type":"Event"')" 1 "Event schema on camp page"
chk "$(curl -s $B/ | grep -c '"@type": "Organization"\|"@type":"Organization"')" 1 "Organization schema on homepage"
chk "$(curl -s -o /dev/null -w '%{http_code}' $B/camps/never-existed-camp)" 404 "unknown camp returns a real 404"
FPSLUG=$(curl -s $B/api/my/camps -H "Authorization: Bearer $TA"|jq "[c['slug'] for c in d['camps'] if c['name']=='Full Params'][0]")
chk "$(curl -s -o /dev/null -w '%{http_code}' $B/camps/$FPSLUG)" 200 "published camp with sparse media is still fully live (media never required)"

echo "=== OUTPUT ESCAPING / XSS (server-rendered pages) ==="
# A camp name crafted to break out of the <script type=ld+json> block. Before the
# fix, JSON.stringify left "</script>" intact and the injected tag executed.
XSSID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" \
  --data-binary "{\"name\":\"</script><script>window.__pwned=1</script> XSS Camp\",\"desc\":\"<img src=x onerror=alert(1)>\",\"endDate\":\"$FUTURE_END\"}" | jq "d['camp']['id']")
curl -s -X PUT $B/api/my/camps/$XSSID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
XSLUG=$(curl -s $B/api/camps/$XSSID | jq "d['camp']['slug']")
XPAGE=$(curl -s $B/camps/$XSLUG)
chk "$(echo "$XPAGE" | grep -c '<script>window.__pwned=1</script>')" 0 "JSON-LD cannot be broken out of with a crafted camp name"
chk "$(echo "$XPAGE" | grep -c '<img src=x onerror=alert(1)>')" 0 "raw <img onerror> tag from camp desc is never live HTML (escaped in body, \\u003c-escaped in JSON-LD)"
chk "$(echo "$XPAGE" | grep -c '&lt;img src=x')" 1 "camp desc is HTML-escaped in the server-rendered body"
# The legitimate JSON-LD must still be valid JSON after escaping.
chk "$(echo "$XPAGE" | python3 -c "
import sys,re,json
h=sys.stdin.read()
m=re.search(r'application/ld\+json\">(.*?)</script>',h,re.S)
try: json.loads(m.group(1)); print('ok')
except Exception: print('bad')")" "ok" "JSON-LD is still valid JSON after script-safe escaping"
chk "$(curl -s -o /dev/null -w '%{http_code}' $B/api/never-existed)" 404 "unknown API path returns JSON 404"

echo "=== PER-DAY PRICE UNIT ==="
DAYCID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TA" -d '{"name":"Per Day Camp","price":80,"priceUnit":"day"}'|jq "d['camp']['id']")
chk "$(curl -s $B/api/camps/$DAYCID|jq "d['camp']['priceUnit']")" "day" "camp can be priced per day"
curl -s -X PUT $B/api/my/camps/$DAYCID -H "$J" -H "Authorization: Bearer $TA" -d '{"priceUnit":"week"}' >/dev/null
chk "$(curl -s $B/api/camps/$DAYCID|jq "d['camp']['priceUnit']")" "week" "price unit editable back to week"
chk "$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TA" -d '{"name":"Bad Unit Camp","priceUnit":"fortnight"}'|jq "d['camp']['priceUnit']")" "week" "invalid price unit falls back to week"

echo ""
echo "FULL CHECK: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

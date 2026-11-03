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
rm -rf /tmp/wa && mkdir -p /tmp/wa
DATA_DIR=/tmp/wa ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3370 node server.js > /tmp/wa.log 2>&1 &
SRV=$!; wait_ready "$SRV" 3370
B=localhost:3370; J='Content-Type: application/json'
pass=0; fail=0
jq(){ python3 -c "import json,sys; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
chk(){ if [ "$1" == "$2" ]; then echo "  ✓ $3"; pass=$((pass+1)); else echo "  ✗ $3 — expected [$2] got [$1]"; fail=$((fail+1)); fi; }
TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}'|jq "d['token']")

echo "=== UNCLAIMED DEFAULTS ==="
ALL=$(curl -s $B/api/camps)
# email-only camp: MIST (Science & Technology, email no phone) -> email
M=$(echo "$ALL"|jq "[c['contactMethod'] for c in d['camps'] if c['name']=='Science & Technology Summer Camp'][0]")
chk "$M" "email" "email-only camp defaults to email"
# phone-only camp: Summer Art Club (262-5500, no email) -> whatsapp
M=$(echo "$ALL"|jq "[(c['contactMethod'],c['waNumber']) for c in d['camps'] if c['name']=='Summer Art Club for Kids'][0]")
chk "$M" "('whatsapp', '12462625500')" "phone-only camp defaults to WhatsApp with normalized number"
# both on file: Tennis (email + 253-1517) -> email per spec
M=$(echo "$ALL"|jq "[c['contactMethod'] for c in d['camps'] if c['name']=='2026 Tennis Summer Camp'][0]")
chk "$M" "email" "camp with BOTH email and phone defaults to email"
# neither: Roots & Rise -> null / greyed
M=$(echo "$ALL"|jq "[(c['contactMethod'],c['requestsEnabled']) for c in d['camps'] if 'Roots' in c['name']][0]")
chk "$M" "(None, False)" "camp with neither stays greyed out"
N=$(echo "$ALL"|jq "sum(1 for c in d['camps'] if c['requestsEnabled'])")
echo "  (enquiry-enabled camps now: $N — was 22 with email-only routing)"

echo "=== WHATSAPP ENQUIRY FLOW ==="
WID=$(echo "$ALL"|jq "[c['id'] for c in d['camps'] if c['name']=='Summer Art Club for Kids'][0]")
R=$(curl -s -X POST $B/api/leads -H "$J" -d "{\"campId\":$WID,\"name\":\"Wa Parent\",\"email\":\"wp@x.com\",\"phone\":\"246-111-2222\",\"childrenCount\":\"2\",\"ages\":[6,9],\"message\":\"Do you have space in July?\"}")
chk "$(echo "$R"|jq "d['whatsapp']['number']")" "12462625500" "lead returns wa.me number"
T=$(echo "$R"|jq "d['whatsapp']['text']")
chk "$(echo "$T" | grep -c "interested in Summer Art Club for Kids")" 1 "message says interested in (camp name)"
chk "$(echo "$T" | grep -c "Wa Parent")" 1 "parent details included"
chk "$(echo "$T" | grep -c "camps/summer-art-club-for-kids" | head -1)" 2 "listing link included (in body + claim note)"
chk "$(echo "$T" | grep -c "claim your camp listing for free")" 1 "claim note included for unclaimed camp"
chk "$(echo "$T" | grep -c "Do you have space in July?")" 1 "parent's question included"
N=$(curl -s $B/api/my/leads -H "Authorization: Bearer $TA"|jq "len([l for l in d['leads'] if l['campId']==$WID])")
chk "$N" 1 "enquiry recorded in the console too"

echo "=== CLAIMED ORGANIZER PREFERENCE ==="
curl -s -X POST $B/api/auth/register -H "$J" -d '{"email":"wa@org.bb","password":"WaPassword2026!","organizerName":"Wa Org","phone":"234-5678"}' >/dev/null
VT=$(grep -o "verify-email?token=[a-f0-9]*" /tmp/wa.log|tail -1|sed 's/.*token=//'); curl -s "$B/api/auth/verify-email?token=$VT">/dev/null
TO=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"wa@org.bb","password":"WaPassword2026!"}'|jq "d['token']")
FUT=$(date -d "+60 days" +%Y-%m-%d 2>/dev/null || python3 -c "import datetime;print((datetime.date.today()+datetime.timedelta(days=60)).isoformat())")
C=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Wa Pref Camp\",\"preferredContact\":\"whatsapp\",\"endDate\":\"$FUT\"}"|jq "d.get('error','')")
chk "$(echo $C | grep -c 'Verify your phone')" 1 "unverified phone cannot choose WhatsApp"
WCID=$(curl -s -X POST $B/api/my/camps -H "$J" -H "Authorization: Bearer $TO" -d "{\"name\":\"Wa Pref Camp\",\"preferredContact\":\"email\",\"endDate\":\"$FUT\"}"|jq "d['camp']['id']")
chk "$([ "$WCID" != "" ] && echo ok)" ok "email preference accepted"
curl -s -X PUT $B/api/my/camps/$WCID -H "$J" -H "Authorization: Bearer $TO" -d '{"published":true}' >/dev/null
# admin verifies their phone, then whatsapp becomes selectable
# grant phone verification directly (the admin PATCH path is covered in full_check)
python3 -c "
import sqlite_fixture as sqlite3
db=sqlite3.connect('/tmp/wa/bimkids.db')
db.execute(\"UPDATE users SET phoneVerified=1 WHERE email='wa@org.bb'\")
db.commit()"
C=$(curl -s -X PUT $B/api/my/camps/$WCID -H "$J" -H "Authorization: Bearer $TO" -d '{"preferredContact":"whatsapp"}'|jq "d['camp']['preferredContact']")
chk "$C" "whatsapp" "verified phone can choose WhatsApp"
R=$(curl -s -X POST $B/api/leads -H "$J" -d "{\"campId\":$WCID,\"name\":\"P2\",\"email\":\"p2@x.com\",\"childrenCount\":\"1\",\"ages\":[8]}")
chk "$(echo "$R"|jq "d['whatsapp']['number']")" "12462345678" "7-digit local number normalized to full international"
chk "$(echo "$R"|jq "'claim your camp' in d['whatsapp']['text']")" "False" "claimed camp message has NO claim note"
# flip back to email -> email flow works
curl -s -X PUT $B/api/my/camps/$WCID -H "$J" -H "Authorization: Bearer $TO" -d '{"preferredContact":"email"}' >/dev/null
R=$(curl -s -X POST $B/api/leads -H "$J" -d "{\"campId\":$WCID,\"name\":\"P3\",\"email\":\"p3@x.com\",\"childrenCount\":\"1\",\"ages\":[7]}")
chk "$(echo "$R"|jq "'whatsapp' in d")" "False" "email preference routes via email (no wa payload)"

echo ""
echo "WA RESULT: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

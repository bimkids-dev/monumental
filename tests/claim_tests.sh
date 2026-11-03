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
ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3325 node server.js > /tmp/server.log 2>&1 &
SRV=$!; wait_ready "$SRV" 3325
B=localhost:3325; J='Content-Type: application/json'
pass=0; fail=0
chk(){ if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  ✓ $3"; else fail=$((fail+1)); echo "  ✗ $3 (expected [$2] got [$1])"; fi; }
linkfor(){ grep -o "$1?token=[a-f0-9]*" /tmp/server.log | tail -1 | sed 's/.*token=//'; }

echo "=== UNCLAIMED FLAG ==="
CID=$(curl -s $B/api/camps | python3 -c "import json,sys;print(json.load(sys.stdin)['camps'][0]['id'])")
U=$(curl -s $B/api/camps/$CID | python3 -c "import json,sys;print(json.load(sys.stdin)['camp']['unclaimed'])")
chk "$U" "True" "seeded (admin-owned) camp shows unclaimed=true"

echo "=== SUBMIT CLAIM ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/claims -H "$J" -d "{\"campId\":$CID,\"name\":\"Noah Campbell\",\"email\":\"noah@surfbb.com\",\"phone\":\"246-287-3449\",\"message\":\"I run this surf camp\"}")
chk "$C" 201 "claim submitted, no account needed"
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/claims -H "$J" -d "{\"campId\":$CID,\"name\":\"Noah\",\"email\":\"noah@surfbb.com\"}")
chk "$C" 409 "duplicate pending claim (same email/camp) rejected"
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/claims -H "$J" -d "{\"campId\":99999,\"name\":\"X\",\"email\":\"x@x.com\"}")
chk "$C" 404 "claim on nonexistent camp rejected"

echo "=== ADMIN REVIEW REQUIRED ==="
TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")
C=$(curl -s -o /dev/null -w "%{http_code}" $B/api/admin/claims)
chk "$C" 401 "claims list requires admin login"
CLID=$(curl -s $B/api/admin/claims -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(json.load(sys.stdin)['claims'][0]['id'])")
chk "$([ -n "$CLID" ] && echo ok)" ok "admin sees the pending claim"

echo "=== APPROVE: NEW USER PATH ==="
curl -s -X PATCH $B/api/admin/claims/$CLID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"approve"}' > /dev/null
ST=$(curl -s $B/api/admin/claims -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(json.load(sys.stdin)['claims'][0]['status'])")
chk "$ST" "approved" "claim marked approved (not yet completed — awaiting email link click)"
U=$(curl -s $B/api/camps/$CID | python3 -c "import json,sys;print(json.load(sys.stdin)['camp']['unclaimed'])")
chk "$U" "True" "camp STILL shows unclaimed — ownership not transferred until link clicked"
CTOK=$(linkfor "claim-account")
chk "$([ ${#CTOK} -eq 64 ] && echo 64)" 64 "claim email sent with a token"

echo "=== REDEEM CLAIM LINK ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/auth/claim-password -H "$J" -d "{\"token\":\"$CTOK\",\"newPassword\":\"short\"}")
chk "$C" 400 "weak password rejected on claim redemption"
M=$(curl -s -X POST $B/api/auth/claim-password -H "$J" -d "{\"token\":\"$CTOK\",\"newPassword\":\"NoahSurfsBB2026!\"}" | python3 -c "import json,sys;print(json.load(sys.stdin)['ok'])")
chk "$M" "True" "claim link redeemed, password set"
U=$(curl -s $B/api/camps/$CID | python3 -c "import json,sys;print(json.load(sys.stdin)['camp']['unclaimed'])")
chk "$U" "False" "camp is now claimed (unclaimed=false) after redemption"
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/auth/claim-password -H "$J" -d "{\"token\":\"$CTOK\",\"newPassword\":\"AnotherPass2026!\"}")
chk "$C" 400 "claim link is single-use"
TN=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"noah@surfbb.com","password":"NoahSurfsBB2026!"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")
chk "$([ -n "$TN" ] && echo ok)" ok "Noah can now log in with his chosen password"
MINE=$(curl -s $B/api/my/camps -H "Authorization: Bearer $TN" | python3 -c "import json,sys;c=json.load(sys.stdin)['camps'];print(len(c), c[0]['id'])")
chk "$MINE" "1 $CID" "Noah's dashboard shows exactly the claimed camp, owned by him"
ST=$(curl -s $B/api/admin/claims -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(json.load(sys.stdin)['claims'][0]['status'])")
chk "$ST" "completed" "claim record marked completed"

echo "=== OWNERSHIP ENFORCED POST-CLAIM ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X PUT $B/api/my/camps/$CID -H "$J" -H "Authorization: Bearer $TA" -d '{"subtitle":"admin can still edit"}')
chk "$C" 200 "admin can still edit the now-claimed camp"
C=$(curl -s -X PUT $B/api/my/camps/$CID -H "$J" -H "Authorization: Bearer $TN" -d '{"subtitle":"Noah edits his own"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['camp']['subtitle'])")
chk "$C" "Noah edits his own" "Noah can edit his newly-claimed camp"
C=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/api/claims -H "$J" -d "{\"campId\":$CID,\"name\":\"Imposter\",\"email\":\"fake@x.com\"}")
chk "$C" 409 "can't claim an already-claimed listing"

echo "=== ALREADY-VERIFIED USER: INSTANT TRANSFER PATH ==="
CID2=$(curl -s $B/api/camps | python3 -c "import json,sys;print([c['id'] for c in json.load(sys.stdin)['camps'] if c['unclaimed']][0])")
curl -s -X POST $B/api/claims -H "$J" -d "{\"campId\":$CID2,\"name\":\"Noah Campbell\",\"email\":\"noah@surfbb.com\",\"message\":\"second camp, same verified email\"}" > /dev/null
CLID2=$(curl -s $B/api/admin/claims -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print([c['id'] for c in json.load(sys.stdin)['claims'] if c['campId']==$CID2][0])")
R=$(curl -s -X PATCH $B/api/admin/claims/$CLID2 -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"approve"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['transferred'])")
chk "$R" "True" "already-verified email: instant transfer, no email loop needed"
U=$(curl -s $B/api/camps/$CID2 | python3 -c "import json,sys;print(json.load(sys.stdin)['camp']['unclaimed'])")
chk "$U" "False" "second camp transferred immediately"
MINE=$(curl -s $B/api/my/camps -H "Authorization: Bearer $TN" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['camps']))")
chk "$MINE" 2 "Noah now owns both his camps"

echo "=== REJECTION ==="
CID3=$(curl -s $B/api/camps | python3 -c "import json,sys;print([c['id'] for c in json.load(sys.stdin)['camps'] if c['unclaimed']][0])")
curl -s -X POST $B/api/claims -H "$J" -d "{\"campId\":$CID3,\"name\":\"Random Person\",\"email\":\"random@nowhere.com\"}" > /dev/null
CLID3=$(curl -s $B/api/admin/claims -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print([c['id'] for c in json.load(sys.stdin)['claims'] if c['campId']==$CID3][0])")
R=$(curl -s -X PATCH $B/api/admin/claims/$CLID3 -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"reject"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['ok'])")
chk "$R" "True" "admin can reject a claim"
U=$(curl -s $B/api/camps/$CID3 | python3 -c "import json,sys;print(json.load(sys.stdin)['camp']['unclaimed'])")
chk "$U" "True" "rejected camp remains unclaimed"
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/claims/$CLID3 -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"approve"}')
chk "$C" 409 "already-resolved claim can't be re-actioned"

echo "=== NON-ADMIN LOCKOUT ==="
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/claims/$CLID3 -H "$J" -H "Authorization: Bearer $TN" -d '{"action":"approve"}')
chk "$C" 403 "non-admin (Noah) cannot approve claims"

echo ""
echo "CLAIM RESULT: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

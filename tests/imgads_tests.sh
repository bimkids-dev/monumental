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
ADMIN_EMAIL=admin@bimkids.bb ADMIN_PASSWORD='Adm1n-Str0ng-Pass!' PORT=3300 node server.js > /tmp/server.log 2>&1 &
SRV=$!; wait_ready "$SRV" 3300
B=localhost:3300; J='Content-Type: application/json'
pass=0; fail=0
chk(){ if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  ✓ $3"; else fail=$((fail+1)); echo "  ✗ $3 (expected [$2] got [$1])"; fi; }
b64(){ base64 -w0 "$1"; }
submit(){ # name zones exclusive imagefile mime
  python3 - "$1" "$2" "$3" "$4" "$5" <<'PY'
import json,sys,base64,urllib.request
name,zones,excl,img,mime=sys.argv[1:6]
data=base64.b64encode(open(img,'rb').read()).decode()
body=json.dumps({"businessName":name,"email":name.lower().replace(" ","")+"@x.bb","linkUrl":"https://example.bb/"+name.lower().replace(" ",""),
  "zones":json.loads(zones),"exclusive":excl=="1","image":f"data:{mime};base64,{data}"}).encode()
req=urllib.request.Request("http://localhost:3300/api/ads/submit",data=body,headers={"Content-Type":"application/json"})
try:
  r=urllib.request.urlopen(req); print(r.status)
except urllib.error.HTTPError as e: print(e.code, e.read().decode()[:120])
PY
}

echo "=== IMAGE VALIDATION ==="
C=$(submit "Chefette" '["home","search","camp"]' 0 /tmp/ad_ok.png image/png)
chk "$C" 201 "valid 600×600 PNG accepted (bundle: all 3 zones)"
C=$(submit "BannerCo" '["home"]' 0 /tmp/ad_banner.png image/png | head -c3)
chk "$C" 400 "wrong dimensions (728×90) rejected"
C=$(submit "FakeCo" '["home"]' 0 /tmp/fake.png image/png | head -c3)
chk "$C" 400 "fake PNG (script disguised as image) rejected by byte inspection"
C=$(submit "MimeLie" '["home"]' 0 /tmp/ad_ok2.jpg image/png | head -c3)
chk "$C" 400 "JPEG claiming to be PNG rejected (type must match bytes)"

echo "=== FILE STORAGE & SERVING ==="
TA=$(curl -s -X POST $B/api/auth/login -H "$J" -d '{"email":"admin@bimkids.bb","password":"Adm1n-Str0ng-Pass!"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")
IMG=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(json.load(sys.stdin)['ads'][0]['imageUrl'])")
CT=$(curl -s -o /dev/null -w "%{http_code} %{content_type}" "$B$IMG")
chk "$CT" "200 image/png" "uploaded image stored and served with correct type"

echo "=== ZONES & ROTATION ==="
AID=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(json.load(sys.stdin)['ads'][0]['id'])")
curl -s -X PATCH $B/api/admin/ads/$AID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}' > /dev/null
for z in home search camp; do
  N=$(curl -s "$B/api/ads/active?zone=$z" | python3 -c "import json,sys;a=json.load(sys.stdin)['ad'];print(a['businessName'] if a else 'none')")
  chk "$N" "Chefette" "bundle ad serves in '$z' zone"
done
# add a home-only ad, check rotation shows both over many requests
submit "PizzaBB" '["home"]' 0 /tmp/ad_ok2.jpg image/jpeg > /dev/null
PID=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print([a['id'] for a in json.load(sys.stdin)['ads'] if a['businessName']=='PizzaBB'][0])")
curl -s -X PATCH $B/api/admin/ads/$PID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}' > /dev/null
SEEN=$(for i in $(seq 1 30); do curl -s "$B/api/ads/active?zone=home" | python3 -c "import json,sys;print(json.load(sys.stdin)['ad']['businessName'])"; done | sort -u | tr '\n' ',')
chk "$SEEN" "Chefette,PizzaBB," "rotation: both advertisers appear across 30 home-page loads"
N=$(curl -s "$B/api/ads/active?zone=search" | python3 -c "import json,sys;print(json.load(sys.stdin)['ad']['businessName'])")
chk "$N" "Chefette" "home-only ad never leaks into search zone"

echo "=== POOL CAP (5 per zone) ==="
for i in 1 2 3 4; do submit "Filler$i" '["search"]' 0 /tmp/ad_ok.png image/png > /dev/null; done
IDS=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(' '.join(str(a['id']) for a in json.load(sys.stdin)['ads'] if a['businessName'].startswith('Filler')))")
for id in $IDS; do curl -s -X PATCH $B/api/admin/ads/$id -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}' > /dev/null; done
P=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(json.load(sys.stdin)['pool']['search'])")
chk "$P" 5 "search pool now at 5/5 (Chefette + 4 fillers)"
submit "SixthCo" '["search"]' 0 /tmp/ad_ok.png image/png > /dev/null
SID=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print([a['id'] for a in json.load(sys.stdin)['ads'] if a['businessName']=='SixthCo'][0])")
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/ads/$SID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}')
chk "$C" 409 "activating a 6th ad in a full zone blocked (409)"
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/ads/$SID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"reject"}')
chk "$C" 200 "…but it can still be rejected"

echo "=== EXCLUSIVE ==="
submit "MegaBrand" '[]' 1 /tmp/ad_ok.png image/png > /dev/null
MID=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print([a['id'] for a in json.load(sys.stdin)['ads'] if a['businessName']=='MegaBrand'][0])")
C=$(curl -s -X PATCH $B/api/admin/ads/$MID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}' | python3 -c "import json,sys;print(json.load(sys.stdin).get('error','')[:9])")
chk "$C" "Exclusive" "exclusive blocked while other ads are live (needs all slots free)"
# end everything, then activate exclusive
LIVE=$(curl -s $B/api/admin/ads -H "Authorization: Bearer $TA" | python3 -c "import json,sys;print(' '.join(str(a['id']) for a in json.load(sys.stdin)['ads'] if a['status']=='active'))")
for id in $LIVE; do curl -s -X PATCH $B/api/admin/ads/$id -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"end"}' > /dev/null; done
C=$(curl -s -X PATCH $B/api/admin/ads/$MID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}' | python3 -c "import json,sys;print(json.load(sys.stdin)['ad']['status'])")
chk "$C" "active" "exclusive activates once slots are clear"
ALL=$(for z in home search camp; do curl -s "$B/api/ads/active?zone=$z" | python3 -c "import json,sys;print(json.load(sys.stdin)['ad']['businessName'])"; done | sort -u | tr -d '\n')
chk "$ALL" "MegaBrand" "exclusive ad owns every zone"
C=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH $B/api/admin/ads/$AID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"activate","days":30}')
chk "$C" 409 "normal ads blocked while exclusive is live"

echo "=== PRIVACY & CLEANUP ==="
K=$(curl -s "$B/api/ads/active?zone=home" | python3 -c "import json,sys;print(sorted(json.load(sys.stdin)['ad'].keys()))")
chk "$K" "['altText', 'businessName', 'id', 'imageUrl', 'linkUrl']" "public payload: no email/phone/notes"
FCOUNT_BEFORE=$(ls data/ad-images | wc -l)
curl -s -X PATCH $B/api/admin/ads/$SID -H "$J" -H "Authorization: Bearer $TA" -d '{"action":"reject"}' > /dev/null 2>&1
curl -s -X DELETE $B/api/admin/ads/$SID -H "Authorization: Bearer $TA" > /dev/null
FCOUNT_AFTER=$(ls data/ad-images | wc -l)
chk "$((FCOUNT_BEFORE-FCOUNT_AFTER))" 1 "deleting an ad removes its image file from disk"

echo ""
echo "IMAGE ADS RESULT: $pass passed, $fail failed"
kill $SRV 2>/dev/null

[ "$fail" -eq 0 ]

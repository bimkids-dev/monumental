#!/bin/bash
# Runs every suite in sequence with a clean server between each.
# Usage: bash tests/run_all.sh
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[ -f /tmp/imgs.json ] || python3 tests/make_fixtures.py

SUITES="full_check july12_tests claim_tests imgads_tests analytics_tests wa_tests reviews_tests"
total_pass=0
total_fail=0
failed_suites=""

for s in $SUITES; do
  pkill -f "node server.js" 2>/dev/null
  sleep 2
  out=$(bash "tests/$s.sh" 2>/dev/null)
  line=$(echo "$out" | grep -E "RESULT:|FULL CHECK:" | tail -1)
  p=$(echo "$line" | grep -oE '[0-9]+ passed' | grep -oE '[0-9]+')
  f=$(echo "$line" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+')
  p=${p:-0}; f=${f:-0}
  total_pass=$((total_pass + p))
  total_fail=$((total_fail + f))
  if [ "$f" != "0" ] || [ "$p" = "0" ]; then
    failed_suites="$failed_suites $s"
    echo "  ✗ $s — $line"
    echo "$out" | grep '✗' | head -8
  else
    echo "  ✓ $s — $p passed"
  fi
done

pkill -f "node server.js" 2>/dev/null
echo ""
echo "TOTAL: $total_pass passed, $total_fail failed"
if [ -n "$failed_suites" ]; then
  echo "Re-run these individually before assuming a real regression —"
  echo "a stray server is the usual cause:$failed_suites"
  exit 1
fi

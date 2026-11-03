#!/bin/bash
set -u
cd "$(dirname "$0")/.."
failed=0
for suite in full_check july12_tests claim_tests imgads_tests analytics_tests wa_tests reviews_tests; do
  echo "Running $suite"
  if ! bash "tests/$suite.sh"; then failed=1; fi
done
if ! python3 tests/security_regressions.py; then failed=1; fi
if ! python3 tests/camp_archive_regressions.py; then failed=1; fi
if ! node tests/frontend_render.cjs; then failed=1; fi
exit "$failed"

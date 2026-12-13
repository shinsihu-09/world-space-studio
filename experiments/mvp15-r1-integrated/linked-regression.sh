#!/usr/bin/env bash
set -euo pipefail
# Divide long-running Earth tests into independent groups under the child time limit.
files=(standalone/*.test.mjs tests/*.test.mjs)
fail=0
for ((i=0;i<${#files[@]};i+=3)); do
 echo "START $i ${files[@]:i:3}"
 timeout 180s node --max-old-space-size=1024 --test --test-concurrency=1 "${files[@]:i:3}" || fail=1
done
for n in 09 10 12; do
 mkdir -p p$n-evidence
 timeout 120s node --max-old-space-size=1024 "experiments/mvp15-p$n/heldout.mjs" || fail=1
done
python experiments/mvp15-p12/independent.py || fail=1
exit "$fail"

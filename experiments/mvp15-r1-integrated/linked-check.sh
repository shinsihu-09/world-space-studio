#!/usr/bin/env bash
set -euo pipefail
R=experiments/mvp15-r1-integrated
mkdir -p linked-evidence
export UV_THREADPOOL_SIZE=1
node $R/linked-build.mjs
for spec in 'normal 37' 'shortage 29' 'shortage 53'; do
  read -r scenario seed <<< "$spec"
  timeout 180s node --v8-pool-size=1 --max-old-space-size=1024 $R/linked-audit.mjs "$scenario" "$seed" | tee "linked-evidence/audit-$seed.log"
  test -s "linked-evidence/audit-$seed.log"
done
for scenario in shortage normal; do
  timeout 180s node --v8-pool-size=1 --max-old-space-size=1024 $R/linked-verify.mjs "$scenario" > "linked-evidence/linked-$scenario.log" 2>&1 || {
    cat "linked-evidence/linked-$scenario.log"
    exit 1
  }
  cat "linked-evidence/linked-$scenario.log"
done

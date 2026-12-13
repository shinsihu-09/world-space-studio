#!/usr/bin/env bash
set -euo pipefail
R=experiments/mvp15-r1-integrated
export UV_THREADPOOL_SIZE=1
for scenario in normal shortage; do
 for trial in 1 2 3; do
  modes="layers individual factor"
  if [ "$trial" = 2 ]; then modes="factor individual layers"; fi
  for mode in $modes; do
   timeout 180s node --v8-pool-size=1 --max-old-space-size=1024 $R/layers-trial.mjs "$scenario" "$mode" "$trial"
  done
 done
done
node $R/layers-report.mjs

#!/usr/bin/env bash
set -eu
R=experiments/mvp15-r1-integrated
export UV_THREADPOOL_SIZE=1
for scenario in normal shortage; do
 seed=37; if [ "$scenario" = shortage ]; then seed=29; fi
 for mode in factor individual; do
  file=factor; if [ "$mode" = individual ]; then file=ablation; fi
  timeout 180 node --v8-pool-size=1 --max-old-space-size=1024 $R/$file-verify.mjs $scenario $seed $mode 1
 done
done
timeout 180 node --v8-pool-size=1 --max-old-space-size=1024 --cpu-prof --cpu-prof-dir=../evidence $R/factor-verify.mjs normal 37 factor 0

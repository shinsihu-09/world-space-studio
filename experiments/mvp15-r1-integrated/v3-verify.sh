#!/usr/bin/env bash
set -euo pipefail
R=experiments/mvp15-r1-integrated
out=${1:-third-results}
mkdir -p "$out"
export UV_THREADPOOL_SIZE=1
for s in normal shortage;do
 timeout 180 node "$R/v3-modules.mjs" "$s" >"$out/modules-$s.log"
 timeout 180 node "$R/v3-cells.mjs" "$s" >"$out/cells-$s.log"
done

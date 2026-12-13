#!/usr/bin/env bash
set -u
R=experiments/mvp15-r1-integrated
export UV_THREADPOOL_SIZE=1 N=100 SCENARIO=normal
mkdir -p ../evidence p07-session-evidence
check_run(){
 local id="$1"
 shift
 timeout 180s node --max-old-space-size=1024 --v8-pool-size=1 "$@" > "../evidence/$id.log" 2>&1
 echo "$id $?"
}
check_run p07 --test --test-concurrency=1 experiments/mvp15-p07-parallel/*.test.mjs experiments/mvp15-p04-r05/index.test.mjs experiments/mvp15-p02-soa/test.mjs
check_run standard --test --test-concurrency=1 standalone/*.test.mjs tests/*.test.mjs
check_run p03 experiments/mvp15-p03-integrated/verify.mjs smoke
check_run native100 $R/verify.mjs 100 shortage 29
check_run native1000 $R/verify.mjs 1000 normal 37
check_run eco-normal $R/coupled-verify.mjs normal 37
check_run eco-shortage $R/coupled-verify.mjs shortage 29

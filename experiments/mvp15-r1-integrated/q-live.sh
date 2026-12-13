#!/usr/bin/env bash
set -eu
R=experiments/mvp15-r1-integrated
for s in normal shortage;do
 for i in 1 2 3;do
  if [[ "$s" == normal && "$i" == 1 && "${1:-}" == resume ]];then continue;fi
  order='1 2 4'
  if [[ "$i" == 2 ]];then order='4 2 1';fi
  for n in $order;do
   taskset -c "0-$((n-1))" timeout 180 node "$R/q-live.generated.mjs" "$s" "$n"
  done
 done
done

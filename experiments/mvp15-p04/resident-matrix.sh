#!/usr/bin/env bash
set -euo pipefail
: "${1:?usage: resident-matrix.sh OUTPUT_DIRECTORY [CASE ...]}"
target=$1
shift
if [[ $# -eq 0 ]]; then set -- 1000-normal 100-normal 100-shortage 100-shock; fi
mkdir -p "$target"
for case_name in "$@"; do
  for workers in 2 1; do
    for pair in 1 2 3; do
      order=(0 "$workers")
      if [[ $pair == 2 ]]; then order=("$workers" 0); fi
      for count in "${order[@]}"; do
        filename="$target/$case_name-w$workers-p$pair-n$count"
        timeout 180 node --max-old-space-size=1280 experiments/mvp15-p04/resident-bench.mjs \
          "$case_name" "$count" "$pair" > "$filename.json" 2> "$filename.stderr"
      done
    done
  done
done

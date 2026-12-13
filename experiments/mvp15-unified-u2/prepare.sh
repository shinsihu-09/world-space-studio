#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=5aa3cffd6e78b3154f8802ea5a8162fbed5509a1
observation=a5e1269855832528403a11c0aee2cd9b3e60795b
test "$(git rev-parse HEAD:experiments/mvp15-p03-integrated)" = "$(git rev-parse "$base":experiments/mvp15-p03-integrated)"
node -e 'if (process.versions.node.split(".")[0] !== "22") process.exit(1)'
for name in w02-renewal w09-recovery mvp2-c01 mvp15-c02 mvp15-p02 mvp15-p02-soa mvp15-p03-integrated; do
  node "experiments/$name/build.mjs"
done
path=experiments/mvp15-unified-u2/generated
mkdir "$path"
for file in admission channel observation; do
  input="experiments/mvp15-p07-parallel/$file.mjs"
  git show "$observation:$input" > "$path/$file.mjs"
  test "$(git hash-object "$path/$file.mjs")" = "$(git rev-parse "$observation:$input")"
done

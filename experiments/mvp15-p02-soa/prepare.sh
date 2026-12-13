set -euo pipefail
test "$(node -p 'process.versions.node.split(".")[0]')" = 22
for name in w02-renewal w09-recovery mvp2-c01 mvp15-c02 mvp15-p02 mvp15-p02-soa; do
  node "experiments/$name/build.mjs"
done
node experiments/mvp15-p02-soa/build.mjs --ref --profile
node experiments/mvp15-p02-soa/build.mjs --profile
sha256sum experiments/mvp15-p02-soa/out/*.mjs

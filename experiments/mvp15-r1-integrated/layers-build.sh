#!/usr/bin/env bash
set -euo pipefail
mkdir -p p07-evidence
for n in w02-renewal w09-recovery mvp2-c01 mvp15-c02 mvp15-p02 mvp15-p02-soa mvp15-p03-integrated; do node experiments/$n/build.mjs; done
node experiments/mvp15-p07-parallel/build-causal.mjs
node experiments/mvp15-p07-parallel/build-belief.mjs
for n in mvp15-p08 mvp15-p09 mvp15-p10 mvp15-p11 mvp15-a2-event mvp15-r1-integrated; do node experiments/$n/build.mjs; done
for n in ablation factor region; do node experiments/mvp15-r1-integrated/$n-build.mjs; done
node experiments/mvp15-r1-integrated/layers-generate.mjs

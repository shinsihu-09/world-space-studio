set -e
for n in w02-renewal w09-recovery mvp2-c01 mvp15-c02 mvp15-p02 mvp15-p02-soa mvp15-p03-integrated; do node experiments/$n/build.mjs; done
node experiments/mvp15-p04/build.mjs
node experiments/mvp15-p04/build-resident.mjs

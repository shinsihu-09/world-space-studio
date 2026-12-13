set -eu
D=experiments/mvp15-p04
E=${2:-p04-evidence}
mkdir -p "$E"
bash "$D/build.sh"
node "$D/profile.mjs" >"$E/profile.json"
timeout 120 node "$D/prepare.mjs" "$1" >"$E/prepare.log"
timeout 120 node "$D/smoke.mjs" >"$E/smoke.log"
node "$D/faults.mjs" >"$E/faults.jsonl"
node "$D/audit.mjs" >"$E/audit.jsonl"
for n in 1 2 4; do
 python "$D/budget.py" 240 node "$D/exact.mjs" "$n" >"$E/exact-$n.jsonl"
done
bash "$D/matrix.sh" >"$E/bench.jsonl"
python "$D/compare.py" "$E" >"$E/report.json"
for i in 1 2 3; do
 order='0 2'
 if [ "$i" = 2 ]; then order='2 0'; fi
 for n in $order; do
  python "$D/budget.py" 120 node "$D/team.mjs" "$n" "$i" >>"$E/team.jsonl"
 done
done
python "$D/budget.py" 120 python "$D/browser.py" "$E" >"$E/ui.jsonl"
node --test experiments/mvp15-p02-soa/test.mjs >"$E/p02.log"
python "$D/budget.py" 1100 node --test --test-concurrency=1 standalone/*.test.mjs tests/*.test.mjs >"$E/regression.log"

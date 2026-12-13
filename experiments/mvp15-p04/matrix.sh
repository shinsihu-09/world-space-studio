set -eu
D=experiments/mvp15-p04
for c in 100-normal 100-shortage 100-shock 1000-normal; do
 for pair in 1 2 3; do
  order='0 1 2 4'
  if [ "$pair" = 2 ]; then order='4 2 1 0'; fi
  for n in $order; do
   echo "$c $pair $n" >&2
   timeout 120 node "$D/bench.mjs" "$c" "$n" "$pair"
  done
 done
done

# F09 entry evidence 059 · Five-day river to coast test

Run from any directory with Node.js 22 or newer.

    node run.mjs OUTPUT_DIRECTORY
    node run.mjs LEGACY_OUTPUT_DIRECTORY --legacy

The runner copies the pinned preview to a disposable directory and applies
the existing F05-to-F06 profile hooks there. The historical input is the
five-day NOAA bundle already pinned in the repository. The ocean still uses
its existing synthetic seasonal settings and assumed river temperature.
The legacy command records the 24-hour control and deliberately reaches the
uncompensated cumulative water ledger rejection at 399,660 seconds.

The extended candidate keeps the numeric tolerance and process equations.
It carries the floating-point compensation terms in the research checkpoint.
The run checks internal transfer once per minute, compares the first day
with the 24-hour coast runner, replays from the two-day checkpoint and
checks source exhaustion. The release from the land experiment is credited
to the ocean experiment. Land thermal storage and field discharge skill
are outside this candidate. Five days is the pinned source limit.

For the isolated 30-day source and independent coastal temperature
comparison, see [the 30-day experiment](../e-f06-coast-30d/README.md).
For the fixed-depth July initialization comparison, see
[the coastal initialization experiment](../e-f06-coast-initial/README.md).

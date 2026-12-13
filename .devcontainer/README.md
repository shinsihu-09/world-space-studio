# P04 resource setup only — no benchmark auto-start
This isolated setup branch preserves R07 3051dbc74578a627519b6d60f54a8780b34c6e85. It does NOT accept P04 or reopen prior failed experiments.
Before creating a Codespace, check personal account included compute AND storage and confirm a hard zero-spend limit (or no payment method). If not verified, do not create. Select an available 8-core machine; hostRequirements is a selection filter, not measured CPU availability. Do not select a larger paid machine. No automatic build, benchmark, external upload or server launch is configured.
Once created, use Terminal:
```sh
node --version
node -p "require('node:os').availableParallelism()"
cat /proc/self/cgroup
grep ' - cgroup2 ' /proc/self/mountinfo
cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max
node experiments/mvp15-cloud-dispatch/preflight.mjs --require-four
```
Capture output. The existing conservative probe may return 42 if effective CPU cannot be proven (including invisible ancestor limits); do not override or run P04 then. Stop the Codespace on https://github.com/codespaces as soon as the probe is complete; stopped storage still consumes allowance. Do not delete a workspace containing unbacked-up user work. If eligible, record E6 evidence and separately authorize the distinct performance candidate; the old R04 performance result remains rejected. No automatic R04 retry, no changes to 240-tick paired acceptance, native authority or approximation tolerances.
Official references: https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/configuring-dev-containers/setting-a-minimum-specification-for-codespace-machines ; https://docs.github.com/en/codespaces/troubleshooting/troubleshooting-included-usage

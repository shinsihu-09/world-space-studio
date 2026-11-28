# World Space Studio — breadth-first MVP (2026-11-29)
User decision: complete a runnable end-to-end world first, then improve fidelity.
Keep the accepted native Earth kernel, persistence, and automatic calculation unchanged. Park R03F3-C/F4 experimental solver replacement and stress accuracy in the research backlog. Do not weaken existing safety or scientific acceptance gates.
## Execution sequence
MVP-1: native Earth + minimal climate/environment interface, terrestrial vegetation/carbon cycle. First carbon sidecar implemented here.
MVP-2: minimal atmospheric, terrestrial and marine water/heat exchange; separate observed forcing from synthetic feedback; avoid double-counting native water.
MVP-3: nutrient, aquatic producer, consumer and decomposition cycles; coarse populations and disturbance.
MVP-4: unified clock, module state, inspection and checkpoint/restart; run no-agent integrated demonstration.
MVP-5: safe observation/action API and minimal human/resource/economic loop; connect existing population work where compatible.
MVP-6: integrated runnable release, UI, recovery and bounded scenario acceptance.
After MVP: refine each module and pursue formal E00–E16/W0–W8 acceptance. These six implementation bundles do not replace official scientific gates.
## First implementation scope
world-cycle.js wraps the actual fixed-grid Earth step without altering it. The separate per-cell carbon ledger has synthetic initial reservoirs and illustrative rates, not calibrated Earth carbon inventories. Soil water and existing vegetation cover affect growth, but no feedback to native water/terrain yet. No independent climate prediction, atmospheric transport, energy or nutrient constraint. No native CP36 or production UI integration yet. State is in memory; checkpoint integration is a later MVP milestone.
Minimum gate: deterministic time advance, nonnegative stocks, explicit paired transfers, carbon balance, native conservation and original CP36 unchanged. Do not add elaborate optimization before all modules are connected.

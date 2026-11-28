# World Space Studio — standalone preview

This is the first independent browser preview of the native World Space Studio engine. It is a limited synthetic terrain test, not the complete original Earth simulation or the new regional-time-step research engine. No private research data, account API, recovery checkpoint or user data is bundled. Source contracts retain public references to original external data providers, but the preview does not fetch those datasets. The original project and its full history remain separately preserved.

## Run

Node.js 22+. No npm dependencies are needed for the preview or tests.

```sh
npm test
npm run build
python -m http.server 8000 --directory public-build
```

Open http://localhost:8000. Start a synthetic world, advance the native water/erosion model in 60-second increments, view the six cube faces, and export CP36. Export only; importing account checkpoints is deliberately unsupported. The worker isolates computation from the UI. The preview does not represent measured Earth terrain or a calibrated prediction.

For Cloudflare Workers, the included `wrangler.json` binds only the generated `public-build` directory and routes requests to the gateway first. After authenticating with your own Cloudflare account, run `npm run build` and `npx wrangler deploy` for a separate preview service. Do not deploy the old account API, old `dist` directory or private backups. No live Cloudflare deployment has been performed by this repository setup. No general open-source license is granted by this README.

## Automated verification and Cloudflare connection

Run `npm test && npm run build && node standalone/http-smoke.mjs` (Node 22.16.0). The local adapter serves only the checked assets through the preview gateway; it does not emulate all Cloudflare routing or prove live deployment. The GitHub workflow additionally exercises the browser Worker, canvas and CP36 export with Chromium.

For a separate Cloudflare Workers preview, open Workers & Pages → Create application → GitHub, select `shinsihu-09/world-space-studio` and configure:

- Worker name: `world-space-studio-preview` (matches `wrangler.json`)
- Production branch: `main`; root directory: repository root
- Build command: `npm test && npm run build && node standalone/http-smoke.mjs`
- Deploy command: `npx wrangler deploy`
- Build variable: `NODE_VERSION=22.16.0`

No account API secrets or private data are required. Verify the actual assigned `workers.dev` URL before replacing any existing site. This preview uses synthetic terrain and is not an account migration. A Cloudflare account owner must authorize the Git integration; do not paste an API token into a public repository or conversation.

## GitHub Pages (preferred preview host)

Open repository Settings → Pages → Build and deployment → Source → GitHub Actions. The `pages-deploy.yml` workflow builds and tests the project-prefix static preview and uploads **only** `public-build`; it deploys only from `main`. After enabling Pages, use Actions → Deploy standalone preview to Pages → Run workflow on main (or push a reviewed change). Expected URL: https://shinsihu-09.github.io/world-space-studio/ (verify deployment output before use). Pages does not execute the Cloudflare gateway or any account API; all simulation calculations are browser-side. CP36 export is supported; persistence/import and the full Earth data and original UI are not yet implemented in this preview. The optional Cloudflare configuration remains for a future backend. Never publish private backups or unreviewed assets.

## R01A: device-local persistence (synthetic preview only)

Accepted reset, step and compatible CP36 import are automatically saved in IndexedDB using one atomic read/write transaction, rotating two validated generations. Reload resumes the latest valid generation; corruption falls back to the previous one. Concurrent tabs use a generation token; stale writes fail without overwriting the newer record. If storage fails or both copies are invalid, simulation can continue in memory and users must export a file. The 8 MiB limit and strict native CP36 profile reject old versions, experimental envelopes, non-default worlds, geographic forcing, adaptive grids and unsupported subsurface states. CP36 file backup is still necessary: browser storage may be evicted or cleared. Real Earth data and original account migration remain unsupported.

## R01B: Read-only checkpoint inspection

The inspection button supports canonical CP36 files up to 32 MiB and 49,170 cells (level <= 7), validated by the native parser and exact reserialization digest. Files are read locally in the calculation Worker; inspection never replaces the running simulation or writes IndexedDB. A valid digest does not establish origin, authorized use or experimental solver provenance. Only the existing synthetic preview profile remains eligible for active import (8 MiB); real-Earth and experimental checkpoints must not be activated until their forcing and execution contracts are integrated. Large-file memory and iPad behavior remain to be tested.

## R02A: native Earth reconstruction (staged, not active in the UI)

`preview/earth-model.js` restores the original 49,152-cell factory using five explicitly provided local files. Each file must match the original name, byte length and SHA-256. No original data is included in the public build. The original 56 engine modules remain unchanged, and four native initialization modules are added byte-for-byte. The current browser remains the synthetic preview; Earth activation, display and persistence will be implemented separately. The fixed-partition native solver uses the pinned five-day NOAA precipitation forcing; no LTS or autonomous weather prediction is enabled. The data notices and source manifests remain in the private development backup. Do not upload private checkpoints or raw data by default.

## R02B — Earth session (local inputs only)

Open `earth.html` from the preview. Extract the separate Drive input package and select the five original JSON files together. Names, byte sizes and SHA-256 must match the pinned contracts. No input files or personal checkpoints are bundled in public-build. The dedicated Worker initializes the fixed mixed-resolution 49,152-cell Earth grid, advances in 60-second increments with original external forcing (five-day bound), displays a six-face map and exports CP36. No manual rainfall override. This session is memory-only and does not open the synthetic IndexedDB. Export before navigation; active Earth checkpoint import and durable Earth autosave are not implemented. Public browser CI verifies navigation, invalid input and isolation, not successful private data initialization. The private Node Worker harness tests the original files. Not an autonomous climate or ocean model.

## R02B2 — Earth device persistence
Earth uses a separate IndexedDB database, atomic two-generation records, and CAS writes; refresh restores a valid local generation. Local storage is not an authentication boundary. Keep CP36 file backups. Fixed 49,152-cell profile only; exact pinned grid, forcing and solver configs plus native digest validation. External CP36 activation requires all five original inputs and exact deterministic replay for at most ten 60-second steps; longer external checkpoints remain inspection-only. No private data is deployed. Actual iPad storage capacity and successful browser initialization with private inputs remain unverified.

## R02C1: 3D observation preview

The actual Earth page now offers a separate WebGL globe using the original native cube-sphere directions and original calculation-observation module. A fine display tessellation subdivides coarse cells without refining the solver. Shared vertices use averaged heights; vertical relief and color gains are display-only. The original 2D net remains available if WebGL fails. Drag, pinch, wheel, keyboard, reset and Korea camera shortcuts do not advance the solver. Selection uses the reference sphere (not a raycast of exaggerated terrain). Layers show terrain, water, recent rainfall, soil saturation, last in-session elevation change, and grid level. Unavailable interval values are gray; an imported or restored state does not fabricate elevation change. This is a lightweight reimplementation, not the original full 3D renderer: subsurface sections, drainage and tile streaming remain pending. Public CI uses a synthetic 3D display fixture; private original data stays outside the public build.

## R02C2 — fixed viewport and native selected-cell observation

The Earth workspace uses a fixed central globe and adjacent Earth / Calculation / Save tools. On compact screens the tools move below the globe; the document does not scroll, but the bounded tool panel may scroll. The 2D net is an explicit fallback only. Advanced tools inspect the current selected cell via the original read-only surface/subsurface and drainage analysis modules. The section shows equivalent mobile soil thickness and model bedrock, plus existing fixed columns if present; absent columns or unobserved geology are never invented. The drainage diagnostic distinguishes the terrain-derived potential receiver/path from actual interval boundary transfer volumes, which are unavailable before a recorded interval. Neither diagnostic modifies the state. Full original subsurface editing, geologic data and mapped river networks remain out of scope.

## R02C3 — full-scale display and recovery

The renderer retains the latest frame when WebGL is lost, uses the adjacent 2D fallback, and reconstructs its program and GPU buffers on a context-restored event; the user can then return to 3D without reinitializing the physical world. Unchanged terrain skips position-buffer re-upload on ordinary frames. Drainage analysis is weakly keyed to the state instead of retaining a superseded state. The public browser smoke uses a 49,152-cell **synthetic display fixture**, checks six layers, injects real WebGL context loss/recovery, and stores two large **sentinel strings** to verify IDB capacity and readback (not valid CP36). Original Earth inputs remain local, and device-specific GPU/storage performance requires actual device tests. No science or solver behavior is changed.


## R03A — independent native fixed-grid guard and no-file relief preview
The Earth entry now displays a 6,144-cell **display-only** NOAA NCEI ETOPO 2022 terrain globe on an empty local store; no physical world or checkpoint is created until original inputs are selected. ETOPO source: https://doi.org/10.25921/fd45-gt74, CC0-1.0 per https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem%3Aetopo_2022/html, not for navigation. The original pinned sparse 1-degree surface point sample (SHA-256 4233b6ebdeb63eae8c81c07bde3474b31c8cd71d7153d79fb9547d904ace5772) was bilinearly sampled at level-5 cube-sphere centers and rounded to meters. Only these 6,144 relief samples and attribution are published; all five original inputs remain local. The preview is not a simulated state and does not enable calculation, export, or nonterrain layers.
W1 T001/T002 oracles converted from CommonJS to ESM only. Original W1 native audit adapters copied with browser imports and unused Node wrapper removal; the independent grid audit runs at Earth initialization and CP36 validation. Each fixed Earth step must pass independent stock, cumulative and transition conservation, geometry identity and exact-interval local water flow checks before the candidate is returned. Local sediment edge histories remain unavailable. No LTS/remeshing enabled. Existing native solver retained.

### R03B — compact native stock/flow ledger and local input bundle
The fixed Earth Worker validates W2-style grouped accepted interval accounting before applying a new frame. Four represented native pools (surface/soil water and bed/suspended sediment), missing groundwater, and unrepresented atmosphere/ocean/ice/C/N/P/energy are distinguished. Water mass uses explicit assumed density 1000 kg/m³. Actual directional flow histories are aggregated; infiltration and erosion process totals are non-posting diagnostics, not inferred internal edge flux. Latest interval summary is volatile; native CP36 remains unchanged. This does not provide the full W2 event history/hash chain, bank/cavity detail, dynamic remesh or LTS. Unsupported profiles fail closed. A single local `.wsearth` binary input (8-byte magic WSEARTH1 + exact original five files in pinned order) may replace selecting five JSON files. All original byte lengths and SHA-256 values are still verified by the Worker. No new input data published. File must be selected once to initialize; thereafter device CP36 restoration remains available. Source terms: ISRIC SoilGrids CC BY 4.0 https://isric.org/explore/soilgrids; GLiM v1.0 CC BY 3.0 https://doi.org/10.1594/PANGAEA.788537; NOAA PSL public-domain guidance https://psl.noaa.gov/data/help/index.html and R2 https://www.psl.noaa.gov/data/gridded/data.ncep.reanalysis2.html; GLDAS NOAA/NCEP AVHRR static climatology https://ldas.gsfc.nasa.gov/gldas/lai-greenness (specific archive redistribution review still open). No source raw inputs or checkpoint publicly released in this increment.

### R03C — isolated selected-cell refinement/merge diagnostic
Select a level-6 cell on the initialized Earth globe, open 지구 → 고급 도구 → 격자 분할·병합 시험. The Worker runs the original conservative regrid functions in an isolated candidate, checks exact unchanged fields, lineage, five extensive stocks, independent sphere geometry and five-day conservative rainfall inheritance of the selected parent. The candidate is discarded; accepted physical state, clock, IndexedDB, and checkpoint are unchanged. Native resampling can change the rainfall mass; the shadow area-weighted mapping is **not applied** to the solver. No adaptive production execution, new high-resolution measured terrain, or checkpoint promotion is supported. Actual Earth Node test from 60s: 49152→49155→49152; all five local/global residuals zero; selected PX/6/0/5 day-1 native rainfall change +59437547.96846318 kg versus zero shadow residual. Actual iPad and Earth GPU/Worker browser execution remain unverified.

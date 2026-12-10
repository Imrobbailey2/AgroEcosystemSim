# Increment 4: parcel to farm, first season, Canvas save and resume (design note)

Status: **requirements approved 2026-12-08** (project owner). Architecture for
sub-increment 4a **approved 2026-12-09** with decisions D1-D5 as recommended.
Step 4a.1 (soil polygon fetch and measurement) merged and measured; D2 and D3
confirmed by the measurements. Step 4a.2 merged (#55). Step 4a.3 (engine)
merged (#58, map pack rebuilt as format 2 in #59). Step 4a.4 (UI, with D8)
merged (#60). Step 4a.5 (spot-check) checklist ready:
[increment-4a-spot-check.md](increment-4a-spot-check.md). Branch
`inc4-farm-season`, umbrella PR #51.

Increment 4 combines three options the owner approved together on 2026-12-08:
A (parcel to farm), B (first season loop) and C (Canvas save and resume). It is
delivered as three sub-increments, each with its own step PRs and spot-check,
following the Increment 3 pattern.

| Sub-increment | Scope | Effort |
|---|---|---|
| **4a** | Parcel becomes a farm: real soils on the parcel, fields, farm summary | M-L |
| **4b** | First season: soil test, lime, fertilizer, plant corn, custom operations, harvest and sale | L |
| **4c** | Save and resume the real game in Canvas (SCORM), completion status, SCORM package in CI | M |

## Decisions (project owner)

| Date | Decision |
|---|---|
| 2026-12-08 | Increment 4 = options A + B + C, delivered as 4a, 4b, 4c. |
| 2026-12-08 | Increment 3 closed with deferred items (spot-check rows 7 and 11; screen-reader issue #48, `docs/deferred-items.md` item 3). They do not block Increment 4. |
| 2026-12-08 | Requirements below approved with open assumptions A1-A5 as written. |
| 2026-12-09 | 4a architecture approved as proposed, with D1-D5 as recommended: D1 SDA + pyproj; D2 shares in the map pack (separate file only if over 2 MB); D3 commit the soil polygon extract if 10 MB or less, decided from the step 4a.1 measurement; D4 non-farmable units kept in shares, excluded from fields; D5 replace `soil_units` and bump the data-pack format, after step 4a.2 confirms the game does not read `field-1`/`field-2`. |
| 2026-12-09 | Step 4a.1 registers the soil polygons under the existing source `ssurgo-fl121` (same SSURGO database and Soil Data Access endpoint), so `sources.json`, and with it the committed data pack, does not change. `pyproj` is pinned to 3.7.2, the last release for Python 3.11. |
| 2026-12-09 | Step 4a.2 plan approved: shares in the map pack, every map unit in the data pack, schema and validate checks. |
| 2026-12-09 | Farmable rule A: only the non-soil units 99 Water and 61 Udorthents-Pits get `farmable: false`. Flooded, depressional and poorly drained units (for example 7, 46, 69, 25) stay farmable; their limits are left to later agronomy (yield and drainage effects), not to field placement. |
| 2026-12-09 | Rule A extended: 83 Urban land is also not farmable. It is 96% Urban land; the first data run gave it the soil profile of a 4% Blanton inclusion. |
| 2026-12-10 | Step 4a.3 approved with D6 (a): the map pack goes to `format_version` 2 and the game loader requires the soil shares; and D7 (a): once a farm exists, selecting, deselecting or clearing parcels is rejected (`farm_established`). |
| 2026-12-10 | D8 (option B): the second soil gets its own field only if that field is at least 10% of the parcel and at least 2 acres; otherwise both fields go on the largest farmable soil, half each, and the smaller soils are listed in the farm summary. Basis: NRCS National Soil Survey Handbook part 627 (a single limiting dissimilar inclusion of 10% or less stays part of a map unit; delineations of about 2 acres need unusually detailed field work). Changes spot-check row 2 (P2988). |
| 2026-12-10 | Step 4a.4 approved, including the owned or rented choice in the farm summary. |

## Requirements

### Functional

| ID | Sub | Requirement | Priority | Acceptance criteria |
|---|---|---|---|---|
| F1 | 4a | Fetch step: SSURGO map-unit polygons for FL121 (Suwannee), source registered, pages hashed | Must | Given a fetch run, when it finishes, then the extract is written, every page is hashed in `fetch-lock.json`, and the source is in `sources.json` |
| F2 | 4a | Pipeline intersects each selectable parcel with soil map units and stores map-unit area shares per parcel (not soil polygons). Closes Increment 3 F8 | Must | Given any parcel in the map pack, when its shares are summed, then they total 100% +/- 1%, and each map unit has provenance |
| F3 | 4a | Data pack holds soil properties for every map unit present on any selectable parcel, in the same format as today's two `soil_units` | Must | Given any parcel, when the game loads its map units, then each has a dominant component, drainage class and layers to 150 cm |
| F4 | 4a | Decision `establishFarm`: the farm gets 2 fields, one per largest map unit on the parcel, sized by area share (no new geometry) | Must | Given a selected parcel, when the player confirms, then 2 fields exist in state and their acres sum to the parcel's acres within 1% |
| F5 | 4a | Farm summary screen: field soil name, acres, drainage, plant-available water | Must | Given a farm, when the summary opens, then every value is reachable by keyboard and read by a screen reader |
| F6 | 4a | Owned vs. rented tenure choice using existing `tenure_options` | Should | Given the choice, when the season ends, then the matching land cost is charged |
| F7 | 4b | One-year season decision sequence: soil test, then lime, then fertilizer (N, P2O5, K2O), then planting (population), then custom operations, then harvest and sale through the existing `local-buying-point` channel | Must | Given a season, when the player makes each decision, then the engine accepts valid ones and rejects invalid ones with a reason |
| F8 | 4b | Soil test per field (Mehlich-3 P, K, pH) rated Low/Medium/High per UF/IFAS SL129, recommendation shown | Must | Given a field, when the test is ordered, then the result and rating match the cited table (spot-check) |
| F9 | 4b | Yield: benchmark yield (205 bu/A) adjusted for weather year, soil water-holding capacity and nutrient sufficiency against SL129; method cited and review-flagged | Must | Given the same decisions, seed and weather year, when replayed, then yield is identical; a test shows yield falls when N is below the recommendation |
| F10 | 4b | Weather year (dry, median or wet, FAWN Live Oak) drawn from a seed stored in state | Must | Given a seed, when replayed, then the same weather year is used |
| F11 | 4b | Season statement per field and farm: costs (budget lines, custom rates, inputs, land cost, insurance) and revenue (yield x $4.78/bu net farm-gate). Information only, not a score | Must | Given a finished season, then every line traces to a pack value and no score is shown |
| F12 | 4b | All new actions are engine decisions with replay; `STATE_VERSION` 1 -> 2 with migration | Must | Given a version 1 log, when loaded, then it migrates and replays without errors |
| F13 | 4b | Plain-language "why this yield" explanation | Should | Shown per field on the results screen |
| F14 | 4b | Cover-crop decision | Could | Seed cost charged; no yield effect yet |
| F15 | 4c | The game (not the Increment 1 spike) saves the decision log, seed and pack versions to `cmi.suspend_data` after each decision and on exit, and resumes on launch | Must | Given a game in Canvas, when closed and reopened, then the replayed state is identical (automated test and one Canvas check) |
| F16 | 4c | `cmi.completion_status` = completed after the first harvest; no score sent | Must | Given a finished season, then Canvas shows the module completed |
| F17 | 4c | CI builds a SCORM 2004 3rd Edition package of the game as an artifact | Must | The package runs with the network blocked (Increment 3 NF1) |
| F18 | 4c | Outside an LMS (GitHub Pages), the game shows that saving is off, or saves to local storage | Should | A message is shown; nothing breaks |

### Nonfunctional

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| NF1 | Accessibility: keyboard-only on every new screen; axe no serious or critical issues; results announced in the status region | Must | Playwright a11y tests in CI; spot-check row per sub-increment |
| NF2 | Determinism and separation: engine logic stays UI-free and replayable | Must | Same decisions + seed give the same state; no UI imports in `game/src/engine/` |
| NF3 | Provenance: every new number cites a registered source | Must | `validate` passes in CI |
| NF4 | Saved state fits SCORM 2004 3rd Edition `cmi.suspend_data` (64,000 characters) | Must | Test with a long 2-year log stays under the limit |
| NF5 | Map pack stays at or under 2,000,000 bytes with map-unit shares added | Must | Existing CI size check |
| NF6 | Privacy unchanged: anonymized parcels, no identifying fields | Must | Existing privacy scan passes |
| NF7 | Project principles: no profit-based score; money is a constraint | Must | No score in this increment; checked in review |

## MVP

F1-F5 (4a), F7-F12 (4b), F15-F17 (4c) and NF1-NF7. At the end a player picks
a parcel, farms its two real-soil fields for one season, sees cited costs and
yield, and can close the game in Canvas and resume it.

## Out of scope

Scoring and sending a score to Canvas; the second game year (nutrient
carry-over); Advanced mode; multi-parcel farms; irrigation as a decision;
zoning and the environmental "restricted" tier; crops other than corn; the #48
screen-reader fix.

## Dependencies and constraints

- SSURGO spatial data must be reachable from GitHub Actions (Soil Data Access
  or Web Soil Survey); map-unit polygons can be large.
- A Canvas course is needed for the 4c check (as in Increment 1).
- Dependabot PR #36 (vitest 5) should be merged before 4b.

## Open assumptions (approved 2026-12-08)

| # | Assumption |
|---|---|
| A1 | Fields: 2 fields, one per largest map unit, no drawn field geometry. A parcel with one map unit gets two fields on the same unit. |
| A2 | Starting Mehlich-3 P and K: SSURGO does not have them. Needs a cited source (for example UF/IFAS Extension Soil Testing Laboratory summaries for Suwannee County) or a documented typical range, review-flagged. |
| A3 | Yield model: simple cited adjustment of the benchmark yield (not DSSAT), review-flagged like the corn N rule. |
| A4 | Irrigation: assumed irrigated, matching the irrigated corn budget; weather mainly affects cost rather than yield. |
| A5 | Season length: one season in Increment 4; the second year comes in Increment 5. |

## Architecture (4a): proposed 2026-12-08, approved 2026-12-09

**Approach:** follow the Increment 3 map pattern. A new fetch step downloads
FL121 soil map-unit polygons once; the offline build intersects them with the
selectable parcels and stores only **map-unit area shares** in the packs (no
soil polygons shipped to the browser). The engine gains an `establishFarm`
decision that makes 2 fields; a farm summary screen shows them.

```mermaid
flowchart LR
  subgraph Fetch["fetch (CI, network)"]
    SDA[USDA Soil Data Access<br/>mupolygon, FL121] --> SP[(soil_polygons.json<br/>EPSG:3086, 1 m)]
    SDA2[SDA tabular<br/>mapunit, component, chorizon] --> T[(sda_*.json)]
  end
  subgraph Build["build (offline, deterministic)"]
    PS[(parcel_shapes.json)] --> X[parcel x map-unit intersection]
    SP --> X
    X --> MP[(map pack: soil shares per parcel)]
    T --> DP[(data pack: soil_units for every<br/>map unit on a selectable parcel)]
    X --> DP
  end
  subgraph Game["game (browser)"]
    MP --> L[engine/mappack.ts]
    DP --> D[engine/datapack.ts new]
    L --> F[engine/farm.ts new: 2 fields]
    D --> F
    F --> S[engine/state.ts v2]
    S --> UI[ui/farm: Farm this parcel, summary]
  end
```

### Approaches considered

| Approach | Pros | Cons |
|---|---|---|
| **A. Fetch county soil polygons once, intersect in build (recommended)** | Same pattern as parcels; SDA already used (`sda.py`); deterministic; one locked extract | New pinned dependency `pyproj` (SDA serves WGS84 / Web Mercator, parcels are EPSG:3086) |
| B. SDA server-side clip per parcel | No local geometry | About 6,000 requests; slow, fragile; results depend on the server; not re-checkable in CI |
| C. Web Soil Survey SSURGO zip (shapefile) | Official versioned download | Shapefile reader; large zip; download links less stable for automation |

### Components

| Component | Responsibility | Interface |
|---|---|---|
| `soilpoly.py`, fetch step `soil_polygons` (new) | Page FL121 `mupolygon` geometry from SDA; project to EPSG:3086; round to whole metres; `make_valid` | `sources/extracted/suwannee/soil_polygons.json` + pages in `fetch-lock.json` |
| `soilshare.py` (new, build) | Intersect each selectable parcel with map units; shares rounded to 0.1%; stable order | Called by `build --map` |
| `mappack.py` (extended) | Write per-parcel shares | `parcels.items[].soils` |
| `soils.py` / `build.py` (extended) | `soil_units` for every map unit on any selectable parcel (existing format: dominant component, layers to 150 cm, TAW) | Data pack `soil_units` |
| `validate.py` (extended) | Shares sum 100% +/- 1%; every map-pack mukey exists in the data pack; pack versions match; map pack size <= 2,000,000 | `validate`, CI |
| `engine/datapack.ts` (new) | Typed loader with runtime checks for the soil fields the game needs | `loadDataPack()` |
| `engine/farm.ts` (new) | Field selection and acres | Pure functions |
| `engine/state.ts` (v2) | Decisions `establishFarm`, `setTenure`; `farm` in state; v1 -> v2 migration | `applyDecision`, `replay` |
| `ui/farm/*` (new) | "Farm this parcel" button in details; farm summary screen | Keyboard + screen reader |

### Data model

- **Map pack**, per parcel: `soils: [{ "mu": <index into pack-level map-unit list>, "pct": 61.4 }, ...]`
  sorted by share, descending. Pack level: `map_units: [{ "mukey", "musym" }]` and
  per-parcel `coverage_pct`. Estimate: about 6,000 parcels x about 3 units x about
  20 bytes = about 0.35 MB, taking the map pack from 1,056,666 bytes to about 1.4 MB.
- **Data pack** `soil_units`: every map unit present on a selectable parcel (expected
  a few dozen), existing fields plus `farmable: bool`. Rule A (2026-12-09): false only
  for the non-soil units 99 Water, 61 Udorthents-Pits and 83 Urban land; every other
  unit is farmable.
- **State v2**: `farm: { parcelId, tenure: 'owned' | 'rented' | null, fields: [{ id: 'F1' | 'F2', mukey, acres }] } | null`.
  v1 saves migrate with `farm: null`.
- **Field rule**: 2 largest farmable units; `acres_i = parcel.acres x pct_i / (pct_1 + pct_2)`,
  so the fields always cover the parcel. One farmable unit: both fields on it, half the acres each.

### Integrations

SDA `post.rest` (already used by `sda.py`). Table `mupolygon` holds geometry
in WGS84 (`mupolygongeo`) and Web Mercator (`mupolygonproj`), joined by `mukey`
(SDA Advanced Queries). Immediate queries time out at 30 s and return at most
10,000 records, so the fetch pages (SDA Query page). No new runtime services.

### Security and privacy

No personal data added; soils are public and parcels stay anonymised. Existing
privacy scan unchanged. SDA query values go through the `sda.py` allow-list.

### Deployment

No change: packs are static files in the Pages build (and the SCORM package in
4c). New pinned dependency: `pyproj`. `shapely` 2.x is already pinned.

### Observability

Fetch writes `soil_measurements.json` and a run summary: polygon count, extract
bytes, survey version (`saverest`), parcels with coverage under 95%, map pack
size before and after.

### Testing

- Pipeline: synthetic-polygon tests (shares sum, order, non-farmable flag); `build --check` byte-identical; `validate` catches mismatched packs.
- Engine: `establishFarm` acres sum within 1%; single-unit parcel; rejects an unselected parcel; replay identical; v1 -> v2 migration.
- UI (Playwright): keyboard-only parcel -> Farm this parcel -> summary; axe; announcement; offline.
- Spot-check 4a: 3 parcels' shares vs. Web Soil Survey AOI at the same place (within about 5 percentage points).

### Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| SDA timeouts / record limits | Med | Med | Keyset paging by `mupolygonkey` (200 per page, configurable); retry; fail loudly with the page |
| Soil polygon extract too large to commit | Med | Low | Step 1 measures first; 1 m simplification |
| CRS / sliver mismatches | Med | Low | Same projection and quantisation as parcels; `make_valid`; +/- 1% tolerance |
| Map pack over 2 MB | Low | High | Index-encoded shares; fallback: separate soils file |
| Soil-map coverage under 100% at the county edge | Low | Low | Renormalise; flag parcels under 95% coverage |
| SSURGO refresh between fetches | Low | Med | `saverest` and hashes in the lock file; `--check` detects drift |

### Vertical slice (step 1)

Fetch FL121 polygons, measure count, size and coverage, and compute shares for
the Increment 3 spot-check rows 1-3 parcels, compared with Web Soil Survey.
This proves source, CRS and size budget before any game code.

### Decisions (approved 2026-12-09 as recommended)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Soil polygon source | SDA + pyproj / an NRCS ArcGIS service with `outSR=3086` / WSS zip | **SDA + pyproj** |
| D2 | Where shares live | Map pack / separate file | **Map pack**; separate file only if over 2 MB |
| D3 | Commit the soil polygon extract | Yes, like `parcel_shapes.json` (5,025,593 bytes) / hash only | **Commit if 10 MB or less**, decided after step 1 |
| D4 | Non-farmable units (water, pits, urban) | Excluded from fields, kept in shares / dropped | **Exclude from fields, keep in shares** |
| D5 | Data pack `soil_units` | Replace `field-1`/`field-2` with all present map units and bump the format version / keep both | **Replace and bump**, after step 2 confirms the game does not read `field-1`/`field-2` yet |

## Implementation plan

| # | Step | Status |
|---|---|---|
| 0 | Docs: this note (requirements) | Done (this PR) |
| 4a | Architecture (approved 2026-12-09), then: 4a.1 `soil_polygons` fetch + measurement (owner runs Fetch sources); 4a.2 shares in map pack + all map units in data pack, schema, validate; 4a.3 engine (`datapack.ts`, `farm.ts`, state v2, `establishFarm`, `setTenure`); 4a.4 UI (Farm this parcel, farm summary, a11y, offline); 4a.5 spot-check | 4a.1 merged (#52) and measured (run 48373297478); D2 and D3 confirmed; WSS export tool merged (#54), comparison pending; 4a.2 merged (#55; 6 parcels with no farmable soil); 4a.3 engine merged (#58, #59); 4a.4 UI with D8 merged (#60; D8 merges 953 of 5,974 parcels; CI fix #61); 4a.5 spot-check checklist and scripted checks added (`docs/increment-4a-spot-check.md`, `spotcheck-4a.spec.ts`); manual rows pending (project owner) |
| 4b | Architecture, then season engine and screens, spot-check | Not started |
| 4c | Architecture, then SCORM integration and packaging, Canvas check | Not started |

## Step 4a.1: soil polygon fetch and measurement

Code: `pipeline/src/agroeco_pipeline/soilpoly.py`, fetch step `soil_polygons`
(see `pipeline/README.md`, "Soil map polygons"). Tests use synthetic polygons
and a stand-in projector (no network); one test checks the real pyproj
projection of Live Oak into EPSG:3086.

To measure (project owner):

1. Merge the step 4a.1 PR into `inc4-farm-season`.
2. Run **Fetch sources** from `inc4-farm-season` with `only` = `soil polygons`.
3. Read "Soil map measurements" in the run summary and record here:
   polygon count, extract bytes (D3), parcels under 95% coverage, map units per
   parcel, estimated map-pack bytes (D2), and the shares for spot-check rows 1-3.
4. Compare those three parcels' shares with a Web Soil Survey AOI drawn over the
   same parcels (within about 5 percentage points), then merge the
   `data/fetch-<run>` PR.

### Measurements (Fetch sources run 48373297478, 2026-12-09)

Source: `pipeline/sources/extracted/suwannee/soil_measurements.json`. SSURGO
FL121, survey version `saverest` 9/2/2026 3:58:00 PM.

| Measure | Value | Decision |
|---|---|---|
| Soil polygons / vertices / SDA pages | 2,996 / 362,045 / 15 | |
| Map units in the survey area | 52 | |
| `soil_polygons.json` size | 5,895,979 bytes (limit 10,000,000) | **D3 confirmed: committed** |
| Selectable parcels measured | 5,974 | |
| Parcels under 95% soil coverage | 0; no parcel without soil data | |
| Share sums per parcel | 99.8% to 100.2% (F2 needs 100% +/- 1%) | |
| Map units on selectable parcels | 51 (D5: the data pack needs `soil_units` for all of them) | |
| Map units per parcel | 1: 2,143; 2: 2,038; 3: 943; 4: 434; 5: 192; 6: 114; 7: 65; 8: 26; 9: 9; 10: 4; 11: 3; 12: 3 | |
| Map pack estimate with shares | 1,056,666 + 458,646 = 1,515,312 bytes (budget 2,000,000) | **D2 confirmed: shares in the map pack** |

Largest map units by selectable acres (297,888 acres in total): 13
Blanton-Alpin-Bonneau 22.0%, 29 Alpin fine sand 16.3%, 11
Bonneau-Blanton-Padlock 13.6%, 5 Blanton-Bonneau 7.8%, 43
Blanton-Foxworth-Alpin 6.6%. Non-soil units on selectable parcels: 99 Water
(818 acres) and 61 Udorthents-Pits (808 acres).

Spot-check rows 1-3 (compare with a Web Soil Survey AOI over the same parcel):

| Row | Parcel | Acres | Coverage | Shares |
|---|---|---|---|---|
| 1 | P0001 | 30.48 | 100.0% | 43 Blanton-Foxworth-Alpin 70.7%; 14 Blanton-Bonneau 5-8% slopes 29.3% |
| 2 | P2988 | 11.04 | 100.0% | 7 Bigbee-Garcon-Meggett (occasionally flooded) 70.6%; 99 Water 15.5%; 2 Ocilla-Albany-Blanton 7.4%; 43 Blanton-Foxworth-Alpin 6.4% |
| 3 | P2891 | 640.00 | 100.0% | 35 Mascotte-Sapelo 72.3%; 46 Pamlico-Olustee-Pottsburg (depressional) 20.6%; 69 Osier-Bibb-Albany (frequently flooded) 3.6%; 25 Pantego 3.5% |

WSS comparison: _pending (project owner)_. To run it: Actions > Export AOI
shapefiles (`scripts/export_aoi.py`, PR #54) > download the artifact > in WSS,
Area of Interest > Import AOI > Create AOI from Zipped Shapefile, one parcel zip
per AOI > Soil Map > Map Unit Legend "Percent of AOI". Pass if each unit is
within about 5 points of the share above.

Notes for step 4a.2:

- 36% of selectable parcels (2,143) lie on a single map unit, so assumption A1
  (both fields on the same unit) applies to many farms.
- P2988 shows why D4 matters: 15.5% of it is Water, which must stay in the
  shares but never become a field.

## Step 4a.2: soil shares in the packs (plan approved 2026-12-09)

Code: `soilshare.py` (new), `mappack.py`, `soils.py`, `fetch.py`, `build.py`,
`validate.py`, both schemas, `regions/suwannee.json` (see `pipeline/README.md`,
"Soil shares and soil units").

| Pack | Change |
|---|---|
| Map pack | Per parcel `coverage_pct` and `soils [{mu, pct}]`; pack-level `soils` block (`map_units [{mukey, musym}]`, survey version, 95% coverage threshold); `inputs.soil_polygons_sha256`; `ssurgo-fl121` cited. **`format_version` stays 1**: the fields are additive and the current game loader ignores them, so the bump moves to step 4a.3, together with the loader that needs the soils. |
| Data pack | `format_version` 2. `soil_units` = every map unit in FL121 (D5; replaces `field-1`/`field-2`, which nothing in the game reads), ID `fl121-<musym>`, `farmable` (rule A: not 99, 61, 83). |
| Fetch | The `soils` step downloads all map units, components and horizons of FL121, so it must run again. |

Checks added: shares sum to 100% +/- 1%, sorted, valid `mu`; coverage at least
95%; every listed map unit used; data-pack soil units unique, at least one
farmable, every farmable unit with layers and plant-available water; map units
in the map pack exist in the data pack (checked by `build --map` when the data
pack is present). `build --map` and the Fetch sources summary report selectable
parcels with no farmable soil (only non-farmable units); the engine (step 4a.3) will
refuse to farm those, so parcel IDs stay stable.

Other changes: the Increment 3 privacy spot-check (`scripts/spot_check_inc3.py`)
allows the two soil fields; datapack schema `theta_fc`/`theta_wp` maximum raised
to 1 for organic (muck) horizons. If a farmable map unit's dominant component has
no water-retention data, layers come from the largest component that has it
(`profile_component`); if none has, the fetch fails and lists the units.

### Data run (Fetch sources run 48408705419, 2026-12-09, `only` = `soils`)

| Measure | Value |
|---|---|
| Data pack `soil_units` | 52 (every FL121 map unit); after adding 83 to rule A: 49 farmable, 3 not (61, 83, 99) |
| Farmable units without usable horizons | None (the fetch would have failed) |
| Plant-available water, top 100 cm, farmable units | 21.6 mm (30 Alpin) to 343.8 mm (46 Pamlico, depressional) |
| Profile from a minor component (`profile_component`) | 19 and 20 Chiefland (no water-retention data for Chiefland): Otela 10% and Blanton 10%; both stay farmable |
| Organic horizon | 54 Plummer muck, `theta_fc` 0.9 (schema maximum raised to 1) |
| Map pack | 1,517,037 bytes of 2,000,000 (estimate 1,515,312) |
| Parcels with no farmable soil | 6 of 5,974 (P0822, P0854, P0867, P0948, P0967, P5761); unchanged after adding 83 Urban land (rebuild run 48561794852, 2026-12-10). The engine will refuse to farm them (step 4a.3). |

To finish (project owner):

1. Done: PR #53 merged; Fetch sources (`only` = `soils`) run 48408705419.
2. Done (2026-12-10): `data/fetch-48408705419` merged into the step 4a.2 branch (#56).
3. Done (2026-12-10): Fetch sources `build_only` run 48561794852 merged (#57);
   only change: `fl121-83` set to non-farmable. Map pack unchanged (1,517,037
   bytes). Parcels with no farmable soil recorded above.
4. Done (2026-12-10): step 4a.2 PR #55 merged into `inc4-farm-season`.

## Step 4a.3: engine (approved 2026-12-10)

Code: `game/src/engine/` `mappack.ts` (format 2, soil shares), `datapack.ts`
(new), `farm.ts` (new), `state.ts` (version 2); pipeline `mappack.py`
`FORMAT_VERSION` 2 and `schemas/mappack.schema.json` (D6). See
`game/src/engine/README.md`, "Increment 4a".

| Item | Behaviour |
|---|---|
| Fields (F4) | 2 largest farmable map units; `acres_1 = acres x pct_1 / (pct_1 + pct_2)` rounded to 0.01, field 2 takes the rest, so the fields sum to the parcel's acres. One farmable unit: two half-size fields. Step 4a.4 adds D8: a second field under 10% of the parcel or under 2 acres is not made; both fields go on the largest unit instead. |
| Not farmable | 6 parcels (P0822, P0854, P0867, P0948, P0967, P5761): `establishFarm` is rejected with `no_farmable_soil`. |
| Selection lock (D7) | With a farm, `selectParcel`, `deselectParcel` and `clearSelection` are rejected with `farm_established`; `setMode` still works. |
| Tenure (F6) | `setTenure` with `owned` or `rented` (from the data pack's `tenure_options`); land costs are charged in 4b. |
| Saves (F12) | `STATE_VERSION` 2; `migrateState` upgrades version 1 states with `farm: null`. |
| UI | No change in this step. The map screen's decisions do not need the data pack; loading it and the "Farm this parcel" button come in step 4a.4. |

Expected spot-check values (real packs, tested in `real-packs.test.ts`): P0001
fields on 43 and 14 (about 21.55 and 8.93 acres); P2988 fields on 7 and 2
(about 9.99 and 1.05 acres; its 15.5% water is never a field; changed by D8 in
step 4a.4, see below); P2891 fields on 35 and 46.

Finished: map pack rebuilt as format 2 (run 48602480880, #59), step PR #58
merged 2026-12-10.

## Step 4a.4: UI (approved 2026-12-10)

Code: `game/src/ui/farm/` (new: `FarmSummary.tsx`, `soilData.ts`),
`game/src/ui/map/` (`MapScreen.tsx`, `ParcelDetails.tsx`, `ParcelList.tsx`,
`loadPack.ts`), `game/src/engine/farm.ts` (D8). See `game/src/ui/farm/README.md`.

| Item | Behaviour |
|---|---|
| Data pack | `data/packs/suwannee-v0.1.0.json` is bundled as its own chunk (works offline, NF1) and loads alongside the map. `checkPackPair` must pass; otherwise the details panel says the soil data could not be loaded and farming is unavailable. The map still works. |
| Soils (F5) | The details panel lists every soil on the parcel, largest first, with water, pits and urban land marked "not farmable". |
| Farm this parcel (F4) | Shown for the selected parcel once the soil data is loaded. A parcel with no farmable soil gets an explanation instead. The button sends `establishFarm`; the farm summary appears and its heading takes focus. |
| Farm summary | Table of the 2 fields: soil, acres (2 decimals), drainage class, plant-available water in the top 1 m (mm and inches). Smaller soils without a field are listed below it. |
| Tenure (F6) | Owned or Rented radio buttons, sending `setTenure`; the choice is announced. Costs come in 4b. |
| Selection lock (D7) | Once the farm exists, Select and Deselect disappear from the details panel and the list; Details stays. |
| Field rule (D8) | `planFields` makes the second field only if it would be at least `MIN_FIELD_SHARE` (0.10) of the parcel and at least `MIN_FIELD_ACRES` (2). Otherwise both fields go on the largest farmable unit, half each. |

Expected spot-check values with D8 (in `real-packs.test.ts`): P0001 unchanged
(43 and 14, about 21.55 and 8.93 acres); **P2988 now has both fields on 7**
(half the parcel each; soil 2 would have been 1.05 acres); P2891 unchanged (35
and 46). **D8 effect (CI run 48637432762, `real-packs.test.ts`): 953 of 5,974
parcels have their second soil merged into the first**, so their two fields lie
on the same soil; the test also checks that every merge, and every kept second
field, follows the 10% and 2-acre limits.

Finished: step PR #60 merged into `inc4-farm-season` 2026-12-10, after the CI
fix #61.

Not saved yet: the farm is lost on reload until 4c (SCORM save and resume).

## Resume here (saved 2026-12-10, after step 4a.4)

Where work stopped, so it can be picked up later:

1. **Next action:** step 4a.5, the spot-check of the farm screens. Fill in
   [increment-4a-spot-check.md](increment-4a-spot-check.md) using a local
   preview of `inc4-farm-season` (`npm run preview`; the live site is built
   from `main`). Rows 1-3 are the Web Soil Survey comparison (Export AOI
   shapefiles workflow); row 4 expects P2988 to have both fields on soil 7
   (D8). Failed rows become issues or PRs before 4b starts.
2. **Housekeeping still open:**
   - Dependabot #36 (vitest 3.2.7 -> 5.1.2): a rebase was requested on
     2026-12-08; merge when CI on the new base is green. #40 and #41 were closed
     as superseded by #36. `main` still has the old Chromium install step
     (fixed by #61 only on `inc4-farm-season`), so wait until Increment 4
     reaches `main`, then comment `@dependabot rebase`.
   - Close #35 (TypeScript 7 in `game`) and #38 (eslint 10): both fail CI. Hold
     #37 (preact 11) and #39 (TypeScript 7 in the SCORM spike) for a separate
     toolchain-upgrade task.
   - Old branches: the owner runs the `gh` delete loop (26 branches; it only
     deletes branches whose PR is merged or closed). Consider enabling
     "Automatically delete head branches".
   - Optional: create a `deferred` label and add it to #48.
   - CI image (#61, 2026-12-10): the `game` and `scorm-spike` jobs are pinned
     to `ubuntu-26.04`. On that image `npx playwright install --with-deps`
     failed (exit code 100) because apt saw only `packages.microsoft.com` and
     could not find the font packages; Playwright 1.65.2 itself supports 26.04.
     `scripts/ci_install_chromium.sh` installs Chromium without apt and fails
     only if Chromium is missing a shared library. Fallback: `ubuntu-24.04`.
     Revisit once the runner image's apt sources include the Ubuntu archive.
   - Delete merged branches `inc4a-engine`, `ci-ubuntu-26`, `inc4a-d8-note`,
     `data/fetch-48596073282` and `data/fetch-48602480880`.
3. **Parked:** #48 (VoiceOver issue, `docs/deferred-items.md` item 3). PR #50
   (candidate fix, not tested with VoiceOver) was closed unmerged on 2026-12-08;
   its branch `fix-48-details-announce` is kept for the deferred fix.

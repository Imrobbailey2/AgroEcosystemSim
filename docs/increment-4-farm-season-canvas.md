# Increment 4: parcel to farm, first season, Canvas save and resume (design note)

Status: **requirements approved 2026-12-08** (project owner). Architecture for
sub-increment 4a is next. Branch `inc4-farm-season`.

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

## Architecture

Pending (solution architecture for 4a is the next step).

## Implementation plan

| # | Step | Status |
|---|---|---|
| 0 | Docs: this note (requirements) | Done (this PR) |
| 4a | Architecture, then fetch/build/engine/UI steps for parcel to farm, spot-check | Not started |
| 4b | Architecture, then season engine and screens, spot-check | Not started |
| 4c | Architecture, then SCORM integration and packaging, Canvas check | Not started |

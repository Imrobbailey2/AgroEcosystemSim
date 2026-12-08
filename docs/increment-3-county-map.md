# Increment 3: county map and parcel selection (design note)

Status: **requirements, architecture and plan approved 2026-11-16; steps 0-5
done; spot-check recorded 2026-12-08 with deferred items (see below).** Branch `inc3-county-map`.

## Decisions (project owner)

| Date | Decision |
|---|---|
| 2026-11-16 | Increment 3 is the Suwannee County map with selectable agricultural parcels. It replaces the earlier scope ("UI-free engine, Basic mode end to end"). The seeded random generator is deferred. |
| 2026-11-16 | Project principle: the game scores how well the player builds an agroecosystem, not profit (`docs/project-principles.md`). |
| 2026-11-16 | Real parcel boundaries, anonymized (option A). No owner, address, legal description, parcel ID or alternate key is ever downloaded or stored. Parcels are shown as P0001...; a disclaimer says they are not real listings. Option B (synthetic parcels) and C (full parcel data) not chosen. |
| 2026-11-16 | Until the county zoning layer is obtained, eligibility uses DOR land-use codes (agricultural 050-069 selectable), flagged in the review register as `parcel-eligibility-interim`. |
| 2026-11-16 | Kevin Athearn and Zachary Brym consultations deferred to the end (`docs/deferred-items.md`). |
| 2026-11-16 | Architecture approved with: shapely 2.x (pinned) in the pipeline; a separate map pack file; minimum selectable parcel 10 acres, stored in the pack. |
| 2026-12-01 | Step 1 measurements reviewed (Fetch sources run 43919871191, `map_measurements.json`). Simplification tolerance **5 m** (77 rings dropped; 2 m saves little, 10 m drops 304). The map pack holds **selectable parcels only** (5,978 parcels, about 1,196,325 bytes at 5 m) plus the county outline and the Live Oak and Branford city limits as background. Drawing all 32,124 parcels does not fit the 2,000,000-byte budget at any measured tolerance (5,769,533-5,980,284 bytes). |
| 2026-12-01 | The player selects **one parcel** for now. The engine keeps a list of selected parcels and a `maxParcels` limit (1 today, so a new selection replaces the old one) so multi-parcel farms can be added later without changing the state format. |
| 2026-12-01 | The map screen replaces the placeholder home page: the page title and a short introduction stay, followed by the map screen. |
| 2026-12-01 | Increment 3 merges to `main` before the spot-check, so the spot-check runs on the live GitHub Pages build; any failed row is fixed in a follow-up PR. |
| 2026-12-02 | Increment 3 keeps the interim land-use eligibility rule (DOR codes 050-069, at least 10 acres, outside city limits). Zoning is not required to close Increment 3; review item `parcel-eligibility-interim` stays open. |
| 2026-12-02 | Planned follow-up (own increment): keep land-use selection and add a "restricted" tier from public environmental layers (wetlands, flood zones, river and stream setbacks), approximating the ESA districts and LDR setbacks. The county zoning layer is still requested; if it arrives it can replace or join this. |
| 2026-12-08 | Spot-check row 9 passes with a known issue: VoiceOver in Edge does not read the newly shown parcel after a second map click (#48). The fix is deferred to a later code change (`docs/deferred-items.md` item 3; candidate PR #50). Deferred rows 7 and 11 and this issue do not block Increment 4. |

## Background: where farming is allowed in Suwannee County

Suwannee County Land Development Regulations (LDR, September 2014 copy;
to be checked against the current Municode text before the rules are coded):

| Zoning district | Farming allowed | Key limits |
|---|---|---|
| A-1 (rural agricultural) | All agriculture, forestry, beekeeping; intensive operations by special exception | Minimum lot 5 acres (dwellings); animal housing 100/200/300 ft from lot lines for up to 10, 11-50, over 50 animals; processing buildings 300 ft from side and rear lines |
| A-2 (agricultural near urban areas) | Non-intensive agriculture | Minimum lot 2 acres |
| ESA-1 / ESA-2 (environmentally sensitive) | Non-intensive agriculture and forestry only | Minimum lot 20 acres (ESA-1), 10 acres (ESA-2) |
| CSV (conservation) | No farming | Shown as protected neighbouring land |
| Residential, commercial, industrial (RSF, RMH, RMF, CN, CG, CI, CSC, CHI, ILW, I and others) | Not selectable | |

- "Intensive" means dairy barns, feedlots, chicken houses and holding pens.
- Setbacks in every district: 35 ft from wetlands; 75 ft from the Suwannee,
  Santa Fe and Ichetucknee Rivers; 50 ft from other perennial streams.
- Rezonings continue (for example Ordinance 2026-16, July 2026, A-1 to
  Industrial).
- Florida Statute 163.3162 bars local governments from restricting a bona fide
  farm operation on land classified as agricultural where the activity is
  covered by state best-management-practice rules.

### Zoning data: not yet available

No current machine-readable zoning layer was found (searches 2026-11-16). The
county's Official Zoning Atlas is a PDF adopted September 3, 1992, amended
October 17, 1997 (plotted 6/6/2008), so it is too old to use. The county's
public ArcGIS base map has parcels, roads, fire stations and county lines but
no zoning layer. Request the current layer from Suwannee County Planning &
Zoning (Ronald Meeks, Director, ronaldm@suwcountyfl.gov, 386-364-3401). Until
then the interim land-use-code rule applies.

Checked 2026-12-02: the Suwannee County Property Appraiser's public map
(GSA viewer, service `SuwanneeCounty_Thematic_214`) offers Neighborhoods,
Homestead, Parcels by Use, Taxable Value, Assessed Value, Latest Sale Price,
Latest Sale Date and Damaged Parcels layers. "Parcels by Use" is the DOR
land-use code, not zoning; no zoning layer is published there.

## Requirements

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| F1 | Parcel boundaries fetch from the 2026 Florida Statewide Parcels layer, requesting only the shape, `DOR_UC` and `LND_SQFOOT` | Must | Saved file has no owner, address, legal-description, parcel-ID or alternate-key fields; a test shows the code refuses them even if configured; every page hashed in `fetch-lock.json` |
| F2 | Anonymized IDs P0001... in a fixed order (centroid, then area) | Must | Two builds give byte-identical IDs and pack; no real parcel ID in the pack |
| F3 | Zoning district on each parcel, with a cited source (interim: `unknown`, eligibility from land-use code) | Must | Every parcel has a district or `unknown`; source listed in `sources.json` |
| F4 | Selection rules in the pack build and, as a second check, in the engine. Only selectable parcels are written to the map pack (decision 2026-12-01). Interim: land-use codes 050-069 selectable; inside Live Oak or Branford, other codes, or under 10 acres blocked. With zoning: A-1/A-2 selectable; ESA-1/ESA-2 selectable as "non-intensive only"; CSV, residential, commercial, industrial, municipal, unknown blocked | Must | No blocked parcel is in the map pack; the engine still rejects a blocked parcel with a reason; a restricted parcel is accepted and flagged |
| F5 | County map: outline, city limits as background, selectable parcels, pan and zoom, details on click | Must | Selected and unselected parcels (and restricted parcels, once zoning is added) differ by more than colour |
| F6 | Keyboard and screen-reader alternative: filterable parcel list | Must | Find, inspect and select a parcel by keyboard alone; axe reports no serious or critical issues |
| F7 | Selection recorded as a decision in the UI-free engine | Must | Replaying a log gives an identical state; invalid selections never enter the state |
| F8 | Soil map units per parcel with area shares | Should | Shares sum to 100% +/- 1% |
| F9 | Water and wetland setback buffers on the selected parcel | Should | Buffer drawn and its acreage shown for a parcel on a river |
| F10 | Right-to-farm note (F.S. 163.3162) in parcel details | Could | Shown in details |
| F11 | `docs/project-principles.md` | Must | Merged before scoring work starts |
| F12 | `docs/deferred-items.md` | Must | In the first commit of this increment |
| NF1 | Works offline inside the SCORM package; no external tiles or files | Must | Packaged build runs with the network blocked |
| NF2 | Map data no more than 2 MB | Must | CI size check |
| NF3 | Privacy: same rule as the `parcels` step | Must | Test scans the pack for forbidden field names and parcel-ID-like strings |
| NF4 | Other counties via region config | Should | Suwannee values only in `suwannee.json` |
| NF5 | Disclaimer: real shapes, not real listings or ownership | Must | Shown on the map screen |

**MVP:** F1-F7, F11, F12, NF1-NF3, NF5.

**Out of scope:** farming, yield, water balance and scoring; the random
generator; SCORM saving; other counties; parcels inside Live Oak and Branford;
owner and sale information (never shown or stored).

**Open assumptions:** ESA parcels selectable but non-intensive only; 10-acre
gameplay minimum (the LDR sets lot minimums for dwellings, not farm use).
Unselectable parcels are not drawn (decision 2026-12-01, replacing the earlier
assumption that they would be drawn as context); when zoning replaces the
interim rule the selectable set, and so the pack size, must be re-measured.

## Architecture

```mermaid
flowchart LR
  subgraph Pipeline["pipeline/ (Python)"]
    F1[fetch: parcel_shapes] --> X[(sources/extracted/suwannee/)]
    F2[fetch: city_limits, county_outline] --> X
    X --> B[build --map: simplify, quantize, anonymize, privacy scan]
    B --> MP[(data/packs/suwannee-map-v0.1.0.json)]
  end
  subgraph Game["game/ (TypeScript)"]
    MP --> L[engine/mappack.ts]
    L --> E[engine/eligibility.ts]
    L --> G[engine/geo.ts]
    E --> S[engine/state.ts]
    S --> UI[ui/map: CountyMap, ParcelList, ParcelDetails, Disclaimer]
    G --> UI
  end
```

| Component | Responsibility |
|---|---|
| `mapdata.py` / `arcgis.py` (fetch step `parcel_shapes`) | Server-side projection to EPSG:3086; requests geometry, `DOR_UC`, `LND_SQFOOT` only; reuses `FORBIDDEN_FIELD_PREFIXES`; strips object IDs |
| `city_limits`, `county_outline` fetch | City limits from Census TIGERweb Incorporated Places (January 1, 2026; Live Oak and Branford, state 12); county outline from TIGERweb Counties (GEOID 12121). The FGDL/FDOT city-limits layer first planned returned HTTP 403 to GitHub Actions (2026-11-16) |
| `mapmeasure.py` | Size and interim-eligibility report (`map_measurements.json`) for the step 2 decisions |
| `mappack.py` (new, step 2) | Interim eligibility filter (selectable parcels only), Douglas-Peucker simplification at 5 m, whole-metre quantization, P0001... IDs, map pack size limit and privacy scan |
| `schemas/mappack.schema.json` (new) | Map pack format |
| `engine/mappack.ts` | Typed loader with runtime checks |
| `engine/eligibility.ts` | `evaluate(parcel, rules)` -> selectable / restricted / blocked with reasons; rules are data |
| `engine/geo.ts` | Bounding-box grid and point-in-polygon hit test, areas |
| `engine/state.ts` | Pure `applyDecision` and `replay`; game state with `mode: 'basic' \| 'advanced'` |
| `ui/map/*` | SVG map with pan and zoom buttons, filterable keyboard parcel list, details, disclaimer |

Map pack (`schemas/mappack.schema.json`): header (`format`, `format_version`,
`pack_version`, `region`, `inputs` (extract checksums), `crs`, `units`,
`encoding`, `size_budget_bytes`, `disclaimer`, `sources`, `review_flags`),
`county_outline`, `municipalities`, `eligibility_rules` (`basis:
interim_land_use`, `include: selectable_only`, codes 50-69,
`min_selectable_acres: 10`),
`parcels.items[]` (`id`, `acres`, `dor_uc`, `zoning`, `bbox`, delta-encoded
integer-metre rings) with collection-level `prov`. Only selectable parcels are
included, so no parcel is inside a municipality and `in_municipality` is not
stored.

### Risks

| Risk | Mitigation |
|---|---|
| Full county over 2 MB | Measured in step 1: all parcels about 5.9 MB at every tolerance. Resolved 2026-12-01: selectable parcels only (about 1.2 MB at 5 m); CI size check |
| Slivers between simplified neighbours | Tolerance 5 m or less; shared-edge simplification later if needed |
| City limits as of January 1, 2026 (Census) | Review flag; replace with county or city data if annexations matter |
| Land-use codes are not zoning | Approved interim rule; review flag; shown to the player as provisional eligibility |
| shapely version drift breaks `--check` | Pin the version; quantize after simplification |
| A source server blocks GitHub Actions | Prefer federal or state open-data hosts; the fetch fails loudly with the URL |

## Implementation plan

| # | Step | Status |
|---|---|---|
| 0 | Docs: this note, `project-principles.md`, `deferred-items.md` | Done |
| 1 | Fetch steps `parcel_shapes`, `city_limits`, `county_outline`; size measurement report; review item `parcel-eligibility-interim` (with the new sources registered). Project owner runs Fetch sources once, which also rebuilds the main pack with the new review item | Done (PR #22; run 43919871191) |
| 2 | Map pack build, schema, validation, privacy scan, CI size limit. Project owner runs Fetch sources (only = map) on the step branch to build the pack | Done (PR #24; map pack 1,056,666 bytes, build-only run 46704758238, PR #25) |
| 3 | Engine: loader, eligibility, geometry, state and replay | Done (PR #26) |
| 4 | Map screen: SVG map, list, details, disclaimer; axe; offline test | Done (PR #27) |
| 5 | Spot-check, README status, merge to `main` | Done: results recorded in [increment-3-spot-check.md](increment-3-spot-check.md) (PR #45, 2026-12-08); row 9 known issue deferred (#48), row 7 decision and row 11 device check deferred |

The review item moved from step 0 to step 1: the pack embeds the register, so
adding it here would fail `build --check` until the next Fetch sources run,
and its sources (city limits) are registered in step 1.

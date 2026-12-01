# agroeco-pipeline

Builds cited, licensed data packs for the game: soils, weather, fertilizer
recommendations, budgets, custom-hire rates and market channels.

## How it works

```
fetch (CI, network)                         build (offline, deterministic)
SSURGO / budgets / FAWN ──► sources/extracted/<region>/ ──┐
                            + fetch-lock.json (sha256)     ├──► data/packs/<region>-v<version>.json
sources/manual/*.csv (hand-entered, cited) ────────────────┘        (validated)
```

| Path | Contents |
|---|---|
| `sources/sources.json` | Source registry: citation, URL, access date and license for every source |
| `sources/manual/` | Hand-entered tables (SL129, interim N rule, custom rates). Every row names its source and location. |
| `sources/review/needs-expert-review.json` | Items awaiting expert decisions (e.g. the corn N rule). Exported into the pack as `review_flags`. |
| `sources/regions/<region>.json` | Region settings: map units, weather station, budgets, label-to-field mapping, county map (`map`) |
| `sources/extracted/<region>/` | Written by `fetch`: SSURGO responses, budget lines with cell references, daily weather, county map extracts, lock file |

Copyrighted raw files (budget workbooks) are never committed; only extracted
values with cell references and checksums.

## County map extracts (Increment 3)

Fetch steps `city_limits`, `county_outline` and `parcel_shapes` (or `map` in the
Fetch sources workflow for all three) write `city_limits.json`,
`county_outline.json`, `parcel_shapes.json` and `map_measurements.json`.
Geometry is projected by the server to EPSG:3086 (metres) and rounded to whole
metres. Parcels keep only the shape, the DOR land-use code and the land area:
owner names, addresses, legal descriptions, parcel IDs, alternate keys and
object IDs are refused or dropped (`arcgis.py`). `map_measurements.json`
reports parcel counts under the interim eligibility rule and the estimated map
size at each simplification tolerance. See `docs/increment-3-county-map.md`.

## County map pack (Increment 3, step 2)

`build --map` (`mappack.py`) turns the three map extracts into
`data/packs/<region>-map-v<version>.json`, matching `schemas/mappack.schema.json`.
Settings are in the region config (`map.pack`): tolerance **5 m** and **selectable
parcels only** (project-owner decision 2026-12-01).

- Only parcels selectable under the interim rule are written: DOR land-use code
  050-069, at least 10 acres (`LND_SQFOOT / 43,560`), representative point
  outside the Live Oak and Branford city limits. Counts of the parcels left out
  are kept by reason in `parcels.excluded`.
- Parcels are numbered `P0001...` in reading order of their centroids (north to
  south, then west to east), then by area. The numbers cannot be joined to any
  parcel record.
- Rings are simplified at the tolerance, rounded to whole metres and
  delta-encoded (`[x0, y0, dx1, dy1, ...]`); rings that collapse are dropped.
- The file is compact JSON (one line) so the county fits the 2,000,000-byte budget.

The Fetch sources workflow builds the map pack after the data pack whenever
`parcel_shapes.json` exists, and shows its size in the run summary.

## Commands

```bash
python -m pip install -e ".[dev]"
agroeco-pipeline fetch --region suwannee           # needs network; normally run by the "Fetch sources" workflow
agroeco-pipeline fetch --region suwannee --only city_limits county_outline parcel_shapes
agroeco-pipeline build --region suwannee           # writes data/packs/suwannee-v0.1.0.json
agroeco-pipeline build --region suwannee --check   # CI: committed pack must match a fresh build
agroeco-pipeline build --region suwannee --map     # writes data/packs/suwannee-map-v0.1.0.json
agroeco-pipeline build --region suwannee --map --check
agroeco-pipeline validate ../data/packs/suwannee-v0.1.0.json
agroeco-pipeline validate ../data/packs/suwannee-map-v0.1.0.json   # map packs are detected by "format"
pytest
```

## Rules enforced by `validate`

- The pack matches `schemas/datapack.schema.json`.
- Every number is covered by a `prov` object (on itself or a parent) that cites a
  registered source and a location.
- Every source has a title, URL, access date and license.
- Every `review_flag` reference points to an item in the review register.

For map packs, `validate` also checks (`validate_map_pack`):

- The pack matches `schemas/mappack.schema.json`, and every number outside the
  header is covered by a `prov` object.
- Privacy: no key anywhere starts with a forbidden field name (owner, address,
  legal description, parcel ID, alternate key, object ID), and no string outside
  the citation text looks like a parcel number or a long numeric key.
- Every parcel is selectable under the pack's `eligibility_rules`, IDs run
  `P0001...` without gaps, rings are closed with non-zero area, and each `bbox`
  matches its rings.
- The serialized pack is no larger than `size_budget_bytes` (2,000,000).

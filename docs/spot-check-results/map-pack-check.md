# Map pack spot-check (rows 4 and 7)

Pack: `data/packs/suwannee-map-v0.1.0.json` (1,056,666 bytes), format agroeco-mappack v1, pack version 0.1.0
Overall: **PASS**

## Row 4: privacy

| Check | Result | Detail |
|---|---|---|
| Forbidden key names | PASS | none (allowed: `decision_owner` at `$.review_flags[0].decision_owner`) |
| Parcel IDs are P-numbers only | PASS | 5974 parcels; bad: none |
| Parcel IDs unique | PASS | 0 duplicates |
| Parcel-number-like strings | PASS | none |
| Street-address-like strings | PASS | none |
| Owner-name-like strings | PASS | none |

Keys on each parcel: `acres`, `bbox`, `dor_uc`, `id`, `rings`, `zoning`
All 66 key names in the pack: `accessed`, `acres`, `affects`, `agricultural_use_code_range`, `at_fetch_no_geometry`, `authors`, `basis`, `bbox`, `city_limits_sha256`, `count`, `county_outline`, `county_outline_sha256`, `crs`, `current_default`, `decided_on`, `decision_owner`, `disclaimer`, `dor_uc`, `eligibility_rules`, `empty_after_simplification`, `encoding`, `exclude_municipalities`, `excluded`, `field_guide`, `format`, `format_version`, `geoid`, `id`, `in_municipality`, `include`, `inputs`, `items`, `kind`, `landing_page`, `license`, `loc`, `method`, `min_selectable_acres`, `municipalities`, `name`, `not_agricultural_use_code`, `notes`, `options`, `order`, `pack_version`, `parcel_shapes_sha256`, `parcels`, `parcels_in_extract`, `prov`, `publisher`, `region`, `review_flag`, `review_flags`, `rings`, `rings_dropped`, `size_budget_bytes`, `sources`, `status`, `summary`, `title`, `tolerance_m`, `under_min_acres`, `units`, `url`, `year`, `zoning`
String values scanned: 18002

## Row 7: farmable parcels only

| Check | Result | Detail |
|---|---|---|
| Smallest parcel at least 10 acres | PASS | P0040 = 10.0 acres (largest P2891 = 640.0 acres) |
| Land-use codes all 050-069 | PASS | bad: none; counts: 050=2499, 051=1, 052=234, 053=179, 054=10, 055=617, 056=1258, 057=94, 058=2, 059=31, 060=194, 061=179, 062=576, 063=66, 066=13, 067=3, 068=1, 069=17 |
| Parcel count matches header | PASS | header 5974, items 5974 |
| No parcel centre inside a city limit | PASS | cities: BRANFORD, LIVE OAK; inside: none |

Informational: 28 parcels have at least one corner inside a city limit (edge overlaps from simplification or parcels straddling the boundary are expected to be few).
Most corners inside: P1712 (9), P1255 (6), P1290 (6), P1305 (6), P1482 (4), P5782 (3), P1288 (2), P1294 (2), P1313 (2), P1317 (2)

Informational: 365 of 5974 parcels have drawn area more than 10% from the stated acres (appraiser land area). Examples: P0007 stated 33.0 vs drawn 36.4, P0012 stated 14.14 vs drawn 10.8, P0042 stated 12.1 vs drawn 10.8, P0049 stated 30.62 vs drawn 38.1, P0063 stated 16.19 vs drawn 19.5, P0084 stated 259.0 vs drawn 591.2, P0096 stated 230.0 vs drawn 253.1, P0112 stated 19.0 vs drawn 13.9, P0120 stated 10.7 vs drawn 9.3, P0121 stated 28.99 vs drawn 22.1
Run: 47363655605, commit 4b38c0aa18783340962cad467d19de817e88f1e1


# Simulation engine

Plain TypeScript, no UI imports. All game logic (seeded RNG, farm state,
decisions, `advance()`, soil chemistry, water balance, economics) lives here
so it can be unit-tested, replayed from a decision log, and rendered by any
map layer (top-down first, isometric later).

Rule: nothing in `src/engine/` may import from `preact` or from UI folders.

Import from `src/engine` (the `index.ts` barrel).

## Increment 3 (county map and parcel selection)

| Module | API |
|---|---|
| `mappack.ts` | `loadMapPack(json)` checks a parsed `agroeco-mappack` v1 file (`data/packs/<region>-map-v<version>.json`) and returns a typed `MapPack` with rings decoded to `[x, y]` points (EPSG:3086 metres). Throws `MapPackError` on the first problem. |
| `eligibility.ts` | `evaluate(parcel, rules, { inMunicipality })` returns `selectable`, `restricted` or `blocked` with reasons. Interim rule: land-use code 050-069 and at least 10 acres; parcels in a city limit blocked. Zoning districts (`ZONING_RULES`) apply once a parcel has one; until then a `provisional_land_use_rule` note is added. |
| `geo.ts` | Signed ring area, polygon area (m², acres), even-odd point-in-polygon (holes and multi-part parcels), `ParcelIndex` grid for `parcelAt(x, y)` and `parcelsInBBox(bbox)`. |
| `state.ts` | `newGame(pack, { mode, maxParcels })`, pure `applyDecision(state, decision, pack)` and `replay(pack, log)`. Decisions: `selectParcel`, `deselectParcel`, `clearSelection`, `setMode`. Invalid decisions return a `rejection` and the unchanged state. |

### Parcel selection

The state holds `selectedParcelIds` (a list) and `maxParcels`. The game starts
with `maxParcels = 1` (project-owner decision 2026-12-01), and then
`selectParcel` replaces the current parcel. With a higher limit, parcels are
added until the limit and further selections are rejected with
`selection_limit`, so multi-parcel farms need no state change later.

## Increment 4a (parcel to farm), step 3

| Module | API |
|---|---|
| `mappack.ts` | Format version 2 (decision D6): `soils` (survey area, map units) and, per parcel, `coveragePct` and `soils: {mukey, musym, pct}[]` (largest first). Version 1 packs are rejected. |
| `datapack.ts` | `loadDataPack(json)` checks a parsed `agroeco-datapack` v2 file (`data/packs/<region>-v<version>.json`) and returns the soil units (name, `farmable`, drainage class, plant-available water) and tenure options. `soilUnitsByMukey(data)`; `checkPackPair(map, data)` checks the region and that every map unit on a parcel is in the data pack. Throws `DataPackError`. |
| `farm.ts` | `planFields(parcel, data)`: 2 fields on the 2 largest farmable map units, acres by share (field 2 takes the rounding remainder, so they sum to the parcel's acres); one farmable unit gives two half-size fields; none gives `null`. Decision D8 (step 4a.4): a second field under `MIN_FIELD_SHARE` (10%) of the parcel or under `MIN_FIELD_ACRES` (2) is not made, and both fields go on the largest unit, half each. `farmableShares`, `isFarmable`, `soilsWithoutField` (the shares with no field of their own, for the farm summary). |
| `state.ts` | `STATE_VERSION` 2 adds `farm`. Decisions `establishFarm` (selected parcel with farmable soil) and `setTenure` (`owned` or `rented`); both need the data pack as the 4th argument of `applyDecision` / `replay`. Once a farm exists, `selectParcel`, `deselectParcel` and `clearSelection` are rejected with `farm_established` (decision D7). `migrateState(saved)` upgrades version 1 states with `farm: null`. |

Non-farmable map units (rule A: 99 Water, 61 Udorthents-Pits, 83 Urban land)
stay in a parcel's shares but never become a field. In the Suwannee packs, six
parcels have only non-farmable soil (P0822, P0854, P0867, P0948, P0967, P5761);
`establishFarm` refuses them with `no_farmable_soil`.

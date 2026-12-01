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

# Map screen (`src/ui/map/`)

Increment 3, step 4: choose a farm parcel in Suwannee County. Design note:
`docs/increment-3-county-map.md`.

| File | Purpose |
|---|---|
| `MapScreen.tsx` | Loads the map pack and the data pack, holds the game state and sends every decision through the engine (`applyDecision`). Announces results in a live region. Shows the farm summary (`../farm/`) once the farm is set up |
| `CountyMap.tsx` | SVG map: county outline, Live Oak and Branford city limits, parcels, pan and zoom buttons. Click a parcel to see its details (F5) |
| `ParcelList.tsx` | Keyboard and screen-reader route (F6): filter by ID, acres and land use; sort; 50 results per page; Details and Select buttons |
| `ParcelDetails.tsx` | Size, land use, zoning, eligibility and reasons, the parcel's soils, and the Select, Deselect and "Farm this parcel" buttons |
| `loadPack.ts` | Bundles `data/packs/suwannee-map-v0.1.0.json` and `data/packs/suwannee-v0.1.0.json` as their own chunks, loaded when the map opens (works offline, NF1) |
| `landUse.ts` | Names for Florida DOR land-use codes 050-069 and the list's land-use groups (sources in the file) |
| `parcelFilter.ts`, `viewport.ts` | Pure helpers for the list and the map view box, unit-tested in `tests/unit/ui/` |

Notes:

- The selected parcel has a thick black outline and stripes; the parcel shown
  in details has a dashed blue outline. They differ by more than colour (F5).
- Parcels on the map are not tab stops (about 6,000 shapes); keyboard users
  find parcels in the list.
- The game holds one parcel for now. The engine already supports several
  (`maxParcels`); the announcement and list handle more than one selection.
- Once the farm is set up the parcel cannot change (decision D7): the details
  panel and the list show no Select or Deselect buttons.
- Tests: `tests/unit/ui/` (Vitest) and `tests/a11y/` (Playwright: axe,
  keyboard-only selection, map click, no requests outside the site).

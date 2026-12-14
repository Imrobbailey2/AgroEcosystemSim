# Farm screens (`src/ui/farm/`)

Increment 4a, step 4: the parcel becomes a farm. Design note:
`docs/increment-4-farm-season-canvas.md`, "Step 4a.4".

| File | Purpose |
|---|---|
| `FarmSummary.tsx` | The farm's 2 fields (soil, acres, drainage class, plant-available water), the smaller soils without a field, and the Owned or Rented choice (`setTenure`) |
| `soilData.ts` | The data pack's load state (`SoilDataState`) and the wording for soil names, shares, field acres and plant-available water |

Flow: select a parcel, then "Farm this parcel" in its details panel
(`../map/ParcelDetails.tsx`). The engine's `establishFarm` makes the 2 fields
(`planFields`, requirement F4, decisions D4 and D8); the summary appears above
the map and its heading takes focus.

Notes:

- Field acres show 2 decimals so the two fields visibly add up to the parcel.
- Plant-available water is the data pack's `taw_mm_top_100cm`, shown in
  millimetres and inches.
- Tenure has no costs yet; land rent, property tax and upkeep are charged in
  Increment 4b.
- The farm is not saved across reloads until Increment 4c (SCORM).
- Tests: `tests/unit/ui/map-screen.test.tsx` ("farming a parcel") and
  `tests/a11y/farm.spec.ts` (keyboard only, axe, no requests outside the site).

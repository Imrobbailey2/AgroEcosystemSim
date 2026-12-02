# Increment 3: county map spot-check

Goal: confirm that the county map in the live build
(https://imrobbailey2.github.io/AgroEcosystemSim/) matches its sources, keeps
parcel owners private, and can be used with the keyboard, a screen reader and
no network. The map data is `data/packs/suwannee-map-v0.1.0.json`
(1,056,666 bytes). Design note: [increment-3-county-map.md](increment-3-county-map.md).

Mark each row pass or fail and add a note. Parcel IDs (P0001...) are made up,
so match a game parcel to a real one by its location and shape, not by ID.

## Sources

| Source ID in the pack | What it is | Where to look |
|---|---|---|
| `fgio-fl-statewide-parcels` | 2026 Florida Statewide Parcels (shapes, land-use code, land area) | Suwannee County Property Appraiser map, or the Florida Geospatial Open Data Portal |
| `census-tigerweb-places-2026` | Live Oak and Branford city limits, January 1, 2026 | Census TIGERweb (Incorporated Places, Florida) |
| `census-tigerweb-counties-2026` | Suwannee County outline (GEOID 12121) | Census TIGERweb (Counties) |
| DOR land-use codes 050-069 | Names shown in parcel details | Florida DOR code list as published by the Manatee and Hernando County Property Appraisers (links in `game/src/ui/map/landUse.ts`) |

## Checklist

| # | Check | How | Expected | Pass/fail | Notes |
|---|---|---|---|---|---|
| 1 | Shape and size: P0001 | Details for P0001, then Zoom to P0001. Find the same parcel on the appraiser's map by location | Same outline (simplified to within about 5 m); acres within about 10% of the appraiser's land area | | |
| 2 | Shape and size: a parcel in the middle of the list | Sort by Parcel ID, go to the middle page, pick one; same as row 1 | As row 1 | | |
| 3 | Shape and size: the largest parcel | Sort by Largest first, pick the first; same as row 1 | As row 1 | | |
| 4 | Privacy | Look at the details panel for any parcel, and search the map pack file for an owner name, a street address or a real parcel number from rows 1-3 | No owner, address, sale or real parcel ID anywhere; only P-numbers | | |
| 5 | Land-use name | For one parcel from rows 1-3, compare the name and code in details with the DOR code list and with the appraiser's record | Same code; name matches the DOR list | | |
| 6 | City limits and county outline | Compare the grey Live Oak and Branford shapes and the county outline with TIGERweb | Same shapes | | |
| 7 | Only farmable parcels drawn | Sort by Smallest first; check that the smallest parcel is at least 10 acres. Zoom into Live Oak and Branford | Smallest parcel is 10 acres or more; no parcel drawn inside a city limit | | |
| 8 | Keyboard only | Without a mouse: Tab to the list, type part of an ID, open Details, select the parcel, deselect it | Every step works; focus is always visible; the selected parcel is outlined and striped on the map | | |
| 9 | Screen reader (NVDA, JAWS or VoiceOver) | Load the page, read the disclaimer, select a parcel from the list | The disclaimer is read; "P.... is now your farm." is announced; selecting another parcel announces the replacement | | |
| 10 | Offline | Load the page, then turn off the network (browser dev tools: Offline, or disconnect) and reload from cache, or open the packaged build with no network | The map, list and details still work; no external requests | | |
| 11 | Performance on a low-end device | On a Chromebook or similar: open the page, zoom in and out, scroll the list, select parcels | Map appears within a few seconds; zoom and selection respond without long freezes | | |

Device, browser and screen reader used:

## Results

| # | Result | Notes |
|---|---|---|
| 1 | Pass | Outline and acres match the appraiser's map (checked 2026-12-02) |
| 2 | Pass | Outline and acres match the appraiser's map (checked 2026-12-02) |
| 3 | Pass | Outline and acres match the appraiser's map (checked 2026-12-02) |
| 4 | Automated part: Pass. Manual part: pending | CI validates the committed pack with `map_privacy_problems` (run 46912620697, 2026-12-02): no forbidden field names (`OWN_`, `PHY_ADDR`, `PARCEL_ID`, `S_LEGAL`, `ALT_KEY`, `OBJECTID`, `PIN` and others) anywhere, no parcel-ID-like strings (`12-34-56-000...` or 9 or more digits) outside citation text, and every ID is `P` plus digits. Still to do by the project owner: look at the details panel, and search the pack for the real parcel numbers and owner names from rows 1-3 (the automated check does not know them) |
| 5 | | |
| 6 | | |
| 7 | Smallest parcel: Pass. City limits: pending | Every parcel is at least 10 acres: CI `validate` rejects any parcel under `min_selectable_acres` (10), run 46912620697. City limits: the build drops a parcel when its representative point is inside Live Oak or Branford (33 agricultural parcels dropped, `map_measurements.json`), and `build --map --check` confirms the committed pack matches the build. A parcel that crosses a city line can still be drawn partly inside it, so the project owner still needs to zoom into Live Oak and Branford |
| 8 | | |
| 9 | | |
| 10 | Automated part: Pass. Manual part: pending, see note | CI Playwright test "the game makes no requests outside the site (NF1)" blocks every request outside the site and still loads the map, list and disclaimer (run 46912620697). Note: the build has no service worker and the game is not yet SCORM-packaged, so reloading the live page with the network off is expected to fail. Suggested manual method: `npm run build && npm run preview`, open the page, then disconnect the network and use the map, list and details |
| 11 | | |

## Sign-off

> Left blank for the project owner. Any failed row becomes a follow-up issue
> or PR before Increment 4 starts.

Checked by:

Date:

Signature:

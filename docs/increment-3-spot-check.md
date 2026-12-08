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

## Scripted checks

Parts of rows 4, 7 and 10 are scripted and run in CI on every pull request.
They support the rows below; they do not replace the manual checks.

| Rows | Command | What it covers |
|---|---|---|
| 4, 7 | `python scripts/spot_check_inc3.py` (in CI through `pytest scripts/tests`; the report is printed in the Pipeline job log) | The map pack file: no owner, address, sale or record-ID fields or text; only P-numbers, in order; every parcel at least 10 acres with an agricultural land-use code and its interior point outside Live Oak and Branford. Parcels whose edges overlap a city limit are listed as notes to look at on the map |
| 4 | `python scripts/spot_check_inc3.py --search "..."` | Owner names, addresses or parcel numbers you saw on the appraiser's map for rows 1-3. Run on your own computer only; never put them in a commit, issue or workflow input |
| 4, 7, 10 | `cd game && npm run test:a11y` (`tests/a11y/spotcheck.spec.ts`) | Details panel shows only size, land use, zoning and eligibility; the smallest listed parcel is at least 10 acres and the map draws exactly the listed parcels; with the network turned off after loading, filter, details, zoom, select and paging still work and no request is made |

Row 10 note: the GitHub Pages build has no service worker, so reloading the
page while offline is not expected to work. NF1 is about the packaged build
needing nothing from outside the package; the packaged-build check runs when
the game is packaged for SCORM.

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

Device, browser and screen reader used: row 9 retest, VoiceOver with Microsoft Edge (2026-12-08).

## Results

| # | Result | Notes |
|---|---|---|
| 1 | Pass | Outline and acres match the appraiser's map (checked 2026-12-02) |
| 2 | Pass | Outline and acres match the appraiser's map (checked 2026-12-02) |
| 3 | Pass | Outline and acres match the appraiser's map (checked 2026-12-02) |
| 4 | Pass | Manual check passed; scripted check passed in CI (PR #43) (checked 2026-12-07) |
| 5 | Pass | Checked 2026-12-07 |
| 6 | Pass | Checked 2026-12-07 |
| 7 | Pass (deferred) | Passes for now; scripted check passed in CI (PR #43). Final decision deferred to a later review (checked 2026-12-07) |
| 8 | Pass | Checked 2026-12-07 |
| 9 | Pass (known issue deferred) | The disclaimer is read and "P.... is now your farm." is announced. Known issue: with VoiceOver in Edge, clicking a second parcel on the map does not read that parcel's details (retest 2026-12-08 on the live build with PR #49). The project owner judged the screen-reader experience usable for now and deferred the fix to a later code change: issue #48, [deferred-items.md](deferred-items.md) item 3; candidate fix PR #50 (not merged, not yet tested with VoiceOver) (checked 2026-12-08) |
| 10 | Pass | Manual check passed; scripted check passed in CI (PR #43). Packaged-build check runs when the game is packaged for SCORM (checked 2026-12-07) |
| 11 | Deferred | Not yet checked on a low-end device |

## Sign-off

> Left blank for the project owner. Any failed row becomes a follow-up issue
> or PR before Increment 4 starts. Deferred rows and known issues (row 7
> decision, row 9 VoiceOver issue #48, row 11 device check) do not block
> Increment 4 (decision 2026-12-08).

Checked by:

Date:

Signature:

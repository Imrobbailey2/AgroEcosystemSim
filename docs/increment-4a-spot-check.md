# Increment 4a: soils and farm setup spot-check

Goal: confirm that the soils and the farm set up on a parcel match their
sources, keep parcel owners private, and can be used with the keyboard, a
screen reader and no network. Data: `data/packs/suwannee-map-v0.1.0.json`
(map pack, format 2, with soil shares) and `data/packs/suwannee-v0.1.0.json`
(data pack, `soil_units`). Design note:
[increment-4-farm-season-canvas.md](increment-4-farm-season-canvas.md)
(decisions D4, D7 and D8; requirements F4-F6 and NF1).

Mark each row pass or fail and add a note. Parcel IDs (P0001...) are made up,
so match a game parcel to a real one by its location and shape, not by ID.

## Where to run it

The live site is built from `main`, so it does not show the farm screens until
Increment 4 is merged. Run the game on your own computer from
`inc4-farm-season`:

```
git switch inc4-farm-season
git pull
cd game
npm ci
npm run build
npm run preview
```

Then open the address `npm run preview` prints (usually
http://localhost:4173/).

## Sources

| Source ID in the pack | What it is | Where to look |
|---|---|---|
| SSURGO FL121 (`saverest` 9/2/2026 3:58:00 PM) | Soil map polygons (shares) and map-unit properties: name, drainage class of the dominant component, layers used for plant-available water | Web Soil Survey (https://websoilsurvey.nrcs.usda.gov/), Suwannee County, Florida |
| `fgio-fl-statewide-parcels` | Parcel shapes and acres (checked in Increment 3) | [increment-3-spot-check.md](increment-3-spot-check.md) |

To draw the same parcel in Web Soil Survey: Actions > **Export AOI
shapefiles** (`scripts/export_aoi.py`) > download the artifact > in Web Soil
Survey, Area of Interest > Import AOI > Create AOI from Zipped Shapefile, one
parcel zip per AOI.

## Scripted checks

These run in CI on every pull request. They support the rows below; they do
not replace the manual checks.

| Rows | Command | What it covers |
|---|---|---|
| 4 | `cd game && npm test` (`tests/unit/engine/real-packs.test.ts`) | The fields the engine plans for P0001, P2988 and P2891 from the real packs; every parcel follows the D8 limits (953 of 5,974 parcels have their second soil merged into the first) |
| 4, 7, 10, 11 | `cd game && npm run test:a11y` (`tests/a11y/spotcheck-4a.spec.ts`) | The fields on screen for the same 3 parcels; no owner, address or record ID in the soils list or farm summary; with the network off after loading, a farm can be set up and its tenure chosen; after farming, no Select or Deselect buttons and other parcels say the farm is on P0001 |
| 6, 8 | `cd game && npm run test:a11y` (`tests/a11y/farm.spec.ts`) | P0822 explains that it has no farmable soil; keyboard-only flow from the list to the farm summary and tenure; no serious or critical axe issues on the farm summary |

## Checklist

| # | Check | How | Expected | Pass/fail | Notes |
|---|---|---|---|---|---|
| 1 | Soil shares: P0001 | Details for P0001; compare the Soils list with Web Soil Survey, Soil Map > Map Unit Legend, "Percent of AOI" | 43 Blanton-Foxworth-Alpin 70.7%; 14 Blanton-Bonneau 29.3%. Each within about 5 percentage points | | |
| 2 | Soil shares: P2988 | As row 1 | 7 Bigbee-Garcon-Meggett 70.6%; 99 Water 15.5%; 2 Ocilla-Albany-Blanton 7.4%; 43 Blanton-Foxworth-Alpin 6.4%. Each within about 5 points | | |
| 3 | Soil shares: P2891 | As row 1 | 35 Mascotte-Sapelo 72.3%; 46 Pamlico-Olustee-Pottsburg 20.6%; 69 Osier-Bibb-Albany 3.6%; 25 Pantego 3.5%. Each within about 5 points | | |
| 4 | Fields for rows 1-3 | Select each parcel, then Farm this parcel (reload the page between parcels) | P0001: fields on 43 and 14, about 21.55 and 8.93 acres. P2988: both fields on 7, half each, "both on the same soil"; 99 Water and 2 listed below the table (D8: soil 2 would be 1.05 acres). P2891: fields on 35 and 46 | | |
| 5 | Field soil properties | For field 1 of P0001 (43), use the row 1 AOI in Web Soil Survey, Soil Data Explorer > Soil Properties and Qualities: open Drainage Class, then Available Water Storage with the depth set to 0-100 cm | Same drainage class (the game shows the dominant component's class: Moderately well drained). Plant-available water close to WSS: the game uses only the dominant component's layers and WSS averages all components, so a small difference is expected; record both values | | |
| 6 | Water, pits and urban land | P2988 details; P0822 details after Select | Water shows "(not farmable)" and never becomes a field. P0822 says it has no farmable soil and has no Farm this parcel button (D4) | | |
| 7 | Privacy | Look at the Soils list and the farm summary for any farmed parcel | Only the P-number, acres, soil names and soil properties; no owner, address, sale or real parcel ID | | |
| 8 | Keyboard only | Without a mouse: Tab to the list, type an ID, open Details, Select, Farm this parcel, choose Owned or Rented | Every step works; focus is always visible; after Farm this parcel, focus moves to "Your farm: parcel P...." | | |
| 9 | Screen reader (NVDA, JAWS or VoiceOver) | Do row 8 with a screen reader on | "Your farm is set up on P.... with 2 fields. Next, choose whether you own or rent the land." is read; the fields table is read with its column headers; "You own the land on P...." or "You rent the land on P...." is read after the choice | | |
| 10 | Offline | Load the page, open any parcel's Details so the Soils list shows, then turn off the network (browser dev tools: Offline) and set up a farm | Farming and the tenure choice still work; no external requests | | |
| 11 | Parcel locked after farming (D7) | After row 4 or 8, look at the list and at another parcel's details | No Select or Deselect buttons; Details still works; other parcels say "Your farm is on P...., so you cannot choose another parcel now." | | |
| 12 | Reload | Set up a farm, then reload the page | The farm is gone and the map starts again. Expected until Increment 4c (save and resume in Canvas); not a failure | | |

Device, browser and screen reader used:

## Results

| # | Result | Notes |
|---|---|---|
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |
| 6 | | |
| 7 | | |
| 8 | | |
| 9 | | |
| 10 | | |
| 11 | | |
| 12 | | |

## Sign-off

> Left blank for the project owner. Any failed row becomes a follow-up issue
> or PR before Increment 4b starts.

Checked by:

Date:

Signature:

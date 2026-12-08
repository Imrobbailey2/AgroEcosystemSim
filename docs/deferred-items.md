# Deferred items

Questions, consultations and known issues the project owner has deferred.
Items 1-2 are deferred to **the very end of the project**; item 3 is deferred
to a later code change. None of them blocks an increment. They are kept here rather
than in the review register (`pipeline/sources/review/needs-expert-review.json`)
because register changes force a data-pack rebuild.

| # | Item | Who | Recorded | Context | What could change |
|---|---|---|---|---|---|
| 1 | What the owned budget's $10.00/A "Property tax and insurance" (`FieldDetails!E21`) covers and how it was estimated | Kevin Athearn, UF/IFAS NFREC-Suwannee Valley (budget author) | 2026-11-13; deferred to the end 2026-11-16 | Option C splits the $10.00/A into property tax $4.03/A and property insurance $5.97/A (remainder). See review item `owned-land-insurance-proxy` and `docs/increment-2b-owned-land-costs.md` | If the answer changes the split, reopen `owned-land-insurance-proxy` and rebuild the pack |
| 2 | Expert consultation on the agroecology scoring framework | Zachary Brym, UF/IFAS Agronomy / Tropical Research and Education Center | 2026-11-16 | Until then the project follows his published work (Brym and Reeve 2016; AG472, 2023). See `docs/project-principles.md` | Scoring weights and indicators |
| 3 | Screen reader does not read the newly shown parcel after a second map click (VoiceOver in Edge) | Project owner (code change) | 2026-12-08 | Increment 3 spot-check row 9; issue #48. PR #49 (merged) did not fix it; PR #50 (open, CI green, not tested with VoiceOver) is the candidate fix. Owner judged screen-reader use acceptable for now (2026-12-08) | Map-click focus and announcement in `game/src/ui/map/MapScreen.tsx` and `ParcelDetails.tsx`; row 9 retest with VoiceOver, then close #48 |

When an item is taken up, record the date, the answer and the resulting change
here, and link the PR.

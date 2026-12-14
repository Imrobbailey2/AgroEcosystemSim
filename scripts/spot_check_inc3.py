"""Increment 3 spot-check, rows 4 and 7, run against the committed county map pack.

Scripts the parts of ``docs/increment-3-spot-check.md`` that can be checked from
the map pack file itself:

- Row 4 (privacy): no forbidden field names, no parcel-ID-like strings, no
  street addresses, sale or price fields; every parcel has only the fields
  id, acres, dor_uc, zoning, bbox and rings (and, since Increment 4a, its soil
  shares coverage_pct and soils), and its ID is P0001, P0002, ...
  in order. ``--search`` also looks for strings you saw on the Property
  Appraiser's map (an owner name, an address, a real parcel number).
- Row 7 (only farmable parcels drawn): every parcel is at least the pack's
  minimum acres, has an agricultural land-use code, and its interior point is
  outside every city limit (the build rule, decision 2026-11-16). Parcels whose
  edges overlap a city limit, or whose interior point falls outside the
  simplified county outline, are listed as notes to look at on the live map.

The browser half of rows 4, 7 and 10 is ``game/tests/a11y/spotcheck.spec.ts``.

Usage (from the repository root, with the pipeline installed)::

    python scripts/spot_check_inc3.py
    python scripts/spot_check_inc3.py --search "SMITH JOHN" --search "1234 CR 49"

Run ``--search`` on your own computer only. Do not put owner names or
addresses in a commit, an issue or a workflow input: this repository is public.

Exit code 0 when every check passes, 1 when any fails, 2 when the pack cannot
be read.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import shapely

from agroeco_pipeline import mapmeasure
from agroeco_pipeline.mappack import decode_ring
from agroeco_pipeline.validate import MAP_PARCEL_ID, MAP_TEXT_SCAN_SKIP, map_privacy_problems

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PACK = REPO_ROOT / "data" / "packs" / "suwannee-map-v0.1.0.json"

# The only fields a parcel may carry (decision 2026-11-16, option A), plus the soil
# map-unit shares added in Increment 4a step 2 (public SSURGO data, no identifiers).
PARCEL_KEYS = frozenset({"id", "acres", "dor_uc", "zoning", "bbox", "rings", "coverage_pct", "soils"})
# Key fragments that would mean owner, address, sale or record-ID data got into the pack.
FORBIDDEN_KEY_PARTS = ("OWN", "ADDR", "SITUS", "MAIL", "SALE", "PRICE", "LEGAL", "PARCEL_ID", "PARCELNO",
                       "ALT_KEY", "STATE_PAR", "OBJECTID", "GLOBALID", "FIDU")
# A street address as the appraiser writes it (upper case): house number, optional
# direction, up to four words, then a street type. Case-sensitive so prose does not match.
STREET_ADDRESS = re.compile(
    r"\b\d{1,6}\s+(?:[NSEW]{1,2}\s+)?(?:[A-Z0-9]+\s+){0,4}"
    r"(?:RD|ROAD|ST|STREET|AVE|AVENUE|LN|LANE|DR|DRIVE|HWY|HIGHWAY|TER|TERRACE|TRL|TRAIL|PL|PLACE|"
    r"CT|COURT|WAY|BLVD|LOOP|PATH|CIR|CIRCLE|CR|SR)\b"
)
# Parcels that overlap a city limit by more than this are listed for a look on the map.
OVERLAP_NOTE_ACRES = 0.5


@dataclass
class RowResult:
    """Outcome of one spot-check row: failures make it fail; notes are for the person checking."""

    row: int
    title: str
    summary: str = ""
    failures: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    @property
    def passed(self) -> bool:
        return not self.failures


def load_pack(path: Path) -> tuple[dict[str, Any], str]:
    """The map pack as a dict, plus its raw text (for ``--search``)."""
    text = path.read_text(encoding="utf-8")
    return json.loads(text), text


def _walk_keys_and_strings(node: Any, path: str, scan: bool, keys: list[str], strings: list[tuple[str, str]]) -> None:
    """Collect key paths and string values, skipping the citation and checksum sections."""
    if isinstance(node, dict):
        for key, value in node.items():
            inner = scan and not (path == "" and key in MAP_TEXT_SCAN_SKIP)
            if inner:
                keys.append(f"{path}.{key}")
            _walk_keys_and_strings(value, f"{path}.{key}", inner, keys, strings)
    elif isinstance(node, list):
        for i, value in enumerate(node):
            _walk_keys_and_strings(value, f"{path}[{i}]", scan, keys, strings)
    elif isinstance(node, str) and scan:
        strings.append((path, node))


def check_privacy(pack: dict[str, Any], raw_text: str, searches: list[str] | None = None) -> RowResult:
    """Row 4: no owner, address, sale or real parcel ID anywhere; only P-numbers."""
    result = RowResult(4, "Privacy")
    result.failures.extend(map_privacy_problems(pack))

    keys: list[str] = []
    strings: list[tuple[str, str]] = []
    _walk_keys_and_strings(pack, "", True, keys, strings)
    for key_path in keys:
        name = key_path.rsplit(".", 1)[-1].upper()
        part = next((p for p in FORBIDDEN_KEY_PARTS if p in name), None)
        if part:
            result.failures.append(f"{key_path}: field name contains {part!r} (owner, address, sale or record ID)")
    for where, text in strings:
        match = STREET_ADDRESS.search(text)
        if match:
            result.failures.append(f"{where}: looks like a street address ({match.group(0)!r})")

    items = (pack.get("parcels") or {}).get("items") or []
    width = max(4, len(str(len(items))))
    for i, item in enumerate(items):
        extra = sorted(set(item) - PARCEL_KEYS)
        if extra:
            result.failures.append(f"parcels.items[{i}] ({item.get('id')}): unexpected fields {extra}")
        expected = f"P{i + 1:0{width}d}"
        if item.get("id") != expected or not MAP_PARCEL_ID.match(str(item.get("id"))):
            result.failures.append(f"parcels.items[{i}].id = {item.get('id')!r}, expected {expected!r}")

    lowered = raw_text.lower()
    for term in searches or []:
        needle = term.strip()
        if not needle:
            continue
        digits = re.sub(r"\D", "", needle)
        found = needle.lower() in lowered or (len(digits) >= 9 and digits in raw_text)
        if found:
            result.failures.append(f"search: {needle!r} was found in the map pack")
        else:
            result.notes.append(f"search: {needle!r} not found")

    if items:
        result.summary = (f"{len(items):,} parcels, IDs {items[0].get('id')}-{items[-1].get('id')}; "
                          f"parcel fields: {', '.join(sorted(PARCEL_KEYS))}")
    else:
        result.failures.append("parcels.items is empty")
    return result


def _geometry(rings: list[list[int]]) -> Any:
    """Shapely geometry of delta-encoded rings, built the same way as the pack build."""
    return mapmeasure._geom([[list(p) for p in decode_ring(r)] for r in rings])


def check_farmable(pack: dict[str, Any]) -> RowResult:
    """Row 7: every drawn parcel is at least the minimum acres and outside every city limit."""
    result = RowResult(7, "Only farmable parcels drawn")
    rules = pack.get("eligibility_rules") or {}
    items = (pack.get("parcels") or {}).get("items") or []
    try:
        min_acres = float(rules["min_selectable_acres"])
        lo, hi = (int(v) for v in rules["agricultural_use_code_range"])
    except (KeyError, TypeError, ValueError):
        result.failures.append("eligibility_rules: min_selectable_acres and agricultural_use_code_range are required")
        return result
    if not items:
        result.failures.append("parcels.items is empty")
        return result

    for item in items:
        acres = item.get("acres")
        if not isinstance(acres, (int, float)) or acres < min_acres:
            result.failures.append(f"{item.get('id')}: {acres} acres is under the {min_acres:g}-acre minimum")
        code = str(item.get("dor_uc", ""))
        if not code.isdigit() or not lo <= int(code) <= hi:
            result.failures.append(f"{item.get('id')}: land-use code {code!r} is not agricultural ({lo:03d}-{hi:03d})")
    smallest = min(items, key=lambda it: (it.get("acres", 0), it.get("id", "")))

    cities = [(m.get("name", "?"), _geometry(m["rings"])) for m in pack.get("municipalities") or []]
    county = _geometry(pack["county_outline"]["rings"]) if pack.get("county_outline") else None
    for _, geom in cities:
        shapely.prepare(geom)
    if county is not None:
        shapely.prepare(county)

    edge_overlaps: list[tuple[float, str, str]] = []
    outside_county: list[str] = []
    for item in items:
        geom = _geometry(item["rings"])
        if geom.is_empty:
            result.failures.append(f"{item.get('id')}: empty geometry")
            continue
        point = geom.representative_point()
        for name, city in cities:
            if city.contains(point):
                result.failures.append(f"{item.get('id')}: interior point is inside the {name} city limit")
            elif city.intersects(geom):
                overlap = geom.intersection(city).area / mapmeasure.SQM_PER_ACRE
                if overlap > OVERLAP_NOTE_ACRES:
                    edge_overlaps.append((overlap, str(item.get("id")), name))
        if county is not None and not county.contains(point):
            outside_county.append(str(item.get("id")))

    for overlap, pid, name in sorted(edge_overlaps, reverse=True):
        result.notes.append(f"{pid} overlaps the {name} city limit by {overlap:.1f} acres at its edge; "
                            "look at it on the map (Zoom to)")
    if outside_county:
        result.notes.append(f"{len(outside_county)} parcel(s) have an interior point outside the simplified county "
                            f"outline (border parcels): {', '.join(outside_county[:20])}")
    city_names = " or ".join(n for n, _ in cities) or "any city"
    result.summary = (f"smallest parcel {smallest.get('id')} is {smallest.get('acres')} acres (minimum {min_acres:g}); "
                      f"no parcel's interior point is inside {city_names}")
    return result


def report(results: list[RowResult]) -> str:
    """Plain-text report, one block per row, ready to copy into the results table."""
    lines = []
    for r in results:
        lines.append(f"Row {r.row} ({r.title}): {'PASS' if r.passed else 'FAIL'}"
                     + (f" - {r.summary}" if r.summary and r.passed else ""))
        lines.extend(f"  FAIL: {f}" for f in r.failures[:50])
        if len(r.failures) > 50:
            lines.append(f"  ... and {len(r.failures) - 50} more failures")
        lines.extend(f"  note: {n}" for n in r.notes)
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Increment 3 spot-check rows 4 and 7 on the county map pack.")
    parser.add_argument("--pack", type=Path, default=DEFAULT_PACK, help=f"map pack (default {DEFAULT_PACK.name})")
    parser.add_argument("--search", action="append", default=[], metavar="TEXT",
                        help="text that must NOT be in the pack (owner name, address, real parcel number); "
                             "repeat for several. Run locally only.")
    args = parser.parse_args(argv)
    try:
        pack, raw = load_pack(args.pack)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"cannot read map pack {args.pack}: {exc}", file=sys.stderr)
        return 2
    results = [check_privacy(pack, raw, args.search), check_farmable(pack)]
    print(f"Map pack: {args.pack} ({len(raw.encode('utf-8')):,} bytes)")
    print(report(results))
    return 0 if all(r.passed for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())

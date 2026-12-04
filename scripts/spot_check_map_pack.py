"""Read-only spot-check of the county map pack (Increment 3 spot-check rows 4 and 7).

Checks, using only the Python standard library:

- Row 4 (privacy): every key name in the pack, parcel ID format, and string values
  that look like real parcel numbers, street addresses or owner names.
- Row 7 (farmable parcels only): smallest parcel, land-use codes, and parcels whose
  shape falls inside the Live Oak or Branford city limits.

Usage: ``python scripts/spot_check_map_pack.py [pack.json] [--out report.md]``.
Exits 1 if any check fails. Real owner names or addresses must never be passed in
or committed; search for those locally.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

DEFAULT_PACK = Path("data/packs/suwannee-map-v0.1.0.json")
SQM_PER_ACRE = 4046.8564224

# Key names that would mean private parcel data got into the pack.
FORBIDDEN_KEY = re.compile(
    r"own|addr|legal|parcel_?id|parcelno|parcel_no|pin$|^pin|alt_?key|altkey|sale|phy_|mail|"
    r"objectid|^fid$|strap|folio|co_no|asmnt|jv$|tv_",
    re.I,
)
# Known-safe keys that match the pattern above: the review register names who owns a
# project decision (the project owner), not a parcel owner.
ALLOWED_KEYS = frozenset({"decision_owner"})
# String values that look like a Florida parcel number (dashed digit groups) or a long digit run.
PARCEL_NUMBER = re.compile(r"\b\d{1,3}(?:-\d{1,5}){3,6}\b|\b\d{12,}\b")
STREET_ADDRESS = re.compile(
    r"\b\d{2,6}\s+(?:[NSEW]\s+)?[A-Z0-9][\w ]{1,30}\b(?:RD|ROAD|ST|STREET|AVE|AVENUE|LN|LANE|DR|DRIVE|HWY|"
    r"HIGHWAY|TER|TERRACE|CT|COURT|WAY|PL|PLACE|BLVD|LOOP|TRL|TRAIL|CIR|PATH)\b",
    re.I,
)
OWNER_LIKE = re.compile(r"\b(?:LLC|L\.L\.C|INC|TRUST|TRUSTEE|ESTATE OF|ETAL|ET AL|LIFE EST|FAMILY LTD)\b", re.I)


def walk(obj: Any, path: str, keys: dict[str, str], strings: list[tuple[str, str]]) -> None:
    """Collect every key name (with one example path) and every string value."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            keys.setdefault(k, f"{path}.{k}")
            walk(v, f"{path}.{k}", keys, strings)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            walk(v, f"{path}[{i}]", keys, strings)
    elif isinstance(obj, str):
        strings.append((path, obj))


def decode_ring(flat: list[int]) -> list[tuple[int, int]]:
    """Points of a delta-encoded ring ``[x0, y0, dx1, dy1, ...]``."""
    x, y = flat[0], flat[1]
    pts = [(x, y)]
    for i in range(2, len(flat) - 1, 2):
        x += flat[i]
        y += flat[i + 1]
        pts.append((x, y))
    return pts


def ring_area(pts: list[tuple[int, int]]) -> float:
    """Signed area of a closed ring (negative = clockwise)."""
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:], strict=False)) / 2


def ring_centroid(pts: list[tuple[int, int]]) -> tuple[float, float]:
    """Area centroid of a closed ring."""
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:], strict=False):
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    if a == 0:
        return float(pts[0][0]), float(pts[0][1])
    return cx / (3 * a), cy / (3 * a)


def inside(pt: tuple[float, float], ring: list[tuple[int, int]]) -> bool:
    """Ray-casting point-in-polygon test for one ring."""
    x, y = pt
    hit = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:], strict=False):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            hit = not hit
    return hit


def in_polygon(pt: tuple[float, float], rings: list[list[tuple[int, int]]]) -> bool:
    """Point inside a multi-ring shape (even-odd rule handles holes)."""
    return sum(inside(pt, r) for r in rings) % 2 == 1


def bbox_overlap(a: list[int], b: list[int]) -> bool:
    """Whether two [minx, miny, maxx, maxy] boxes overlap."""
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


def check(pack: dict[str, Any]) -> tuple[list[str], bool]:
    """Run the checks; return report lines and whether everything passed."""
    out: list[str] = []
    ok = True
    items = pack["parcels"]["items"]

    def result(name: str, passed: bool, detail: str) -> None:
        nonlocal ok
        ok = ok and passed
        out.append(f"| {name} | {'PASS' if passed else 'FAIL'} | {detail} |")

    out += ["## Row 4: privacy", "", "| Check | Result | Detail |", "|---|---|---|"]
    keys: dict[str, str] = {}
    strings: list[tuple[str, str]] = []
    walk(pack, "$", keys, strings)
    bad_keys = sorted(k for k in keys if FORBIDDEN_KEY.search(k) and k not in ALLOWED_KEYS)
    allowed = sorted(k for k in keys if k in ALLOWED_KEYS)
    result("Forbidden key names", not bad_keys,
           (", ".join(f"`{k}` at `{keys[k]}`" for k in bad_keys) or "none")
           + (f" (allowed: {', '.join(f'`{k}` at `{keys[k]}`' for k in allowed)})" if allowed else ""))
    bad_ids = [p["id"] for p in items if not re.fullmatch(r"P\d{4,}", str(p.get("id", "")))]
    result("Parcel IDs are P-numbers only", not bad_ids, f"{len(items)} parcels; bad: {bad_ids[:10] or 'none'}")
    dupes = len(items) - len({p["id"] for p in items})
    result("Parcel IDs unique", dupes == 0, f"{dupes} duplicates")
    # Source URLs legitimately contain numbers, so they are skipped for the parcel-number pattern.
    parcel_like = [(p, s) for p, s in strings if PARCEL_NUMBER.search(s) and not s.startswith("http")]
    address_like = [(p, s) for p, s in strings if STREET_ADDRESS.search(s)]
    owner_like = [(p, s) for p, s in strings if OWNER_LIKE.search(s)]
    for name, hits in (("Parcel-number-like strings", parcel_like), ("Street-address-like strings", address_like),
                       ("Owner-name-like strings", owner_like)):
        detail = "; ".join(f"`{p}`: {s[:80]!r}" for p, s in hits[:5]) or "none"
        result(name, not hits, detail)
    item_keys = sorted({k for p in items for k in p})
    out += ["", f"Keys on each parcel: {', '.join(f'`{k}`' for k in item_keys)}",
            f"All {len(keys)} key names in the pack: {', '.join(f'`{k}`' for k in sorted(keys))}",
            f"String values scanned: {len(strings)}", ""]

    out += ["## Row 7: farmable parcels only", "", "| Check | Result | Detail |", "|---|---|---|"]
    rules = pack.get("eligibility_rules", {})
    min_acres = float(rules.get("min_selectable_acres", 10))
    lo, hi = rules.get("agricultural_use_code_range", [50, 69])
    smallest = min(items, key=lambda p: p["acres"])
    largest = max(items, key=lambda p: p["acres"])
    result(f"Smallest parcel at least {min_acres:g} acres", smallest["acres"] >= min_acres,
           f"{smallest['id']} = {smallest['acres']} acres (largest {largest['id']} = {largest['acres']} acres)")
    codes: dict[int, int] = {}
    bad_codes = []
    for p in items:
        c = int(p["dor_uc"]) if str(p["dor_uc"]).isdigit() else -1
        codes[c] = codes.get(c, 0) + 1
        if not lo <= c <= hi:
            bad_codes.append(p["id"])
    result(f"Land-use codes all {lo:03d}-{hi:03d}", not bad_codes,
           f"bad: {bad_codes[:10] or 'none'}; counts: " + ", ".join(f"{c:03d}={n}" for c, n in sorted(codes.items())))
    count_ok = pack["parcels"].get("count") == len(items)
    result("Parcel count matches header", count_ok, f"header {pack['parcels'].get('count')}, items {len(items)}")

    cities = [(m["name"], m["bbox"], [decode_ring(r) for r in m["rings"]]) for m in pack.get("municipalities", [])]
    centre_inside: list[str] = []
    vertex_inside: dict[str, int] = {}
    for p in items:
        rings = [decode_ring(r) for r in p["rings"]]
        outer = max(rings, key=lambda r: abs(ring_area(r)))
        centre = ring_centroid(outer)
        for name, bbox, crings in cities:
            if not bbox_overlap(p["bbox"], bbox):
                continue
            if in_polygon(centre, crings):
                centre_inside.append(f"{p['id']} ({name})")
            n = sum(in_polygon(v, crings) for v in outer[:-1])
            if n:
                vertex_inside[p["id"]] = n
    result("No parcel centre inside a city limit", not centre_inside,
           f"cities: {', '.join(c[0] for c in cities)}; inside: {centre_inside[:10] or 'none'}")
    out += ["", f"Informational: {len(vertex_inside)} parcels have at least one corner inside a city limit "
            "(edge overlaps from simplification or parcels straddling the boundary are expected to be few)."]
    if vertex_inside:
        worst = sorted(vertex_inside.items(), key=lambda kv: -kv[1])[:10]
        out.append("Most corners inside: " + ", ".join(f"{k} ({v})" for k, v in worst))

    # Acres in the pack come from the appraiser's land area; compare with the drawn shape as a sanity check.
    off = []
    for p in items:
        drawn = sum(ring_area(decode_ring(r)) for r in p["rings"])
        drawn_acres = abs(drawn) / SQM_PER_ACRE
        if p["acres"] and abs(drawn_acres - p["acres"]) / p["acres"] > 0.10:
            off.append((p["id"], p["acres"], round(drawn_acres, 1)))
    out += ["", f"Informational: {len(off)} of {len(items)} parcels have drawn area more than 10% from the "
            "stated acres (appraiser land area). Examples: "
            + (", ".join(f"{i} stated {a} vs drawn {d}" for i, a, d in off[:10]) or "none")]
    return out, ok


def main() -> int:
    """Command-line entry point."""
    ap = argparse.ArgumentParser(description="Read-only spot-check of the county map pack (rows 4 and 7).")
    ap.add_argument("pack", nargs="?", type=Path, default=DEFAULT_PACK)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    raw = args.pack.read_bytes()
    pack = json.loads(raw)
    lines, ok = check(pack)
    header = [
        "# Map pack spot-check (rows 4 and 7)",
        "",
        f"Pack: `{args.pack}` ({len(raw):,} bytes), format {pack.get('format')} v{pack.get('format_version')}, "
        f"pack version {pack.get('pack_version')}",
        f"Overall: **{'PASS' if ok else 'FAIL'}**",
        "",
    ]
    text = "\n".join(header + lines) + "\n"
    print(text)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text, encoding="utf-8")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

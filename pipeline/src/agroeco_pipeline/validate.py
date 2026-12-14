"""Format checks for data packs and map packs: JSON Schema plus provenance tracing."""

from __future__ import annotations

import re
from typing import Any

from agroeco_pipeline.common import read_json, schemas_dir

# Top-level sections that describe the pack itself rather than data values.
EXEMPT_TOP = {"format", "format_version", "pack_version", "region", "inputs", "sources", "review_flags"}
# Map pack: the same, plus the header fields that describe the file format and limits.
MAP_EXEMPT_TOP = EXEMPT_TOP | {"crs", "units", "encoding", "size_budget_bytes", "disclaimer"}


def _walk(node: Any, path: str, covered: bool, known: set[str], problems: list[str]) -> None:
    if isinstance(node, dict):
        prov = node.get("prov")
        if prov is not None:
            ids = prov.get("sources") if isinstance(prov, dict) else None
            if not ids:
                problems.append(f"{path}.prov has no sources")
            else:
                for sid in ids:
                    if sid not in known:
                        problems.append(f"{path}.prov cites unknown source {sid!r}")
            if not isinstance(prov, dict) or not prov.get("loc"):
                problems.append(f"{path}.prov has no locator")
            covered = True
        for key, value in node.items():
            if key == "prov":
                continue
            _walk(value, f"{path}.{key}", covered, known, problems)
    elif isinstance(node, list):
        for i, item in enumerate(node):
            _walk(item, f"{path}[{i}]", covered, known, problems)
    elif isinstance(node, (int, float)) and not isinstance(node, bool):
        if not covered:
            problems.append(f"{path} = {node} has no source (no prov on it or any parent)")


def provenance_problems(pack: dict[str, Any], exempt: set[str] = EXEMPT_TOP) -> list[str]:
    problems: list[str] = []
    sources = pack.get("sources") or []
    known = set()
    for s in sources:
        sid = s.get("id")
        known.add(sid)
        for field in ("title", "url", "license", "accessed"):
            if not s.get(field):
                problems.append(f"source {sid!r} lacks {field}")
    for key, value in pack.items():
        if key in exempt:
            continue
        _walk(value, key, False, known, problems)
    flag_ids = {f["id"] for f in pack.get("review_flags", [])}
    _check_flags(pack, flag_ids, problems)
    return problems


def _check_flags(node: Any, flag_ids: set[str], problems: list[str], path: str = "") -> None:
    if isinstance(node, dict):
        flag = node.get("review_flag")
        if flag is not None and flag not in flag_ids:
            problems.append(f"{path}.review_flag {flag!r} is not in review_flags")
        for k, v in node.items():
            _check_flags(v, flag_ids, problems, f"{path}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            _check_flags(v, flag_ids, problems, f"{path}[{i}]")


def schema_problems(pack: dict[str, Any], schema_file: str = "datapack.schema.json") -> list[str]:
    try:
        import jsonschema
    except ImportError:  # pragma: no cover - jsonschema is a declared dependency
        return ["jsonschema is not installed; run `pip install -e ./pipeline[dev]`"]
    schema = read_json(schemas_dir() / schema_file)
    validator = jsonschema.Draft202012Validator(schema)
    return [
        f"schema: {'/'.join(str(p) for p in err.absolute_path) or '<root>'}: {err.message}"
        for err in sorted(validator.iter_errors(pack), key=lambda e: list(map(str, e.absolute_path)))
    ]


# Broad plausibility bounds for picked budget values. They exist to catch a wrong
# workbook cell (for example a whole-farm total read as a per-acre value), not to
# judge whether a budget assumption is realistic.
PLAUSIBLE = {
    "benchmark_yield_bu_ac": (50.0, 400.0),
    "benchmark_price_usd_bu": (1.0, 20.0),
}

# Allowed difference, in $/acre, when the pack's revenue is reconciled with the
# budget's own "Total net farm-gate crop revenue" line.
RECONCILE_TOLERANCE_USD_AC = 0.01

# Owned-land cost lines (Advanced mode); the Basic-mode total must equal their sum.
OWNED_LAND_LINES = ("property_tax_usd_ac", "property_insurance_usd_ac", "upkeep_usd_ac")

# Allowed difference between the stored appreciation rate and the rate recomputed
# from the land value series (the stored rate is rounded to 6 decimals).
APPRECIATION_RATE_TOLERANCE = 1e-6


def _num(node: Any) -> float | None:
    if isinstance(node, dict) and isinstance(node.get("value"), (int, float)):
        return float(node["value"])
    return None


def _default_premium(pack: dict[str, Any]) -> float | None:
    """Premium ($/acre) of the crop insurance option the budget assumes is bought."""
    for option in pack.get("crop_insurance_options") or []:
        if option.get("default_purchased") is True:
            return _num(option.get("premium_usd_ac"))
    return None


def plausibility_problems(pack: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    premium = _default_premium(pack)
    for t in pack.get("tenure_options") or []:
        tid = t.get("id")
        for key, (lo, hi) in PLAUSIBLE.items():
            v = _num(t.get(key))
            if v is not None and not lo <= v <= hi:
                problems.append(f"tenure_options[{tid}].{key} = {v} is outside {lo}-{hi}; check the budget cell")
        y, p = _num(t.get("benchmark_yield_bu_ac")), _num(t.get("benchmark_price_usd_bu"))
        revenue = y * p if y is not None and p is not None else None
        for key, node in t.items():
            v = _num(node)
            if key.endswith("_usd_ac") and v is not None and revenue is not None and not 0 <= v <= revenue:
                problems.append(
                    f"tenure_options[{tid}].{key} = {v} is not between 0 and revenue per acre "
                    f"({revenue:.2f}); is it a whole-farm total? check the budget cell"
                )
        # The budget's bottom line is net sales revenue minus the crop insurance
        # premium. If the pack does not reproduce it, a cell is wrong or a deduction
        # is missing.
        total = _num(t.get("budget_total_net_revenue_usd_ac"))
        if total is not None and revenue is not None and premium is not None:
            expected = revenue - premium
            if abs(expected - total) > RECONCILE_TOLERANCE_USD_AC:
                problems.append(
                    f"tenure_options[{tid}]: yield x price - insurance premium = {expected:.2f} "
                    f"does not reconcile with the budget's total net revenue {total:.2f} $/acre"
                )
        problems.extend(owned_land_problems(t))
    for i, m in enumerate(pack.get("market_channels") or []):
        net, gross = _num(m.get("price_usd_bu")), _num(m.get("gross_price_usd_bu"))
        if m.get("price_basis") == "net_farm_gate" and net is not None and gross is not None and net > gross:
            problems.append(f"market_channels[{i}] net price {net} exceeds gross price {gross}")
    return problems


def owned_land_problems(tenure: dict[str, Any]) -> list[str]:
    """Checks for the owned-land cost lines and land appreciation of one tenure option.

    - The Basic total equals the sum of the three Advanced lines (+/- $0.01/A).
    - Option C (2026-11-09): property tax + property insurance equals the owned
      budget's "Property tax and insurance" (+/- $0.01/A), and insurance is not
      negative (property tax above the budget's line must fail, not go negative).
    - The appreciation rate equals the compound growth of the land value series.
    """
    problems: list[str] = []
    tid = tenure.get("id")
    tax, insurance, upkeep = (_num(tenure.get(k)) for k in OWNED_LAND_LINES)
    total = _num(tenure.get("owned_land_cost_usd_ac"))
    if total is not None:
        if None in (tax, insurance, upkeep):
            missing = [k for k in OWNED_LAND_LINES if _num(tenure.get(k)) is None]
            problems.append(f"tenure_options[{tid}]: owned_land_cost_usd_ac is set but {missing} are missing")
        elif abs(tax + insurance + upkeep - total) > RECONCILE_TOLERANCE_USD_AC:
            problems.append(
                f"tenure_options[{tid}]: owned_land_cost_usd_ac = {total:.2f} does not equal the sum of "
                f"property tax, property insurance and upkeep ({tax + insurance + upkeep:.2f})"
            )
    if insurance is not None and insurance < 0:
        problems.append(
            f"tenure_options[{tid}]: property_insurance_usd_ac = {insurance:.2f} is negative; property tax "
            "exceeds the budget's 'Property tax and insurance' line"
        )
    combined = _num(tenure.get("budget_property_tax_and_insurance_usd_ac"))
    if combined is not None and tax is not None and insurance is not None:
        if abs(tax + insurance - combined) > RECONCILE_TOLERANCE_USD_AC:
            problems.append(
                f"tenure_options[{tid}]: property tax + property insurance = {tax + insurance:.2f} does not "
                f"reconcile with the budget's 'Property tax and insurance' {combined:.2f} $/acre"
            )
    appreciation = tenure.get("land_appreciation")
    if isinstance(appreciation, dict):
        problems.extend(_appreciation_problems(tid, appreciation))
    return problems


def _appreciation_problems(tid: Any, appreciation: dict[str, Any]) -> list[str]:
    series = appreciation.get("series") or []
    points = [(s.get("year"), s.get("usd_ac")) for s in series if isinstance(s, dict)]
    years = [y for y, _ in points]
    if len(points) < 2 or any(not isinstance(y, int) for y in years) or years != sorted(set(years)):
        return [f"tenure_options[{tid}].land_appreciation.series needs 2+ distinct years in increasing order"]
    if any(not isinstance(v, (int, float)) or v <= 0 for _, v in points):
        return [f"tenure_options[{tid}].land_appreciation.series has a non-positive land value"]
    (y0, v0), (y1, v1) = points[0], points[-1]
    expected = (v1 / v0) ** (1 / (y1 - y0)) - 1
    rate = _num(appreciation.get("rate_per_yr"))
    if rate is None or abs(rate - expected) > APPRECIATION_RATE_TOLERANCE:
        return [
            f"tenure_options[{tid}].land_appreciation.rate_per_yr = {rate} does not match the series "
            f"compound growth {y0}-{y1} ({expected:.6f})"
        ]
    return []


def soil_unit_problems(pack: dict[str, Any]) -> list[str]:
    """Soil units: unique IDs and mukeys; at least one farmable; farmable units have a water profile."""
    problems: list[str] = []
    units = pack.get("soil_units") or []
    for key in ("id", "mukey"):
        seen: set[Any] = set()
        for u in units:
            if u.get(key) in seen:
                problems.append(f"soil_units: duplicate {key} {u.get(key)!r}")
            seen.add(u.get(key))
    if units and not any(u.get("farmable") is True for u in units):
        problems.append("soil_units: no farmable map unit")
    for u in units:
        taw = u.get("taw_mm_top_100cm")
        if u.get("farmable") is True and (not u.get("layers") or not isinstance(taw, (int, float))):
            problems.append(f"soil_units[{u.get('id')}]: farmable but has no layers or plant-available water")
    return problems


def validate_pack(pack: dict[str, Any], use_schema: bool = True) -> list[str]:
    problems = provenance_problems(pack)
    problems.extend(plausibility_problems(pack))
    problems.extend(soil_unit_problems(pack))
    if use_schema:
        problems.extend(schema_problems(pack))
    return problems


# --- Map packs (Increment 3) -------------------------------------------------

# Key prefixes that must never appear anywhere in a map pack (personal or identifying
# parcel data, or row IDs that could be joined back to the source layer).
MAP_FORBIDDEN_KEY_PREFIXES = ("OWN_", "FIDU_", "PHY_ADDR", "PARCEL_ID", "S_LEGAL", "ALT_KEY", "STATE_PAR",
                              "OBJECTID", "GLOBALID", "PARCELNO", "PIN")
# Strings that look like a parcel number (e.g. 12-34-56-0000-0000-0000) or a long numeric key.
PARCEL_ID_LIKE = re.compile(r"\d{2}-\d{2}-\d{2}-\d{3,}|(?<![A-Za-z0-9])\d{9,}(?![A-Za-z0-9])")
# Sections holding citation text (titles, licences, review notes) or checksums, not parcel data.
MAP_TEXT_SCAN_SKIP = {"sources", "review_flags", "inputs"}
MAP_PARCEL_ID = re.compile(r"^P\d{4,}$")


def map_privacy_problems(pack: dict[str, Any]) -> list[str]:
    """Forbidden field names anywhere; parcel-ID-like strings outside citation text."""
    from agroeco_pipeline.parcels import FORBIDDEN_FIELD_PREFIXES

    prefixes = tuple(dict.fromkeys((*FORBIDDEN_FIELD_PREFIXES, *MAP_FORBIDDEN_KEY_PREFIXES)))
    problems: list[str] = []

    def walk(node: Any, path: str, scan_text: bool) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if str(key).upper().startswith(prefixes):
                    problems.append(f"privacy: {path}.{key} is a forbidden field name")
                walk(value, f"{path}.{key}", scan_text and not (path == "" and key in MAP_TEXT_SCAN_SKIP))
        elif isinstance(node, list):
            for i, value in enumerate(node):
                walk(value, f"{path}[{i}]", scan_text)
        elif isinstance(node, str) and scan_text and PARCEL_ID_LIKE.search(node):
            problems.append(f"privacy: {path} contains a parcel-ID-like string")

    walk(pack, "", True)
    return problems


def map_parcel_problems(pack: dict[str, Any]) -> list[str]:
    """Every parcel is selectable under the pack's rules, numbered P0001... in order, with valid rings."""
    from agroeco_pipeline.mappack import decode_ring, encoded_bbox, ring_area2

    problems: list[str] = []
    rules = pack.get("eligibility_rules") or {}
    parcels = pack.get("parcels") or {}
    items = parcels.get("items") or []
    try:
        lo, hi = rules["agricultural_use_code_range"]
        min_acres = float(rules["min_selectable_acres"])
    except (KeyError, TypeError, ValueError):
        return ["eligibility_rules: agricultural_use_code_range and min_selectable_acres are required"]
    if parcels.get("count") != len(items):
        problems.append(f"parcels.count = {parcels.get('count')} but there are {len(items)} items")
    width = max(4, len(str(len(items))))

    def rings_ok(rings: Any, where: str) -> bool:
        if not isinstance(rings, list) or not rings:
            problems.append(f"{where}: no rings")
            return False
        for j, r in enumerate(rings):
            if not isinstance(r, list) or len(r) < 8 or len(r) % 2 or not all(isinstance(v, int) for v in r):
                problems.append(f"{where}.rings[{j}]: needs an even number (8 or more) of integers")
                return False
            if sum(r[2::2]) != 0 or sum(r[3::2]) != 0:
                problems.append(f"{where}.rings[{j}]: ring is not closed (deltas do not sum to zero)")
                return False
            if ring_area2(decode_ring(r)) == 0:
                problems.append(f"{where}.rings[{j}]: ring has zero area")
                return False
        return True

    for name, node in [("county_outline", pack.get("county_outline") or {}),
                       *((f"municipalities[{i}]", m) for i, m in enumerate(pack.get("municipalities") or []))]:
        if rings_ok(node.get("rings"), name) and node.get("bbox") != encoded_bbox(node["rings"]):
            problems.append(f"{name}.bbox does not match its rings")

    for i, item in enumerate(items):
        where = f"parcels.items[{i}]"
        expected_id = f"P{i + 1:0{width}d}"
        if item.get("id") != expected_id or not MAP_PARCEL_ID.match(str(item.get("id"))):
            problems.append(f"{where}.id = {item.get('id')!r}, expected {expected_id!r}")
        code = str(item.get("dor_uc", ""))
        if not code.isdigit() or not lo <= int(code) <= hi:
            problems.append(f"{where} ({item.get('id')}): land-use code {code!r} is not selectable")
        acres = item.get("acres")
        if not isinstance(acres, (int, float)) or acres < min_acres:
            problems.append(f"{where} ({item.get('id')}): {acres} acres is under the {min_acres:g}-acre minimum")
        if rings_ok(item.get("rings"), where) and item.get("bbox") != encoded_bbox(item["rings"]):
            problems.append(f"{where}.bbox does not match its rings")
    return problems


def map_size_problems(pack: dict[str, Any]) -> list[str]:
    from agroeco_pipeline.mappack import serialize

    budget = pack.get("size_budget_bytes")
    size = len(serialize(pack))
    if not isinstance(budget, int) or isinstance(budget, bool):
        return ["size_budget_bytes must be an integer"]
    if size > budget:
        return [f"map pack is {size:,} bytes, over the {budget:,}-byte budget (NF2)"]
    return []


def map_soil_problems(pack: dict[str, Any]) -> list[str]:
    """Soil shares (Increment 4a step 2): valid indexes, sorted, sums 100% +/- 1%, coverage threshold met."""
    from agroeco_pipeline.soilshare import SHARE_SUM_TOLERANCE_PCT

    soils = pack.get("soils")
    if not isinstance(soils, dict):
        return ["soils: missing (map-unit list and coverage threshold)"]
    problems: list[str] = []
    map_units = soils.get("map_units") or []
    mukeys = [m.get("mukey") for m in map_units if isinstance(m, dict)]
    if len(set(mukeys)) != len(mukeys):
        problems.append("soils.map_units has duplicate mukeys")
    min_cov = soils.get("min_coverage_pct")
    if not isinstance(min_cov, (int, float)) or isinstance(min_cov, bool):
        problems.append("soils.min_coverage_pct must be a number")
        min_cov = 0.0
    used: set[int] = set()
    for i, item in enumerate((pack.get("parcels") or {}).get("items") or []):
        where = f"parcels.items[{i}] ({item.get('id')})"
        cov = item.get("coverage_pct")
        if not isinstance(cov, (int, float)) or isinstance(cov, bool) or not min_cov <= cov <= 100:
            problems.append(f"{where}: soil coverage {cov}% is outside {min_cov:g}-100%")
        shares = item.get("soils")
        if not isinstance(shares, list) or not shares:
            problems.append(f"{where}: no soil shares")
            continue
        pcts = []
        for s in shares:
            mu, pct = (s.get("mu"), s.get("pct")) if isinstance(s, dict) else (None, None)
            if not isinstance(mu, int) or isinstance(mu, bool) or not 0 <= mu < len(map_units):
                problems.append(f"{where}: soil share points at map unit {mu!r}, not in soils.map_units")
            else:
                used.add(mu)
            if not isinstance(pct, (int, float)) or isinstance(pct, bool) or not 0 < pct <= 100:
                problems.append(f"{where}: soil share {pct!r} is not in (0, 100]")
            else:
                pcts.append(pct)
        if pcts != sorted(pcts, reverse=True):
            problems.append(f"{where}: soil shares are not sorted largest first")
        if abs(sum(pcts) - 100) > SHARE_SUM_TOLERANCE_PCT:
            problems.append(f"{where}: soil shares sum to {sum(pcts):.1f}%, not 100% +/- {SHARE_SUM_TOLERANCE_PCT:g}")
    unused = [map_units[i].get("mukey") for i in range(len(map_units)) if i not in used]
    if unused:
        problems.append(f"soils.map_units lists units no parcel uses: {unused[:10]}")
    return problems


def cross_pack_problems(data_pack: dict[str, Any], map_pack: dict[str, Any]) -> list[str]:
    """The map pack's map units are soil units of the data pack for the same region."""
    problems: list[str] = []
    if (data_pack.get("region") or {}).get("id") != (map_pack.get("region") or {}).get("id"):
        problems.append("data pack and map pack are for different regions")
    known = {str(u.get("mukey")) for u in data_pack.get("soil_units") or []}
    map_units = (map_pack.get("soils") or {}).get("map_units") or []
    missing = [f"{m.get('musym')} (mukey {m.get('mukey')})" for m in map_units if str(m.get("mukey")) not in known]
    if missing:
        problems.append(f"map units in the map pack but not in the data pack's soil_units (rebuild the data pack "
                        f"after fetching soils): {missing[:10]}")
    return problems


def farmable_summary(data_pack: dict[str, Any], map_pack: dict[str, Any]) -> dict[str, Any]:
    """Selectable parcels by farmable soil (rule A): how many have none, with their IDs (first 50)."""
    farmable = {str(u.get("mukey")) for u in data_pack.get("soil_units") or [] if u.get("farmable") is True}
    units = [str(m.get("mukey")) for m in (map_pack.get("soils") or {}).get("map_units") or []]
    none = [item.get("id") for item in (map_pack.get("parcels") or {}).get("items") or []
            if not any(0 <= s.get("mu", -1) < len(units) and units[s["mu"]] in farmable
                       for s in item.get("soils") or [])]
    return {"parcels_without_farmable_soil": len(none), "ids": none[:50]}


def validate_map_pack(pack: dict[str, Any], use_schema: bool = True) -> list[str]:
    """All map-pack checks: provenance, privacy, parcels and rings, soil shares, size, schema."""
    problems = provenance_problems(pack, MAP_EXEMPT_TOP)
    problems.extend(map_privacy_problems(pack))
    problems.extend(map_parcel_problems(pack))
    problems.extend(map_soil_problems(pack))
    problems.extend(map_size_problems(pack))
    if use_schema:
        problems.extend(schema_problems(pack, "mappack.schema.json"))
    return problems

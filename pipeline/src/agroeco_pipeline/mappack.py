"""County map pack (Increment 3, step 2): selectable parcels, city limits and county outline.

Builds ``data/packs/<region>-map-v<version>.json`` from the committed map extracts
(``parcel_shapes.json``, ``city_limits.json``, ``county_outline.json``,
``soil_polygons.json``). The build
is offline and deterministic (byte-identical output for the same inputs).

Project-owner decisions:
- 2026-11-16: real parcel boundaries, anonymized (IDs P0001...; no owner, address,
  legal description, parcel ID, alternate key or object ID); interim eligibility
  from DOR land-use codes (review item ``parcel-eligibility-interim``).
- 2026-12-01: simplification tolerance 5 m; the pack holds only the selectable
  parcels, with the county outline and the city limits as background.
- 2026-12-09 (Increment 4a step 2, D2): each parcel also carries its SSURGO soil
  map-unit shares (``coverage_pct``, ``soils``), indexing the pack-level
  ``soils.map_units`` list (see soilshare.py).
- 2026-12-10 (Increment 4a step 3, D6): ``format_version`` 2, because the game
  loader now requires the soil shares; it rejects version 1 packs.

Geometry is in the region's map CRS (EPSG:3086, metres). Each ring is simplified
(Douglas-Peucker), rounded to whole metres and delta-encoded as
``[x0, y0, dx1, dy1, dx2, dy2, ...]``; the last point repeats the first, so the
deltas of a ring sum to zero. Outer boundaries are clockwise and holes
counter-clockwise (Esri ring order).
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import shapely

from agroeco_pipeline import mapmeasure, soilshare
from agroeco_pipeline.common import PipelineError, packs_dir, read_json, sha256_bytes, sources_dir
from agroeco_pipeline.mapdata import CITY_LIMITS_FILE, COUNTY_OUTLINE_FILE, PARCEL_SHAPES_FILE, map_cfg
from agroeco_pipeline.soilpoly import SOIL_POLYGONS_FILE, polygons_cfg

FORMAT = "agroeco-mappack"
FORMAT_VERSION = 2
INCLUDE_MODES = ("selectable_only",)
ELIGIBILITY_BASIS = "interim_land_use"
REVIEW_FLAG = "parcel-eligibility-interim"
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")
ENCODING = (
    "Coordinates in whole metres in the pack CRS. Each ring is [x0, y0, dx1, dy1, dx2, dy2, ...]: the first "
    "point, then the difference from the previous point. The last point repeats the first, so a ring's "
    "deltas sum to zero. Outer boundaries are clockwise, holes counter-clockwise."
)
SIMPLIFICATION = (
    "Per-ring Douglas-Peucker simplification (shapely 2.1.2, preserve_topology=False) at the stated "
    "tolerance; coordinates rounded to whole metres; consecutive duplicates removed; rings with fewer than "
    "4 points or zero area dropped."
)
ORDER = (
    "Parcels are numbered P0001... in reading order of their centroids (north to south, then west to east, "
    "whole metres), then by area. The numbers are not parcel IDs and cannot be joined to any parcel record."
)


def map_pack_path(region_id: str, pack_version: str) -> Path:
    """Default output path for a region's map pack."""
    return packs_dir() / f"{region_id}-map-v{pack_version}.json"


def pack_cfg(region: dict[str, Any]) -> dict[str, Any]:
    """The region's ``map.pack`` block, checked."""
    cfg = map_cfg(region, "pack")
    version = cfg.get("pack_version")
    if not isinstance(version, str) or not SEMVER.match(version):
        raise PipelineError(f"map.pack.pack_version must look like 1.2.3, got {version!r}")
    tol = cfg.get("tolerance_m")
    if isinstance(tol, bool) or not isinstance(tol, (int, float)) or tol < 0:
        raise PipelineError(f"map.pack.tolerance_m must be a number of metres >= 0, got {tol!r}")
    if cfg.get("include") not in INCLUDE_MODES:
        raise PipelineError(f"map.pack.include must be one of {list(INCLUDE_MODES)}, got {cfg.get('include')!r}")
    if not isinstance(cfg.get("disclaimer"), str) or not cfg["disclaimer"].strip():
        raise PipelineError("map.pack.disclaimer must be a non-empty string")
    return cfg


def serialize(pack: dict[str, Any]) -> bytes:
    """Compact, sorted JSON with a trailing newline (the bytes written and size-checked)."""
    return (json.dumps(pack, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")


def decode_ring(flat: list[int]) -> list[tuple[int, int]]:
    """Points of a delta-encoded ring."""
    x, y = flat[0], flat[1]
    pts = [(x, y)]
    for i in range(2, len(flat) - 1, 2):
        x += flat[i]
        y += flat[i + 1]
        pts.append((x, y))
    return pts


def ring_area2(pts: list[tuple[int, int]]) -> int:
    """Twice the signed area of a closed ring (shoelace; negative = clockwise)."""
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:], strict=False))


def encode(rings: list[list[list[int]]], tolerance_m: float) -> tuple[list[list[int]], int]:
    """Simplify, round and delta-encode rings, dropping degenerate ones; return (rings, dropped)."""
    enc, dropped = mapmeasure.encode_rings(rings, tolerance_m)
    kept = [r for r in enc if ring_area2(decode_ring(r)) != 0]
    return kept, dropped + len(enc) - len(kept)


def encoded_bbox(rings: list[list[int]]) -> list[int]:
    pts = [p for r in rings for p in decode_ring(r)]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return [min(xs), min(ys), max(xs), max(ys)]


def _read_extract(extracted: Path, name: str) -> tuple[dict[str, Any], bytes]:
    path = extracted / name
    if not path.exists():
        raise PipelineError(
            f"missing map extract {path}: run the 'Fetch sources' workflow with only = map "
            f"(or `agroeco-pipeline fetch --region <region> --only city_limits county_outline parcel_shapes`)"
        )
    raw = path.read_bytes()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise PipelineError(f"invalid JSON in {path}: {exc}") from exc
    return data, raw


def _prov(source: str, extract: dict[str, Any], method: str) -> dict[str, Any]:
    return {"sources": [source], "loc": f"{extract['layer']} where {extract['where']}", "method": method}


def _rules(cfg: dict[str, Any]) -> tuple[int, int, float]:
    try:
        lo, hi = (int(v) for v in cfg["agricultural_use_code_range"])
        min_acres = float(cfg["min_selectable_acres"])
    except (KeyError, TypeError, ValueError) as exc:
        raise PipelineError(f"map config is missing or has a bad eligibility value: {exc}") from exc
    return lo, hi, min_acres


def eligibility(dor_uc: str, acres: float, in_city: bool, lo: int, hi: int, min_acres: float) -> str | None:
    """None when selectable under the interim rule, else the first reason it is not."""
    code = int(dor_uc) if dor_uc.isdigit() else None
    if code is None or not lo <= code <= hi:
        return "not_agricultural_use_code"
    if in_city:
        return "in_municipality"
    if acres < min_acres:
        return "under_min_acres"
    return None


def selectable_parcels(
    parcels: list[dict[str, Any]], cities: list[dict[str, Any]], cfg: dict[str, Any], tolerance_m: float
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Selectable parcels as pack items (numbered), and counts of the parcels left out by reason."""
    lo, hi, min_acres = _rules(cfg)
    city_geom = shapely.unary_union([mapmeasure._geom(c["rings"]) for c in cities]) if cities else None
    excluded: dict[str, int] = {}
    keyed: list[tuple[tuple[Any, ...], dict[str, Any]]] = []
    for p in parcels:
        geom = mapmeasure._geom(p["rings"])
        if p.get("land_sqft"):
            acres = p["land_sqft"] / mapmeasure.SQFT_PER_ACRE
        else:
            acres = geom.area / mapmeasure.SQM_PER_ACRE
        in_city = bool(city_geom is not None and not geom.is_empty and city_geom.contains(geom.representative_point()))
        reason = eligibility(p["dor_uc"], acres, in_city, lo, hi, min_acres)
        if reason is None:
            rings, _ = encode(p["rings"], tolerance_m)
            if not rings:
                reason = "empty_after_simplification"
        if reason is not None:
            excluded[reason] = excluded.get(reason, 0) + 1
            continue
        c = geom.centroid
        key = (-round(c.y), round(c.x), round(geom.area), p["dor_uc"], rings)
        keyed.append((key, {"acres": round(acres, 2), "dor_uc": p["dor_uc"], "zoning": "unknown",
                            "bbox": encoded_bbox(rings), "rings": rings}))
    keyed.sort(key=lambda kv: kv[0])
    width = max(4, len(str(len(keyed))))
    items = [{"id": f"P{i:0{width}d}", **item} for i, (_, item) in enumerate(keyed, start=1)]
    return items, dict(sorted(excluded.items()))


def _read_soil_extract(extracted: Path) -> tuple[dict[str, Any], bytes]:
    path = extracted / SOIL_POLYGONS_FILE
    if not path.exists():
        raise PipelineError(
            f"missing soil map extract {path}: run the 'Fetch sources' workflow with only = soil polygons "
            f"(or `agroeco-pipeline fetch --region <region> --only soil_polygons`)"
        )
    return _read_extract(extracted, SOIL_POLYGONS_FILE)


def build_map_pack(region_id: str) -> dict[str, Any]:
    """Assemble the map pack dict (not yet validated or written)."""
    base = sources_dir()
    region = read_json(base / "regions" / f"{region_id}.json")
    cfg = map_cfg(region)
    pcfg = pack_cfg(region)
    scfg = polygons_cfg(region)
    tol = float(pcfg["tolerance_m"])
    lo, hi, min_acres = _rules(cfg)
    extracted = base / "extracted" / region_id
    shapes, shapes_raw = _read_extract(extracted, PARCEL_SHAPES_FILE)
    cities, cities_raw = _read_extract(extracted, CITY_LIMITS_FILE)
    county, county_raw = _read_extract(extracted, COUNTY_OUTLINE_FILE)
    soil, soil_raw = _read_soil_extract(extracted)
    expected_crs = f"EPSG:{cfg.get('crs_epsg')}"
    for name, extract in ((PARCEL_SHAPES_FILE, shapes), (CITY_LIMITS_FILE, cities), (COUNTY_OUTLINE_FILE, county),
                          (SOIL_POLYGONS_FILE, soil)):
        if extract.get("crs") != expected_crs:
            raise PipelineError(f"{name} is in {extract.get('crs')}, expected {expected_crs}; re-run that fetch step")
    if soil.get("source") != scfg["source"]:
        raise PipelineError(f"{SOIL_POLYGONS_FILE} cites {soil.get('source')!r}, region config "
                            f"soils.polygons.source is {scfg['source']!r}; re-run the soil_polygons fetch")

    registry = {s["id"]: s for s in read_json(base / "sources.json")["sources"]}
    cited = sorted({shapes["source"], cities["source"], county["source"], soil["source"]})
    unknown = [s for s in cited if s not in registry]
    if unknown:
        raise PipelineError(f"map extracts cite sources not in sources.json: {unknown}")
    review = read_json(base / "review" / "needs-expert-review.json")["items"]
    flags = [i for i in review if any(str(a).startswith("map pack") for a in i.get("affects") or [])]
    if REVIEW_FLAG not in {f["id"] for f in flags}:
        raise PipelineError(f"review register has no {REVIEW_FLAG!r} item affecting the map pack")

    method = f"{SIMPLIFICATION} Tolerance {tol:g} m."
    outline, outline_dropped = encode(county["rings"], tol)
    if not outline:
        raise PipelineError("county outline is empty after simplification")
    municipalities = []
    for c in cities["cities"]:
        rings, _ = encode(c["rings"], tol)
        if not rings:
            raise PipelineError(f"city limits for {c['name']} are empty after simplification")
        municipalities.append({"name": c["name"], "bbox": encoded_bbox(rings), "rings": rings,
                               "prov": _prov(cities["source"], cities, method)})

    items, excluded = selectable_parcels(shapes["parcels"], cities["cities"], cfg, tol)
    if not items:
        raise PipelineError("no selectable parcels: check map.agricultural_use_code_range and min_selectable_acres")
    map_units, per_item = soilshare.parcel_soils(items, soil)
    for item, extra in zip(items, per_item, strict=True):
        item.update(extra)
    min_cov = float(scfg.get("min_coverage_pct", 95))
    excluded_total = {**{f"at_fetch_{k}": v for k, v in (shapes.get("excluded") or {}).items()}, **excluded}
    return {
        "format": FORMAT,
        "format_version": FORMAT_VERSION,
        "pack_version": pcfg["pack_version"],
        "region": {"id": region["id"], "name": region["name"]},
        "inputs": {
            "parcel_shapes_sha256": sha256_bytes(shapes_raw),
            "city_limits_sha256": sha256_bytes(cities_raw),
            "county_outline_sha256": sha256_bytes(county_raw),
            "soil_polygons_sha256": sha256_bytes(soil_raw),
        },
        "crs": expected_crs,
        "units": "m",
        "encoding": ENCODING,
        "size_budget_bytes": int(cfg["size_budget_bytes"]),
        "disclaimer": pcfg["disclaimer"],
        "sources": [registry[s] for s in cited],
        "review_flags": flags,
        "county_outline": {"geoid": county["geoid"], "bbox": encoded_bbox(outline), "rings": outline,
                           "rings_dropped": outline_dropped, "prov": _prov(county["source"], county, method)},
        "municipalities": municipalities,
        "eligibility_rules": {
            "basis": ELIGIBILITY_BASIS,
            "include": pcfg["include"],
            "agricultural_use_code_range": [lo, hi],
            "min_selectable_acres": min_acres,
            "exclude_municipalities": True,
            "review_flag": REVIEW_FLAG,
            "prov": {
                "sources": sorted({shapes["source"], cities["source"]}),
                "loc": f"review register item {REVIEW_FLAG}; region config map.agricultural_use_code_range, "
                       "map.min_selectable_acres, map.city_limits",
                "method": "DOR_UC in range, LND_SQFOOT / 43,560 at least the minimum acres, representative "
                          "point outside every city limit (decision 2026-11-16)",
            },
        },
        "soils": soilshare.soils_block(soil, map_units, min_cov, soil["source"]),
        "parcels": {
            "count": len(items),
            "tolerance_m": tol,
            "order": ORDER,
            "parcels_in_extract": shapes.get("count", len(shapes["parcels"])),
            "excluded": excluded_total,
            "prov": {
                "sources": sorted({shapes["source"], soil["source"]}),
                "loc": f"{shapes['layer']} where {shapes['where']}; soil_polygons.json",
                "method": f"{method} Acres from LND_SQFOOT / 43,560. coverage_pct and soils: "
                          f"{soilshare.PACK_METHOD}",
            },
            "items": items,
        },
    }


def data_pack_path(region_id: str) -> Path:
    """The region's data pack (holds the soil units the map pack's map units refer to)."""
    region = read_json(sources_dir() / "regions" / f"{region_id}.json")
    return packs_dir() / f"{region_id}-v{region['pack_version']}.json"


def run_map_build(region_id: str, out: Path | None = None) -> Path:
    """Build, validate and write the map pack; return its path.

    When the region's data pack exists, every map unit in the map pack must also be
    one of its soil units (the data pack is built first by the fetch workflow).
    """
    from agroeco_pipeline.validate import cross_pack_problems, validate_map_pack

    pack = build_map_pack(region_id)
    problems = validate_map_pack(pack)
    data_path = data_pack_path(region_id)
    if data_path.exists():
        problems.extend(cross_pack_problems(read_json(data_path), pack))
    if problems:
        raise PipelineError("map pack failed validation:\n  " + "\n  ".join(problems[:50]))
    target = out or map_pack_path(region_id, pack["pack_version"])
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(serialize(pack))
    return target

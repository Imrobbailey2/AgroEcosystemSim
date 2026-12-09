"""SSURGO soil map-unit polygons for the county (Increment 4a, step 1).

Fetch step ``soil_polygons``. Downloads every map-unit polygon of the region's
soil survey area from USDA-NRCS Soil Data Access (table ``mupolygon``, WGS84
geography as WKT), keyset-paged by ``mupolygonkey`` because immediate queries
stop at 30 s and 10,000 records. Each polygon is projected to the region's map
CRS (EPSG:3086, metres) with pyproj, snapped to whole metres and made valid
(shapely ``set_precision``), and written in the same ring layout as the parcel
extract (outer boundaries clockwise, holes counter-clockwise). SSURGO is public
domain; the polygon keys are not written.

The step also writes ``soil_measurements.json``: extract size, polygon and
vertex counts, survey version, and the soil map-unit shares of every selectable
parcel in the committed map pack (coverage, parcels under the coverage
threshold, the shares for the Increment 3 spot-check rows 1-3 parcels and the
estimated map-pack growth). These numbers decide D2 and D3 of the Increment 4a
architecture before the pack format changes in step 4a.2.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import shapely

from agroeco_pipeline import mapmeasure, sda
from agroeco_pipeline.common import PipelineError, read_json, write_json, write_json_compact

SOIL_POLYGONS_FILE = "soil_polygons.json"
SOIL_MEASUREMENTS_FILE = "soil_measurements.json"
SOURCE_CRS = "EPSG:4326"
DEFAULT_PAGE_SIZE = 200
DEFAULT_MAX_POLYGONS = 100_000
# Architecture decision D3: commit the extract if it is 10 MB or less.
DEFAULT_COMMIT_MAX_BYTES = 10_000_000

Post = Callable[[str, bytes, dict[str, str]], bytes]
Record = Callable[[str, bytes, str], None]
# Takes an (N, 2) array of lon/lat (WGS84) and returns an (N, 2) array of x/y in the map CRS.
Project = Callable[[np.ndarray], np.ndarray]

FETCH_METHOD = (
    "SSURGO mupolygon geometry (WGS84, Soil Data Access) projected to the map CRS with pyproj "
    "(always_xy), snapped to a 1 m grid and made valid with shapely.set_precision; rings stored outer "
    "clockwise, holes counter-clockwise."
)
SHARES_METHOD = (
    "Each selectable parcel in the committed map pack (5 m simplified rings) is intersected with the soil "
    "polygons; coverage = soil-covered area / parcel area; each map unit's share = its area / the covered "
    "area, rounded to 0.1%."
)


def polygons_cfg(region: dict[str, Any]) -> dict[str, Any]:
    """The region's ``soils.polygons`` block, checked."""
    soils = region.get("soils")
    cfg = soils.get("polygons") if isinstance(soils, dict) else None
    if not isinstance(cfg, dict):
        raise PipelineError("region config has no soils.polygons block")
    if not isinstance(cfg.get("source"), str) or not cfg["source"]:
        raise PipelineError("soils.polygons.source must name a source in sources.json")
    for key in ("page_size", "max_polygons", "commit_max_bytes"):
        v = cfg.get(key)
        if v is not None and (isinstance(v, bool) or not isinstance(v, int) or v < 1):
            raise PipelineError(f"soils.polygons.{key} must be a positive integer, got {v!r}")
    cov = cfg.get("min_coverage_pct", 95)
    if isinstance(cov, bool) or not isinstance(cov, (int, float)) or not 0 < cov <= 100:
        raise PipelineError(f"soils.polygons.min_coverage_pct must be in (0, 100], got {cov!r}")
    return cfg


def default_projector(epsg: int) -> Project:
    """WGS84 lon/lat to the map CRS (pyproj, imported here so offline tests can inject a projector)."""
    try:
        from pyproj import Transformer
    except ImportError as exc:  # pragma: no cover - pyproj is a pinned dependency
        raise PipelineError("pyproj is required for the soil_polygons fetch step") from exc
    transformer = Transformer.from_crs(SOURCE_CRS, f"EPSG:{epsg}", always_xy=True)

    def project(coords: np.ndarray) -> np.ndarray:
        x, y = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack([x, y])

    return project


def _ring(coords: Any, clockwise: bool) -> list[list[int]]:
    pts = [[int(round(x)), int(round(y))] for x, y in coords]
    if shapely.LinearRing(pts).is_ccw == clockwise:
        pts.reverse()
    return pts


def rings_from_wkt(wkt: str, project: Project) -> list[list[list[int]]]:
    """Project a WGS84 polygon to whole-metre rings (outer clockwise, holes counter-clockwise)."""
    try:
        geom = shapely.from_wkt(wkt)
    except shapely.errors.GEOSException as exc:
        raise PipelineError(f"SDA returned unreadable polygon WKT: {wkt[:80]!r}") from exc
    if geom is None or geom.is_empty:
        return []
    geom = shapely.transform(geom, project)
    geom = shapely.set_precision(shapely.make_valid(geom), 1.0)
    rings: list[list[list[int]]] = []
    for part in shapely.get_parts(geom):
        if part.geom_type == "MultiPolygon":
            polys = list(part.geoms)
        elif part.geom_type == "Polygon":
            polys = [part]
        elif part.geom_type == "GeometryCollection":
            polys = [g for g in part.geoms if g.geom_type == "Polygon"]
        else:  # lines and points left over from slivers carry no area
            continue
        for poly in polys:
            if poly.is_empty or poly.area <= 0:
                continue
            rings.append(_ring(poly.exterior.coords, clockwise=True))
            rings.extend(_ring(h.coords, clockwise=False) for h in poly.interiors)
    return rings


def _mukey_order(mukey: str) -> tuple[int, str]:
    return (int(mukey), mukey) if mukey.isdigit() else (-1, mukey)


def _bbox(rings: list[list[list[int]]]) -> list[int]:
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return [min(xs), min(ys), max(xs), max(ys)]


def fetch_soil_polygons(region: dict[str, Any], out: Path, record: Record, post: Post,
                        project: Project | None = None) -> None:
    """Download, project and write the survey area's map-unit polygons, then the measurement report."""
    cfg = polygons_cfg(region)
    areasymbol = region["soils"]["areasymbol"]
    epsg = region.get("map", {}).get("crs_epsg")
    if isinstance(epsg, bool) or not isinstance(epsg, int):
        raise PipelineError("map.crs_epsg must be an integer EPSG code")
    _map_pack_path(region)  # fail before downloading if there is nothing to measure against
    project = project or default_projector(epsg)
    page_size = int(cfg.get("page_size") or DEFAULT_PAGE_SIZE)
    max_polygons = int(cfg.get("max_polygons") or DEFAULT_MAX_POLYGONS)

    raw, mapunits = sda.run_query(post, sda.area_mapunits_query(areasymbol))
    record(sda.SDA_URL, raw, f"map units in {areasymbol}")
    if not mapunits:
        raise PipelineError(f"Soil Data Access returned no map units for {areasymbol}")
    known = {str(m["mukey"]): m for m in mapunits}
    versions = sorted({str(m.get("saverest")) for m in mapunits})

    polygons: list[dict[str, Any]] = []
    after, page = 0, 0
    while True:
        page += 1
        sql = sda.mupolygon_page_query(areasymbol, after, page_size)
        try:
            raw, rows = sda.run_query(post, sql)
        except PipelineError as exc:
            raise PipelineError(f"mupolygon page {page} (mupolygonkey > {after}) failed: {exc}") from None
        record(sda.SDA_URL, raw, f"mupolygon page {page} (mupolygonkey > {after}, top {page_size})")
        for row in rows:
            try:
                key = int(row["mupolygonkey"])
            except (KeyError, TypeError, ValueError) as exc:
                raise PipelineError(f"mupolygon page {page}: row without a numeric mupolygonkey") from exc
            if key <= after:
                raise PipelineError(f"mupolygon page {page}: keys not increasing ({key} after {after})")
            after = key
            mukey = str(row.get("mukey"))
            if mukey not in known:
                raise PipelineError(f"mupolygon page {page}: mukey {mukey} is not a map unit of {areasymbol}")
            rings = rings_from_wkt(str(row.get("wkt") or ""), project)
            if rings:
                polygons.append({"mukey": mukey, "rings": rings})
        if len(polygons) > max_polygons:
            raise PipelineError(f"more than {max_polygons} soil polygons; raise soils.polygons.max_polygons")
        if len(rows) < page_size:
            break
    if not polygons:
        raise PipelineError(f"Soil Data Access returned no map-unit polygons for {areasymbol}")

    polygons.sort(key=lambda p: (_mukey_order(p["mukey"]), _bbox(p["rings"]), p["rings"]))
    used = sorted({p["mukey"] for p in polygons}, key=_mukey_order)
    write_json_compact(out / SOIL_POLYGONS_FILE, {
        "source": cfg["source"],
        "url": sda.SDA_URL,
        "areasymbol": areasymbol,
        "saverest": versions,
        "crs": f"EPSG:{epsg}",
        "method": FETCH_METHOD,
        "pages": page,
        "count": len(polygons),
        "map_units": [{k: known[m].get(k) for k in ("mukey", "musym", "muname")} for m in used],
        "polygons": polygons,
    })
    write_soil_measurements(region, out)


# --- measurement ------------------------------------------------------------------------------


def parcel_shares(geom: Any, tree: shapely.STRtree, soil_geoms: list[Any],
                  soil_mukeys: list[str]) -> tuple[float, list[tuple[str, float]]]:
    """(coverage %, [(mukey, share %)]) for one parcel; shares sorted by share, then mukey."""
    area = geom.area
    if area <= 0:
        return 0.0, []
    by_mu: dict[str, float] = {}
    for i in tree.query(geom, predicate="intersects"):
        a = geom.intersection(soil_geoms[i]).area
        if a > 0:
            by_mu[soil_mukeys[i]] = by_mu.get(soil_mukeys[i], 0.0) + a
    covered = sum(by_mu.values())
    if covered <= 0:
        return 0.0, []
    shares = [(mu, round(100 * a / covered, 1)) for mu, a in by_mu.items()]
    shares = [s for s in shares if s[1] > 0]
    shares.sort(key=lambda s: (-s[1], _mukey_order(s[0])))
    return round(min(100.0, 100 * covered / area), 1), shares


def _json_len(obj: Any) -> int:
    return len(json.dumps(obj, separators=(",", ":"), sort_keys=True).encode("utf-8"))


def measure(soil: dict[str, Any], pack: dict[str, Any], cfg: dict[str, Any], extract_bytes: int,
            pack_bytes: int, spot_ids: list[str] | None = None) -> dict[str, Any]:
    """Shares, coverage and size estimates for the selectable parcels of a map pack."""
    from agroeco_pipeline.mappack import decode_ring

    if soil.get("crs") != pack.get("crs"):
        raise PipelineError(f"soil polygons are in {soil.get('crs')}, map pack in {pack.get('crs')}")
    min_cov = float(cfg.get("min_coverage_pct", 95))
    commit_max = int(cfg.get("commit_max_bytes") or DEFAULT_COMMIT_MAX_BYTES)
    names = {m["mukey"]: m for m in soil["map_units"]}
    soil_geoms = [mapmeasure._geom(p["rings"]) for p in soil["polygons"]]
    soil_mukeys = [p["mukey"] for p in soil["polygons"]]
    tree = shapely.STRtree(soil_geoms)

    items = pack["parcels"]["items"]
    rows: list[dict[str, Any]] = []
    mu_index: dict[str, int] = {}
    mu_acres: dict[str, float] = {}
    for item in items:
        geom = mapmeasure._geom([decode_ring(r) for r in item["rings"]])
        coverage, shares = parcel_shares(geom, tree, soil_geoms, soil_mukeys)
        for mu, pct in shares:
            mu_index.setdefault(mu, len(mu_index))
            mu_acres[mu] = mu_acres.get(mu, 0.0) + item["acres"] * pct / 100
        rows.append({"id": item["id"], "acres": item["acres"], "coverage_pct": coverage, "shares": shares})

    order = sorted(mu_index, key=_mukey_order)
    idx = {mu: i for i, mu in enumerate(order)}
    added = _json_len([{"mukey": mu, "musym": names.get(mu, {}).get("musym")} for mu in order])
    added += len(',"map_units":')
    for r in rows:
        added += _json_len({"coverage_pct": r["coverage_pct"],
                            "soils": [{"mu": idx[mu], "pct": pct} for mu, pct in r["shares"]]}) - 1  # merged braces
    budget = int(pack.get("size_budget_bytes") or 0)

    under = [r for r in rows if r["coverage_pct"] < min_cov]
    units_per_parcel: dict[str, int] = {}
    for r in rows:
        k = str(len(r["shares"]))
        units_per_parcel[k] = units_per_parcel.get(k, 0) + 1
    sums = [sum(p for _, p in r["shares"]) for r in rows if r["shares"]]

    if spot_ids is None:
        by_acres = sorted(items, key=lambda it: (-it["acres"], it["id"]))
        spot_ids = [items[0]["id"], items[len(items) // 2]["id"], by_acres[0]["id"]]
    labels = ["row 1: P0001 (first parcel)", "row 2: middle of the list", "row 3: largest parcel"]
    by_id = {r["id"]: r for r in rows}
    spot = []
    for n, pid in enumerate(spot_ids):
        r = by_id.get(pid)
        if r is None:
            raise PipelineError(f"spot-check parcel {pid} is not in the map pack")
        spot.append({
            "check": labels[n] if n < len(labels) else f"parcel {pid}",
            "id": pid, "acres": r["acres"], "coverage_pct": r["coverage_pct"],
            "shares": [{"mukey": mu, "musym": names.get(mu, {}).get("musym"),
                        "muname": names.get(mu, {}).get("muname"), "pct": pct} for mu, pct in r["shares"]],
        })

    top = sorted(mu_acres.items(), key=lambda kv: (-kv[1], _mukey_order(kv[0])))
    vertices = sum(len(ring) for p in soil["polygons"] for ring in p["rings"])
    return {
        "method": f"{FETCH_METHOD} {SHARES_METHOD}",
        "areasymbol": soil.get("areasymbol"),
        "saverest": soil.get("saverest"),
        "source": soil.get("source"),
        "crs": soil.get("crs"),
        "extract": {
            "file": SOIL_POLYGONS_FILE,
            "bytes": extract_bytes,
            "commit_max_bytes": commit_max,
            "fits_commit_limit": extract_bytes <= commit_max,
            "pages": soil.get("pages"),
            "polygons": len(soil["polygons"]),
            "vertices": vertices,
            "map_units_in_survey_area": len(soil["map_units"]),
        },
        "parcels": {
            "map_pack_version": pack.get("pack_version"),
            "selectable": len(rows),
            "min_coverage_pct": min_cov,
            "under_min_coverage": len(under),
            "under_min_coverage_ids": [r["id"] for r in sorted(under, key=lambda r: r["coverage_pct"])][:50],
            "no_soil_data": sum(1 for r in rows if not r["shares"]),
            "map_units_per_parcel": dict(sorted(units_per_parcel.items(), key=lambda kv: int(kv[0]))),
            "share_sum_pct_min": min(sums) if sums else None,
            "share_sum_pct_max": max(sums) if sums else None,
        },
        "map_units_on_selectable_parcels": {
            "count": len(order),
            "by_selectable_acres": [
                {"mukey": mu, "musym": names.get(mu, {}).get("musym"), "muname": names.get(mu, {}).get("muname"),
                 "acres": round(a, 1)} for mu, a in top
            ],
        },
        "map_pack_estimate": {
            "current_bytes": pack_bytes,
            "added_bytes": added,
            "estimated_bytes": pack_bytes + added,
            "size_budget_bytes": budget,
            "fits_budget": bool(budget) and pack_bytes + added <= budget,
            "encoding": "per parcel coverage_pct and soils [{mu: index into map_units, pct}], "
                        "pack-level map_units [{mukey, musym}]",
        },
        "spot_check": spot,
    }


def _map_pack_path(region: dict[str, Any]) -> Path:
    """The committed county map pack the shares are measured against (must exist)."""
    from agroeco_pipeline.mappack import map_pack_path, pack_cfg

    path = map_pack_path(region["id"], pack_cfg(region)["pack_version"])
    if not path.exists():
        raise PipelineError(f"no committed map pack at {path} to measure soil shares against; "
                            "build it first (`agroeco-pipeline build --region <region> --map`)")
    return path


def write_soil_measurements(region: dict[str, Any], out: Path) -> dict[str, Any]:
    """Measure the soil extract against the committed map pack and write soil_measurements.json."""
    cfg = polygons_cfg(region)
    extract_path = out / SOIL_POLYGONS_FILE
    soil = read_json(extract_path)
    pack_path = _map_pack_path(region)
    pack_raw = pack_path.read_bytes()
    pack = json.loads(pack_raw)
    report = measure(soil, pack, cfg, extract_path.stat().st_size, len(pack_raw), cfg.get("spot_check_parcels"))
    report["map_pack"] = pack_path.name
    write_json(out / SOIL_MEASUREMENTS_FILE, report)
    return report

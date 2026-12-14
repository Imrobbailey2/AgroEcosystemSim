"""Soil map-unit shares per selectable parcel (Increment 4a, step 2).

The map-pack build intersects each selectable parcel (its stored, 5 m simplified
rings) with the committed SSURGO map-unit polygons (``soil_polygons.json``) and
stores only the shares: per parcel ``coverage_pct`` and ``soils`` as
``[{"mu": <index into soils.map_units>, "pct": 61.4}, ...]``, largest share first.
No soil geometry goes into the pack (decision D2). The method is the one measured
in step 4a.1 (``soilpoly.parcel_shares``), so the pack reproduces those numbers.
"""

from __future__ import annotations

from typing import Any

import shapely

from agroeco_pipeline import mapmeasure
from agroeco_pipeline.common import PipelineError
from agroeco_pipeline.soilpoly import SHARES_METHOD, _mukey_order, parcel_shares

PACK_METHOD = (
    "Each parcel's stored rings are intersected with the SSURGO map-unit polygons (EPSG:3086, 1 m); "
    "coverage_pct = soil-covered area / parcel area; each map unit's pct = its area / the covered area, "
    "rounded to 0.1%; soils sorted by pct (largest first), then mukey; mu indexes soils.map_units."
)
# Shares are rounded to 0.1%, so a parcel's shares can sum to a little under or over 100.
SHARE_SUM_TOLERANCE_PCT = 1.0


def parcel_soils(
    items: list[dict[str, Any]], soil: dict[str, Any]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(map_units, per-item {coverage_pct, soils}) for pack items, in item order.

    ``map_units`` lists every map unit found on any item as ``{mukey, musym}``,
    sorted by mukey; ``soils[].mu`` indexes it.
    """
    from agroeco_pipeline.mappack import decode_ring

    polygons = soil.get("polygons") or []
    if not polygons:
        raise PipelineError("soil_polygons.json has no polygons")
    names = {str(m["mukey"]): m for m in soil.get("map_units") or []}
    geoms = [mapmeasure._geom(p["rings"]) for p in polygons]
    mukeys = [str(p["mukey"]) for p in polygons]
    unknown = sorted(set(mukeys) - set(names), key=_mukey_order)
    if unknown:
        raise PipelineError(f"soil_polygons.json has polygons for map units it does not list: {unknown[:10]}")
    tree = shapely.STRtree(geoms)

    raw: list[tuple[float, list[tuple[str, float]]]] = []
    for item in items:
        geom = mapmeasure._geom([decode_ring(r) for r in item["rings"]])
        raw.append(parcel_shares(geom, tree, geoms, mukeys))
    used = sorted({mu for _, shares in raw for mu, _ in shares}, key=_mukey_order)
    index = {mu: i for i, mu in enumerate(used)}
    map_units = [{"mukey": mu, "musym": str(names[mu].get("musym"))} for mu in used]
    per_item = [
        {"coverage_pct": coverage, "soils": [{"mu": index[mu], "pct": pct} for mu, pct in shares]}
        for coverage, shares in raw
    ]
    return map_units, per_item


def soils_block(soil: dict[str, Any], map_units: list[dict[str, Any]], min_coverage_pct: float,
                source: str) -> dict[str, Any]:
    """Pack-level ``soils`` block: the map-unit list, the coverage threshold and provenance."""
    versions = soil.get("saverest") or []
    version = ", ".join(str(v) for v in versions) if isinstance(versions, list) else str(versions)
    return {
        "areasymbol": soil.get("areasymbol"),
        "survey_version": version,
        "min_coverage_pct": min_coverage_pct,
        "map_units": map_units,
        "prov": {
            "sources": [source],
            "loc": f"soil_polygons.json (SSURGO mupolygon, areasymbol {soil.get('areasymbol')}, "
                   f"saverest {version})",
            "method": f"{PACK_METHOD} Measured in step 4a.1 with the same method: {SHARES_METHOD}",
        },
    }

"""Turn SSURGO map units, components and horizons into game soil units.

Since Increment 4a step 2 the data pack holds a soil unit for every map unit in
the survey area (decision D5), each with a ``farmable`` flag (rule A, 2026-12-09:
only the units listed in ``soils.non_farmable`` are not farmable).
"""

from __future__ import annotations

import re
from typing import Any

from agroeco_pipeline.common import PipelineError, opt_float


def _dominant(components: list[dict[str, Any]], mukey: str) -> dict[str, Any]:
    comps = [c for c in components if str(c["mukey"]) == mukey]
    if not comps:
        raise PipelineError(f"no components for mukey {mukey}")
    return sorted(comps, key=lambda c: (-(opt_float(c["comppct_r"]) or 0), str(c["cokey"])))[0]


def build_layers(horizons: list[dict[str, Any]], cokey: str, max_depth_cm: float) -> list[dict[str, Any]]:
    layers = []
    for h in sorted(
        (h for h in horizons if str(h["cokey"]) == cokey),
        key=lambda h: opt_float(h["hzdept_r"]) or 0,
    ):
        top = opt_float(h["hzdept_r"])
        bottom = opt_float(h["hzdepb_r"])
        if top is None or bottom is None or top >= max_depth_cm:
            continue
        fc = opt_float(h["wthirdbar_r"])
        wp = opt_float(h["wfifteenbar_r"])
        if fc is None or wp is None:
            raise PipelineError(
                f"horizon {h['chkey']} lacks water retention (wthirdbar_r/wfifteenbar_r)"
            )
        layers.append(
            {
                "chkey": str(h["chkey"]),
                "name": h.get("hzname") or "",
                "top_cm": top,
                "bottom_cm": min(bottom, max_depth_cm),
                "theta_fc": round(fc / 100, 4),
                "theta_wp": round(wp / 100, 4),
                "awc_cm_cm": opt_float(h["awc_r"]),
                "sand_pct": opt_float(h["sandtotal_r"]),
                "silt_pct": opt_float(h["silttotal_r"]),
                "clay_pct": opt_float(h["claytotal_r"]),
                "om_pct": opt_float(h["om_r"]),
                "bulk_density_g_cm3": opt_float(h["dbthirdbar_r"]),
                "ksat_um_s": opt_float(h["ksat_r"]),
                "ph_h2o": opt_float(h["ph1to1h2o_r"]),
                "cec_meq_100g": opt_float(h["cec7_r"]),
            }
        )
    if not layers:
        raise PipelineError(f"no usable horizons for component {cokey}")
    return layers


def total_available_water_mm(layers: list[dict[str, Any]], depth_cm: float) -> float:
    """Plant-available water (FC - WP) in mm over the top `depth_cm`."""
    total = 0.0
    for layer in layers:
        top, bottom = layer["top_cm"], min(layer["bottom_cm"], depth_cm)
        if bottom > top:
            total += (layer["theta_fc"] - layer["theta_wp"]) * (bottom - top) * 10
    return round(total, 1)


def _component_info(comp: dict[str, Any]) -> dict[str, Any]:
    return {
        "cokey": str(comp["cokey"]),
        "name": comp["compname"],
        "pct": opt_float(comp["comppct_r"]),
        "hydrologic_group": comp.get("hydgrp"),
        "drainage_class": comp.get("drainagecl"),
        "taxonomic_class": comp.get("taxclname"),
    }


def _mukey_order(mukey: str) -> tuple[int, str]:
    return (int(mukey), mukey) if mukey.isdigit() else (-1, mukey)


def unit_id(areasymbol: str, musym: str) -> str:
    """Stable soil-unit ID from the survey area and map-unit symbol, e.g. ``fl121-13``."""
    slug = re.sub(r"[^a-z0-9]+", "-", f"{areasymbol}-{musym}".lower()).strip("-")
    if not slug:
        raise PipelineError(f"cannot make a soil-unit ID from {areasymbol!r} / {musym!r}")
    return slug


def non_farmable_mukeys(mapunits: list[dict[str, Any]], rules: list[dict[str, str]]) -> set[str]:
    """Mukeys of the configured non-farmable map units (farmable rule A, 2026-12-09).

    Each rule names a map-unit symbol and its exact name, so a symbol reused for a
    different unit in a later survey version fails instead of silently changing.
    """
    out: set[str] = set()
    for rule in rules:
        musym, muname = str(rule.get("musym") or ""), str(rule.get("muname") or "")
        matches = [m for m in mapunits if str(m["musym"]) == musym]
        if len(matches) != 1:
            raise PipelineError(f"soils.non_farmable: expected 1 map unit with symbol {musym!r}, found {len(matches)}")
        if matches[0]["muname"] != muname:
            raise PipelineError(
                f"soils.non_farmable: map unit {musym!r} is {matches[0]['muname']!r}, not {muname!r}; "
                "check the survey version and update the region config"
            )
        out.add(str(matches[0]["mukey"]))
    return out


def _profile(
    components: list[dict[str, Any]], horizons: list[dict[str, Any]], mukey: str, max_depth_cm: float
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """(component, layers) of the largest component with usable horizons, or (None, [])."""
    comps = sorted((c for c in components if str(c["mukey"]) == mukey),
                   key=lambda c: (-(opt_float(c["comppct_r"]) or 0), str(c["cokey"])))
    for comp in comps:
        try:
            return comp, build_layers(horizons, str(comp["cokey"]), max_depth_cm)
        except PipelineError:
            continue
    return None, []


def build_soil_units(
    mapunits: list[dict[str, Any]],
    components: list[dict[str, Any]],
    horizons: list[dict[str, Any]],
    max_depth_cm: float,
    source_id: str,
    areasymbol: str,
    non_farmable: list[dict[str, str]] | None = None,
) -> list[dict[str, Any]]:
    """One soil unit per SSURGO map unit, sorted by mukey.

    Layers come from the dominant component; if it has no usable horizons (no water
    retention data), from the largest component that has them, recorded as
    ``profile_component``. Non-farmable units (water, pits) may have no layers.
    A farmable unit without any usable horizons is an error, listed for every such
    unit at once.
    """
    if not mapunits:
        raise PipelineError(f"no map units for {areasymbol}")
    blocked = non_farmable_mukeys(mapunits, non_farmable or [])
    units, ids, missing = [], set(), []
    for mu in sorted(mapunits, key=lambda m: _mukey_order(str(m["mukey"]))):
        mukey = str(mu["mukey"])
        uid = unit_id(areasymbol, str(mu["musym"]))
        if uid in ids:
            raise PipelineError(f"two map units in {areasymbol} share the symbol {mu['musym']!r}")
        ids.add(uid)
        dominant = _dominant(components, mukey)
        farmable = mukey not in blocked
        profile, layers = _profile(components, horizons, mukey, max_depth_cm)
        if profile is None and farmable:
            missing.append(f"{mu['musym']} {mu['muname']} (mukey {mukey})")
            continue
        unit: dict[str, Any] = {
            "id": uid,
            "mukey": mukey,
            "musym": str(mu["musym"]),
            "muname": mu["muname"],
            "survey_version": str(mu.get("saverest") or ""),
            "farmable": farmable,
            "dominant_component": _component_info(dominant),
            "layers": layers,
            "taw_mm_top_100cm": total_available_water_mm(layers, 100) if layers else None,
            "prov": {
                "sources": [source_id],
                "loc": f"areasymbol={areasymbol}; mukey={mukey}; cokey={dominant['cokey']}",
            },
        }
        if profile is not None and str(profile["cokey"]) != str(dominant["cokey"]):
            unit["profile_component"] = _component_info(profile)
            unit["prov"]["loc"] += f"; layers from cokey={profile['cokey']}"
        if not farmable:
            unit["prov"]["method"] = "non-farmable: soils.non_farmable in the region config (farmable rule A)"
        units.append(unit)
    if missing:
        raise PipelineError("farmable map units with no usable horizons (water retention data): "
                            + "; ".join(missing))
    return units

"""SSURGO soil polygon fetch and soil-share measurement (Increment 4a step 1), offline."""

from __future__ import annotations

import copy
import json
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely

sys.path.insert(0, str(Path(__file__).parent))

from agroeco_pipeline import fetch, sda, soilpoly  # noqa: E402
from agroeco_pipeline.common import PIPELINE_DIR, PipelineError, read_json  # noqa: E402
from agroeco_pipeline.mappack import encode, serialize  # noqa: E402
from fixtures import make_sources_tree  # noqa: E402

REGION = read_json(PIPELINE_DIR / "sources" / "regions" / "suwannee.json")
REGISTRY = {s["id"]: s for s in read_json(PIPELINE_DIR / "sources" / "sources.json")["sources"]}
DEG = 100_000.0  # synthetic projection: 1 degree = 100 km, so 0.001 degree = 100 m


def flat_projector(coords: np.ndarray) -> np.ndarray:
    """Stand-in for pyproj in offline tests: lon/lat degrees to metres on a flat grid."""
    return coords * DEG


def box_wkt(x0: float, y0: float, x1: float, y1: float, hole: tuple[float, ...] | None = None) -> str:
    """WGS84-style WKT box in metres of the flat projector (counter-clockwise, as SQL Server geography)."""
    def ring(a: float, b: float, c: float, d: float) -> str:
        pts = [(a, b), (c, b), (c, d), (a, d), (a, b)]
        return "(" + ", ".join(f"{x / DEG:.7f} {y / DEG:.7f}" for x, y in pts) + ")"
    rings = [ring(x0, y0, x1, y1)] + ([ring(*hole)] if hole else [])
    return f"POLYGON ({', '.join(rings)})"


MAPUNITS = [
    {"areasymbol": "FL121", "saverest": "Sep 3 2026", "mukey": "200", "musym": "13", "muname": "Unit A"},
    {"areasymbol": "FL121", "saverest": "Sep 3 2026", "mukey": "100", "musym": "20", "muname": "Unit B"},
    {"areasymbol": "FL121", "saverest": "Sep 3 2026", "mukey": "300", "musym": "99", "muname": "Water"},
]
# (mupolygonkey, mukey, wkt). Parcel P0001 is the box 0-100 m x 0-100 m: Unit A covers x 0-60,
# Unit B x 60-90, nothing x 90-100 (90% coverage). P0002 (200-300 m) is all Unit B.
POLYS = [
    (11, "200", box_wkt(0, 0, 60, 100)),
    (12, "100", box_wkt(60, 0, 90, 100)),
    (15, "100", box_wkt(200, 0, 300, 100)),
    (17, "300", box_wkt(500, 500, 600, 600)),
    (20, "200", box_wkt(1000, 1000, 1100, 1100, hole=(1040, 1040, 1060, 1060))),
]


def table(rows: list[dict[str, Any]], cols: list[str]) -> bytes:
    return json.dumps({"Table": [cols, *[[str(r[c]) for c in cols] for r in rows]]}).encode()


def fake_sda(polys: list[tuple[int, str, str]] = POLYS, seen: list[str] | None = None) -> Any:
    def post(url: str, body: bytes, headers: dict[str, str]) -> bytes:
        sql = json.loads(body)["query"]
        if seen is not None:
            seen.append(sql)
        if "FROM mupolygon" not in sql:
            return table(MAPUNITS, ["areasymbol", "saverest", "mukey", "musym", "muname"])
        top = int(re.search(r"TOP (\d+)", sql).group(1))
        after = int(re.search(r"mupolygonkey > (\d+)", sql).group(1))
        page = [{"mupolygonkey": k, "mukey": m, "wkt": w} for k, m, w in sorted(polys) if k > after][:top]
        return table(page, ["mupolygonkey", "mukey", "wkt"]) if page else b'{"Table": []}'
    return post


def box_rings(x0: int, y0: int, x1: int, y1: int) -> list[list[list[int]]]:
    """Esri ring (clockwise) for a box."""
    return [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]]


def write_map_pack(packs: Path, region: dict[str, Any]) -> Path:
    items = []
    for i, (rings, acres) in enumerate(((box_rings(0, 0, 100, 100), 2.47), (box_rings(200, 0, 300, 100), 2.47)), 1):
        enc, _ = encode(rings, 0)
        items.append({"id": f"P{i:04d}", "acres": acres, "dor_uc": "052", "zoning": "unknown",
                      "bbox": [0, 0, 0, 0], "rings": enc})
    pack = {"format": "agroeco-mappack", "pack_version": region["map"]["pack"]["pack_version"],
            "crs": "EPSG:3086", "size_budget_bytes": 2_000_000, "parcels": {"count": len(items), "items": items}}
    path = packs / f"suwannee-map-v{pack['pack_version']}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(serialize(pack))
    return path


def small_pages(region: dict[str, Any], page_size: int = 2) -> dict[str, Any]:
    r = copy.deepcopy(region)
    r["soils"]["polygons"]["page_size"] = page_size
    return r


def test_region_soil_polygon_config_is_registered() -> None:
    cfg = soilpoly.polygons_cfg(REGION)
    assert cfg["source"] in REGISTRY
    assert REGISTRY[cfg["source"]]["url"] == sda.SDA_URL
    assert cfg["commit_max_bytes"] == 10_000_000 and cfg["min_coverage_pct"] == 95


def test_queries_reject_unsafe_values() -> None:
    with pytest.raises(PipelineError):
        sda.area_mapunits_query("FL121'; DROP TABLE mapunit; --")
    with pytest.raises(PipelineError):
        sda.mupolygon_page_query("FL121", 0, 0)
    with pytest.raises(PipelineError):
        sda.mupolygon_page_query("FL121", -1, 10)
    with pytest.raises(PipelineError):
        sda.mupolygon_page_query("FL121", 0, 10_001)
    q = sda.mupolygon_page_query("FL121", 42, 200)
    assert "TOP 200" in q and "mp.mupolygonkey > 42" in q and "l.areasymbol = 'FL121'" in q
    assert "ORDER BY mp.mupolygonkey" in q and "STAsText()" in q


def test_rings_are_whole_metres_outer_clockwise_holes_counter_clockwise() -> None:
    rings = soilpoly.rings_from_wkt(box_wkt(0.4, 0.4, 100.6, 50.2, hole=(10, 10, 20, 20)), flat_projector)
    assert len(rings) == 2
    outer, hole = rings
    assert all(isinstance(v, int) for p in outer for v in p)
    assert not shapely.LinearRing(outer).is_ccw and shapely.LinearRing(hole).is_ccw
    assert shapely.Polygon(outer, [hole]).area == pytest.approx(101 * 50 - 100, abs=60)
    assert soilpoly.rings_from_wkt("POLYGON EMPTY", flat_projector) == []


def test_bowtie_is_made_valid() -> None:
    wkt = "POLYGON ((0 0, 0.001 0.001, 0.001 0, 0 0.001, 0 0))"
    rings = soilpoly.rings_from_wkt(wkt, flat_projector)
    assert rings and all(shapely.Polygon(r).is_valid for r in rings)


def test_fetch_pages_writes_extract_and_measurements(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    packs = tmp_path / "packs"
    monkeypatch.setenv("AGROECO_PACKS_DIR", str(packs))
    write_map_pack(packs, REGION)
    seen: list[str] = []
    notes: list[str] = []
    soilpoly.fetch_soil_polygons(small_pages(REGION), tmp_path, lambda url, raw, note: notes.append(note),
                                 fake_sda(seen=seen), flat_projector)

    # 5 polygons, 2 per page: pages after 0, 12, 17 (the third returns 1 row, so paging stops).
    assert [re.search(r"mupolygonkey > (\d+)", q).group(1) for q in seen if "mupolygon" in q] == ["0", "12", "17"]
    assert notes[0] == "map units in FL121" and len(notes) == 4

    extract = read_json(tmp_path / soilpoly.SOIL_POLYGONS_FILE)
    assert extract["crs"] == "EPSG:3086" and extract["source"] == "ssurgo-fl121"
    assert extract["count"] == 5 and extract["pages"] == 3
    assert [p["mukey"] for p in extract["polygons"]] == ["100", "100", "200", "200", "300"]
    assert [m["mukey"] for m in extract["map_units"]] == ["100", "200", "300"]
    assert "mupolygonkey" not in (tmp_path / soilpoly.SOIL_POLYGONS_FILE).read_text()

    report = read_json(tmp_path / soilpoly.SOIL_MEASUREMENTS_FILE)
    assert report["extract"]["polygons"] == 5 and report["extract"]["fits_commit_limit"] is True
    assert report["parcels"]["selectable"] == 2
    assert report["parcels"]["under_min_coverage"] == 1
    assert report["parcels"]["under_min_coverage_ids"] == ["P0001"]
    assert report["parcels"]["map_units_per_parcel"] == {"1": 1, "2": 1}
    p1 = next(s for s in report["spot_check"] if s["id"] == "P0001")
    assert p1["coverage_pct"] == 90.0
    assert [(s["musym"], s["pct"]) for s in p1["shares"]] == [("13", 66.7), ("20", 33.3)]
    assert report["map_units_on_selectable_parcels"]["count"] == 2
    est = report["map_pack_estimate"]
    assert est["added_bytes"] > 0 and est["estimated_bytes"] == est["current_bytes"] + est["added_bytes"]
    assert est["fits_budget"] is True


def test_fetch_is_deterministic(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    packs = tmp_path / "packs"
    monkeypatch.setenv("AGROECO_PACKS_DIR", str(packs))
    write_map_pack(packs, REGION)
    out_a, out_b = tmp_path / "a", tmp_path / "b"
    for out, polys in ((out_a, POLYS), (out_b, list(reversed(POLYS)))):
        out.mkdir()
        soilpoly.fetch_soil_polygons(small_pages(REGION, 3), out, lambda *a: None, fake_sda(polys), flat_projector)
    for name in (soilpoly.SOIL_POLYGONS_FILE, soilpoly.SOIL_MEASUREMENTS_FILE):
        assert (out_a / name).read_bytes() == (out_b / name).read_bytes()


def use_tmp_map_pack(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGROECO_PACKS_DIR", str(tmp_path / "packs"))
    write_map_pack(tmp_path / "packs", REGION)


def test_unknown_map_unit_fails(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_tmp_map_pack(tmp_path, monkeypatch)
    polys = [*POLYS, (30, "999", box_wkt(0, 0, 10, 10))]
    with pytest.raises(PipelineError, match="mukey 999 is not a map unit"):
        soilpoly.fetch_soil_polygons(REGION, tmp_path, lambda *a: None, fake_sda(polys), flat_projector)
    assert not (tmp_path / soilpoly.SOIL_POLYGONS_FILE).exists()


def test_non_increasing_keys_fail(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_tmp_map_pack(tmp_path, monkeypatch)

    def post(url: str, body: bytes, headers: dict[str, str]) -> bytes:
        if "FROM mupolygon" not in json.loads(body)["query"]:
            return table(MAPUNITS, ["areasymbol", "saverest", "mukey", "musym", "muname"])
        rows = [{"mupolygonkey": 5, "mukey": "100", "wkt": box_wkt(0, 0, 1, 1)}] * 2
        return table(rows, ["mupolygonkey", "mukey", "wkt"])

    with pytest.raises(PipelineError, match="keys not increasing"):
        soilpoly.fetch_soil_polygons(REGION, tmp_path, lambda *a: None, post, flat_projector)


def test_too_many_polygons_fail(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_tmp_map_pack(tmp_path, monkeypatch)
    region = small_pages(REGION, 2)
    region["soils"]["polygons"]["max_polygons"] = 3
    with pytest.raises(PipelineError, match="more than 3 soil polygons"):
        soilpoly.fetch_soil_polygons(region, tmp_path, lambda *a: None, fake_sda(), flat_projector)


def test_missing_map_pack_fails_before_downloading(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGROECO_PACKS_DIR", str(tmp_path / "none"))
    seen: list[str] = []
    with pytest.raises(PipelineError, match="no committed map pack"):
        soilpoly.fetch_soil_polygons(REGION, tmp_path, lambda *a: None, fake_sda(seen=seen), flat_projector)
    assert seen == []


def test_run_fetch_dispatches_soil_polygons(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    base = make_sources_tree(tmp_path)
    monkeypatch.setenv("AGROECO_SOURCES_DIR", str(base))
    calls: list[str] = []

    def fake(region: dict[str, Any], out: Path, record: Any, post: Any, project: Any = None) -> None:
        calls.append(region["soils"]["areasymbol"])
        record(sda.SDA_URL, b"{}", "mupolygon page 1")

    monkeypatch.setattr(soilpoly, "fetch_soil_polygons", fake)
    out = fetch.run_fetch("suwannee", ["soil_polygons"])
    assert calls == ["FL121"]
    lock = read_json(out / "fetch-lock.json")
    assert "soil_polygons" in lock["fetched_at"] and "soils" in lock["fetched_at"]
    entries = [e for e in lock["downloads"] if e["step"] == "soil_polygons"]
    assert [(e["source"], e["note"]) for e in entries] == [("ssurgo-fl121", "mupolygon page 1")]


def test_default_projector_puts_live_oak_in_florida_albers() -> None:
    pytest.importorskip("pyproj")
    project = soilpoly.default_projector(3086)
    x, y = project(np.array([[-82.98, 30.29]]))[0]
    # EPSG:3086 (Florida GDL Albers): origin 24N 84W, false easting 400 km.
    assert 480_000 < x < 520_000 and 680_000 < y < 720_000

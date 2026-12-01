"""County map pack build and validation (Increment 3, step 2), offline with synthetic extracts."""

from __future__ import annotations

import copy
import json
import re
import shutil
from pathlib import Path
from typing import Any

import pytest

from agroeco_pipeline import mapmeasure, mappack
from agroeco_pipeline.cli import main
from agroeco_pipeline.common import PIPELINE_DIR, PipelineError, read_json, write_json_compact
from agroeco_pipeline.validate import map_parcel_problems, map_privacy_problems, map_size_problems, validate_map_pack

REGION = read_json(PIPELINE_DIR / "sources" / "regions" / "suwannee.json")
SQFT_PER_SQM = 10.7639104
LAYER = REGION["map"]["parcel_shapes"]["url"]


def square(x: int, y: int, size: int) -> list[list[int]]:
    """Clockwise square ring (Esri outer-boundary orientation), whole metres."""
    return [[x, y], [x, y + size], [x + size, y + size], [x + size, y], [x, y]]


def wiggly(x: int, y: int, size: int) -> list[list[int]]:
    """Clockwise square whose top edge has 1 m bumps (removed by a 5 m simplification)."""
    top = [[x + i, y + size + (i // 10) % 2] for i in range(0, size + 1, 10)]
    return [[x, y], *top, [x + size, y], [x, y]]


def shape(code: str, ring: list[list[int]]) -> dict[str, Any]:
    """A parcel as the fetch step writes it (land-use code, land area, rings; no identifiers)."""
    area_m2 = abs(mappack.ring_area2([(p[0], p[1]) for p in ring])) / 2
    return {"dor_uc": code, "land_sqft": round(area_m2 * SQFT_PER_SQM, 1), "rings": [ring]}


# 300 m squares are about 22 acres; 100 m squares about 2.5 acres (under the 10-acre minimum).
PARCELS = [
    shape("050", square(0, 2000, 300)),            # selectable, north-west
    shape("062", square(1000, 2000, 300)),         # selectable, north-east
    shape("056", wiggly(0, 0, 300)),               # selectable, south (simplified)
    shape("055", square(1000, 0, 300)),            # selectable, south-east
    shape("001", square(2000, 2000, 300)),         # residential: not agricultural
    shape("050", square(2000, 0, 100)),            # too small
    shape("050", square(5050, 5050, 300)),         # inside the city
    shape("", square(3000, 3000, 300)),            # no land-use code
]
CITY = {"name": "LIVE OAK", "rings": [square(5000, 5000, 1000)]}
COUNTY = square(-100, -100, 7000)


def make_tree(root: Path, parcels: list[dict[str, Any]] | None = None) -> Path:
    """Sources tree with the real region config, registry and review register plus synthetic map extracts."""
    base = root / "sources"
    shutil.copytree(PIPELINE_DIR / "sources" / "regions", base / "regions")
    shutil.copytree(PIPELINE_DIR / "sources" / "review", base / "review")
    shutil.copy(PIPELINE_DIR / "sources" / "sources.json", base / "sources.json")
    ex = base / "extracted" / "suwannee"
    parcels = PARCELS if parcels is None else parcels
    write_json_compact(ex / "parcel_shapes.json", {
        "source": "fgio-fl-statewide-parcels", "layer": LAYER, "where": "CO_NO = 71", "crs": "EPSG:3086",
        "max_allowable_offset_m": 1, "returned": len(parcels) + 1, "excluded": {"no_geometry": 1},
        "count": len(parcels), "parcels": parcels,
    })
    write_json_compact(ex / "city_limits.json", {
        "source": "census-tigerweb-places-2026", "layer": REGION["map"]["city_limits"]["url"],
        "where": "STATE = '12' AND BASENAME IN ('Live Oak')", "crs": "EPSG:3086", "cities": [CITY],
    })
    write_json_compact(ex / "county_outline.json", {
        "source": "census-tigerweb-counties-2026", "layer": REGION["map"]["county_outline"]["url"],
        "where": "GEOID = '12121'", "crs": "EPSG:3086", "geoid": "12121", "rings": [COUNTY],
    })
    return base


@pytest.fixture()
def tree(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    base = make_tree(tmp_path)
    monkeypatch.setenv("AGROECO_SOURCES_DIR", str(base))
    return base


def test_region_config_records_the_2026_12_01_decisions() -> None:
    cfg = REGION["map"]["pack"]
    assert cfg["tolerance_m"] == 5
    assert cfg["include"] == "selectable_only"
    assert mappack.pack_cfg(REGION) is cfg


def test_pack_holds_only_selectable_parcels_in_reading_order(tree: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    items = pack["parcels"]["items"]
    assert [i["id"] for i in items] == ["P0001", "P0002", "P0003", "P0004"]
    # North row first (west to east), then the south row.
    assert [i["dor_uc"] for i in items] == ["050", "062", "056", "055"]
    assert all(i["zoning"] == "unknown" and i["acres"] >= 10 for i in items)
    assert pack["parcels"]["count"] == 4
    assert pack["parcels"]["excluded"] == {
        "at_fetch_no_geometry": 1, "in_municipality": 1, "not_agricultural_use_code": 2, "under_min_acres": 1,
    }
    assert pack["eligibility_rules"]["include"] == "selectable_only"
    assert pack["eligibility_rules"]["review_flag"] == "parcel-eligibility-interim"
    assert [f["id"] for f in pack["review_flags"]] == ["parcel-eligibility-interim"]
    assert [m["name"] for m in pack["municipalities"]] == ["LIVE OAK"]
    assert validate_map_pack(pack) == []


def test_selection_matches_the_step_1_measurement(tree: Path) -> None:
    report = mapmeasure.measure(PARCELS, [CITY], [COUNTY], REGION["map"])
    pack = mappack.build_map_pack("suwannee")
    assert pack["parcels"]["count"] == report["counts"]["selectable_interim"]


def test_rings_are_simplified_at_5_m_and_delta_encoded(tree: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    assert pack["parcels"]["tolerance_m"] == 5
    wiggly_item = pack["parcels"]["items"][2]
    (ring,) = wiggly_item["rings"]
    pts = mappack.decode_ring(ring)
    assert len(pts) < len(wiggly(0, 0, 300))  # 1 m bumps removed
    assert pts[0] == pts[-1]
    assert sum(ring[2::2]) == 0 and sum(ring[3::2]) == 0
    assert mappack.ring_area2(pts) < 0  # clockwise outer boundary kept
    assert wiggly_item["bbox"] == mappack.encoded_bbox([ring])


def test_two_builds_are_byte_identical_and_do_not_depend_on_input_order(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AGROECO_SOURCES_DIR", str(make_tree(tmp_path / "a")))
    first = mappack.run_map_build("suwannee", tmp_path / "a.json").read_bytes()
    second = mappack.run_map_build("suwannee", tmp_path / "b.json").read_bytes()
    assert first == second
    monkeypatch.setenv("AGROECO_SOURCES_DIR", str(make_tree(tmp_path / "c", list(reversed(PARCELS)))))
    shuffled = json.loads(mappack.run_map_build("suwannee", tmp_path / "c.json").read_bytes())
    assert shuffled["parcels"]["items"] == json.loads(first)["parcels"]["items"]


def test_written_pack_is_compact_and_matches_serialize(tree: Path, tmp_path: Path) -> None:
    path = mappack.run_map_build("suwannee", tmp_path / "map.json")
    raw = path.read_bytes()
    assert raw.endswith(b"}\n") and b"\n" not in raw[:-1]  # one line, no indentation
    assert raw == mappack.serialize(json.loads(raw))


def test_pack_has_no_identifying_fields_or_parcel_ids(tree: Path, tmp_path: Path) -> None:
    text = mappack.run_map_build("suwannee", tmp_path / "map.json").read_text()
    for forbidden in ("OWN_", "PARCEL_ID", "PHY_ADDR", "ALT_KEY", "S_LEGAL", "OBJECTID", "land_sqft"):
        assert forbidden not in text
    pack = json.loads(text)
    assert all(re.fullmatch(r"P\d{4}", i["id"]) for i in pack["parcels"]["items"])
    assert set(pack["parcels"]["items"][0]) == {"id", "acres", "dor_uc", "zoning", "bbox", "rings"}


def test_privacy_scan_catches_forbidden_fields_and_parcel_id_strings(tree: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    assert map_privacy_problems(pack) == []
    leaked = copy.deepcopy(pack)
    leaked["parcels"]["items"][0]["OWN_NAME"] = "PRIVATE PERSON"
    leaked["parcels"]["items"][1]["objectid"] = 7
    leaked["parcels"]["items"][2]["zoning"] = "12-34-56-0000-0000-0010"
    leaked["municipalities"][0]["name"] = "1234567890"
    problems = map_privacy_problems(leaked)
    assert len(problems) == 4, problems
    assert validate_map_pack(leaked)


def test_blocked_parcels_and_bad_numbering_are_rejected(tree: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    bad = copy.deepcopy(pack)
    bad["parcels"]["items"][0]["dor_uc"] = "001"
    bad["parcels"]["items"][1]["acres"] = 2.5
    bad["parcels"]["items"][2]["id"] = "P0009"
    problems = map_parcel_problems(bad)
    assert any("land-use code '001'" in p for p in problems)
    assert any("under the 10-acre minimum" in p for p in problems)
    assert any("expected 'P0003'" in p for p in problems)


def test_open_or_flat_rings_and_wrong_bbox_are_rejected(tree: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    bad = copy.deepcopy(pack)
    bad["parcels"]["items"][0]["rings"][0][-1] += 1  # no longer closes
    bad["parcels"]["items"][1]["rings"] = [[0, 0, 10, 0, 10, 0, -20, 0]]  # zero area
    bad["parcels"]["items"][2]["bbox"] = [0, 0, 1, 1]
    problems = map_parcel_problems(bad)
    assert any("not closed" in p for p in problems)
    assert any("zero area" in p for p in problems)
    assert any("bbox does not match" in p for p in problems)


def test_size_budget_is_enforced(tree: Path, tmp_path: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    assert map_size_problems(pack) == []
    small = {**pack, "size_budget_bytes": 100}
    assert "over the 100-byte budget" in map_size_problems(small)[0]
    region = read_json(tree / "regions" / "suwannee.json")
    region["map"]["size_budget_bytes"] = 100
    (tree / "regions" / "suwannee.json").write_text(json.dumps(region))
    with pytest.raises(PipelineError, match="budget"):
        mappack.run_map_build("suwannee", tmp_path / "map.json")


def test_every_number_is_covered_by_provenance(tree: Path) -> None:
    pack = mappack.build_map_pack("suwannee")
    del pack["parcels"]["prov"]
    assert any("parcels.items[0]" in p and "has no source" in p for p in validate_map_pack(pack))


def test_missing_extract_names_the_fetch_step(tree: Path) -> None:
    (tree / "extracted" / "suwannee" / "city_limits.json").unlink()
    with pytest.raises(PipelineError, match="only = map"):
        mappack.build_map_pack("suwannee")


def test_extract_in_another_crs_fails(tree: Path) -> None:
    path = tree / "extracted" / "suwannee" / "county_outline.json"
    data = json.loads(path.read_text())
    data["crs"] = "EPSG:4326"
    path.write_text(json.dumps(data))
    with pytest.raises(PipelineError, match="EPSG:3086"):
        mappack.build_map_pack("suwannee")


def test_bad_pack_config_fails(tree: Path) -> None:
    region = copy.deepcopy(REGION)
    region["map"]["pack"]["include"] = "all"
    with pytest.raises(PipelineError, match="map.pack.include"):
        mappack.pack_cfg(region)


def test_encode_drops_slivers_that_collapse() -> None:
    sliver = [[0, 0], [0, 2], [400, 2], [400, 0], [0, 0]]  # 2 m wide: flat after 5 m simplification
    rings, dropped = mappack.encode([sliver, square(0, 100, 300)], 5)
    assert dropped == 1 and len(rings) == 1


def test_cli_build_map_check_and_validate(tree: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    out = tmp_path / "suwannee-map-v0.1.0.json"
    assert main(["build", "--region", "suwannee", "--map", "--out", str(out)]) == 0
    assert main(["build", "--region", "suwannee", "--map", "--out", str(out), "--check"]) == 0
    assert main(["validate", str(out)]) == 0
    pack = json.loads(out.read_text())
    pack["parcels"]["items"][0]["dor_uc"] = "001"
    out.write_bytes(mappack.serialize(pack))
    assert main(["build", "--region", "suwannee", "--map", "--out", str(out), "--check"]) == 1
    assert main(["validate", str(out)]) == 1
    err = capsys.readouterr().err
    assert "--map" in err and "not selectable" in err

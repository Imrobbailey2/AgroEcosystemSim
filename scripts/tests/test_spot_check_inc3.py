"""Tests for the Increment 3 spot-check script (rows 4 and 7)."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import spot_check_inc3 as sc  # noqa: E402


def square(x: int, y: int, size: int) -> list[int]:
    """Clockwise square ring, delta-encoded as in the map pack."""
    return [x, y, 0, size, size, 0, 0, -size, -size, 0]


def parcel(pid: str, x: int, y: int, size: int = 300, code: str = "050") -> dict[str, Any]:
    acres = round(size * size / sc.mapmeasure.SQM_PER_ACRE, 2)
    return {"id": pid, "acres": acres, "dor_uc": code, "zoning": "unknown",
            "bbox": [x, y, x + size, y + size], "rings": [square(x, y, size)]}


def make_pack() -> dict[str, Any]:
    """A small clean pack: two 22-acre parcels west of a city, inside the county."""
    return {
        "format": "agroeco-mappack",
        "region": {"id": "suwannee", "name": "Suwannee County"},
        "disclaimer": "Parcel shapes are real but these are not real listings.",
        "encoding": "Coordinates in whole metres.",
        "sources": [{"id": "fgio-fl-statewide-parcels", "title": "2026 Florida Statewide Parcels"}],
        "county_outline": {"geoid": "12121", "bbox": [-100, -100, 6900, 6900], "rings": [square(-100, -100, 7000)]},
        "municipalities": [{"name": "LIVE OAK", "bbox": [5000, 5000, 6000, 6000], "rings": [square(5000, 5000, 1000)]}],
        "eligibility_rules": {"agricultural_use_code_range": [50, 69], "min_selectable_acres": 10.0},
        "parcels": {"count": 2, "items": [parcel("P0001", 0, 2000), parcel("P0002", 1000, 2000)]},
    }


def test_clean_pack_passes_both_rows() -> None:
    pack = make_pack()
    privacy = sc.check_privacy(pack, "{}")
    farmable = sc.check_farmable(pack)
    assert privacy.passed, privacy.failures
    assert farmable.passed, farmable.failures
    assert "P0001-P0002" in privacy.summary
    assert "22.24 acres" in farmable.summary and farmable.notes == []


@pytest.mark.parametrize(
    "mutate, expected",
    [
        (lambda p: p["parcels"]["items"][0].update(OWN_NAME="PRIVATE PERSON"), "forbidden field name"),
        (lambda p: p["parcels"]["items"][0].update(sale_price=100000), "'SALE'"),
        (lambda p: p["parcels"]["items"][1].update(notes="x"), "unexpected fields ['notes']"),
        (lambda p: p.update(disclaimer="Contact 1234 NE PINE ST for details."), "street address"),
        (lambda p: p["parcels"]["items"][0].update(zoning="12-34-56-0000-0000-0010"), "parcel-ID-like"),
        (lambda p: p["parcels"]["items"][1].update(id="P0007"), "expected 'P0002'"),
    ],
)
def test_privacy_leaks_are_caught(mutate: Any, expected: str) -> None:
    pack = make_pack()
    mutate(pack)
    result = sc.check_privacy(pack, "{}")
    assert not result.passed
    assert any(expected in f for f in result.failures), result.failures


def test_citation_and_review_sections_are_not_scanned() -> None:
    pack = make_pack()
    pack["sources"][0]["title"] = "Office at 100 SE MAIN ST"
    pack["review_flags"] = [{"id": "parcel-eligibility-interim", "owner": "project owner"}]
    assert sc.check_privacy(pack, "{}").passed


def test_search_terms_are_reported() -> None:
    pack = make_pack()
    raw = '{"name":"Smith John","x":123456789012}'
    result = sc.check_privacy(pack, raw, ["SMITH JOHN", "12-3456-7890-12", "NOT THERE"])
    assert any("'SMITH JOHN' was found" in f for f in result.failures)
    assert any("'12-3456-7890-12' was found" in f for f in result.failures)
    assert any("'NOT THERE' not found" in n for n in result.notes)


def test_small_parcel_fails_row_7() -> None:
    pack = make_pack()
    pack["parcels"]["items"][1] = parcel("P0002", 1000, 2000, size=100)  # about 2.5 acres
    result = sc.check_farmable(pack)
    assert any("under the 10-acre minimum" in f for f in result.failures)
    assert "P0002" in result.summary


def test_non_agricultural_code_fails_row_7() -> None:
    pack = make_pack()
    pack["parcels"]["items"][0]["dor_uc"] = "001"
    assert any("not agricultural" in f for f in sc.check_farmable(pack).failures)


def test_parcel_inside_city_fails_row_7() -> None:
    pack = make_pack()
    pack["parcels"]["items"][1] = parcel("P0002", 5300, 5300)
    result = sc.check_farmable(pack)
    assert any("P0002: interior point is inside the LIVE OAK city limit" in f for f in result.failures)


def test_edge_overlap_and_outside_county_are_notes_not_failures() -> None:
    pack = make_pack()
    pack["parcels"]["items"][1] = parcel("P0002", 4800, 5000)  # 100 m of 300 m inside the city: about 7.4 acres
    pack["county_outline"]["rings"] = [square(-100, -100, 5000)]  # P0002's interior point now outside the county
    result = sc.check_farmable(pack)
    assert result.passed, result.failures
    assert any("P0002 overlaps the LIVE OAK city limit by 7.4 acres" in n for n in result.notes)
    assert any("outside the simplified county outline" in n and "P0002" in n for n in result.notes)


def test_main_exit_codes(tmp_path: Path) -> None:
    good = tmp_path / "good.json"
    good.write_text(json.dumps(make_pack()))
    assert sc.main(["--pack", str(good)]) == 0
    bad_pack = copy.deepcopy(make_pack())
    bad_pack["parcels"]["items"][0]["OWN_NAME"] = "X"
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps(bad_pack))
    assert sc.main(["--pack", str(bad)]) == 1
    assert sc.main(["--pack", str(tmp_path / "missing.json")]) == 2


@pytest.mark.skipif(not sc.DEFAULT_PACK.exists(), reason="no committed map pack")
def test_committed_map_pack_passes_rows_4_and_7(capsys: pytest.CaptureFixture[str]) -> None:
    pack, raw = sc.load_pack(sc.DEFAULT_PACK)
    privacy = sc.check_privacy(pack, raw)
    farmable = sc.check_farmable(pack)
    # Print the report outside pytest's output capture so the CI log carries the row 4 and 7 evidence.
    with capsys.disabled():
        print("\n" + sc.report([privacy, farmable]))
    assert privacy.passed, privacy.failures[:20]
    assert farmable.passed, farmable.failures[:20]

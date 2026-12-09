"""Fetch steps with fake transports (no network)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))

from agroeco_pipeline import fetch  # noqa: E402
from agroeco_pipeline.common import PIPELINE_DIR, PipelineError, read_csv, read_json  # noqa: E402
from fixtures import make_xlsx  # noqa: E402

REGION = read_json(PIPELINE_DIR / "sources" / "regions" / "suwannee.json")
REGISTRY = {s["id"]: s for s in read_json(PIPELINE_DIR / "sources" / "sources.json")["sources"]}
PREMIUM_ROW = ["Revenue Protection, 75%", 0.06, 12.2]


def test_fetch_budgets_writes_cell_references(tmp_path: Path) -> None:
    def fake_get(url: str) -> bytes:
        rows = [["Crop yield (units/acre)", 205], ["Average delivered gross price ($/unit)", 4.5], PREMIUM_ROW]
        if "Rented" in url:
            rows.append(["Land rental cost", 140])
        return make_xlsx(rows)

    lock = fetch.Lock()
    fetch.fetch_budgets(REGION, REGISTRY, tmp_path, lock, get=fake_get)
    rented = read_csv(tmp_path / "budget_rented.csv")
    rent = next(r for r in rented if r["label"] == "Land rental cost")
    assert json.loads(rent["values"]) == [["B4", 140.0]]
    premium = next(r for r in rented if r["label"] == "Revenue Protection, 75%")
    assert json.loads(premium["values"]) == [["B3", 0.06], ["C3", 12.2]]
    assert len(lock.entries) == 2 and all(len(e["sha256"]) == 64 for e in lock.entries)


def test_fetch_budgets_requires_rent_for_rented(tmp_path: Path) -> None:
    def fake_get(url: str) -> bytes:
        return make_xlsx([["Crop yield (units/acre)", 205], ["Average delivered gross price ($/unit)", 4.5],
                          PREMIUM_ROW])

    with pytest.raises(PipelineError, match="Land rental cost"):
        fetch.fetch_budgets(REGION, REGISTRY, tmp_path, fetch.Lock(), get=fake_get)


def test_fetch_budgets_requires_crop_insurance_premium(tmp_path: Path) -> None:
    """If a future budget changes the plan or coverage level, the fetch must stop."""
    def fake_get(url: str) -> bytes:
        return make_xlsx([["Crop yield (units/acre)", 205], ["Average delivered gross price ($/unit)", 4.5],
                          ["Revenue Protection, 80%", 0.08, 16.4], ["Land rental cost", 140]])

    with pytest.raises(PipelineError, match=r"Revenue Protection, 75%"):
        fetch.fetch_budgets(REGION, REGISTRY, tmp_path, fetch.Lock(), get=fake_get)


def test_configured_station_converts_feet_and_validates() -> None:
    loc = REGION["weather"]["station_location"]
    s = fetch.configured_station(loc)
    assert (s["latitude"], s["longitude"], s["elevation_m"]) == (30.305, -82.89876, 50.3)
    assert s["location_source"] == "fawn-station-locations"
    assert loc["source"] in REGISTRY
    with pytest.raises(PipelineError, match="latitude"):
        fetch.configured_station({k: v for k, v in loc.items() if k != "latitude"})
    with pytest.raises(PipelineError, match="elevation"):
        fetch.configured_station({k: v for k, v in loc.items() if k != "elevation_ft"})


def test_fetch_weather_uses_configured_location_without_metadata_file(tmp_path: Path) -> None:
    header = "Period,temp_air_2m_C,rh_2m_pct,rain_2m_mm,rfd_2m_wm2,wind_speed_10m_m/s\n"
    body = "".join(f"2010-06-01 {q // 4:02d}:{q % 4 * 15:02d}:00,25,70,0,300,2\n" for q in range(96))
    article = {"files": [{"name": "170_2010.csv", "download_url": "https://example.test/170_2010.csv"}]}

    def fake_get(url: str) -> bytes:
        return json.dumps(article).encode() if "api.figshare" in url else (header + body).encode()

    # Gets past the station lookup; fails later only because one day is not 3 complete years.
    with pytest.raises(PipelineError, match="need at least 3 complete years"):
        fetch.fetch_weather(REGION, tmp_path, fetch.Lock(), get=fake_get)


def _soils_post(mapunits: list[list[str]]) -> tuple[list[str], object]:
    """Fake SDA: the area's map units, one component each, two horizons per component."""
    queries: list[str] = []
    comp_cols = ["mukey", "cokey", "compname", "comppct_r", "majcompflag", "hydgrp", "drainagecl", "taxclname"]
    hz_cols = ["cokey", "chkey", "hzname", "hzdept_r", "hzdepb_r", "sandtotal_r", "silttotal_r", "claytotal_r",
               "om_r", "dbthirdbar_r", "wthirdbar_r", "wfifteenbar_r", "awc_r", "ksat_r", "ph1to1h2o_r", "cec7_r"]

    def fake_post(url: str, body: bytes, headers: dict[str, str]) -> bytes:
        sql = json.loads(body)["query"]
        queries.append(sql)
        if "FROM legend" in sql:
            table = [["areasymbol", "saverest", "mukey", "musym", "muname"], *mapunits]
        elif "FROM component" in sql:
            table = [comp_cols, *([m[2], f"{m[2]}0", m[4].split()[0], "90", "Yes", "A", "x", "x"] for m in mapunits)]
        else:
            water = {f"{m[2]}0" for m in mapunits if m[4] == "Water"}
            table = [hz_cols, *([f"{m[2]}0", f"{m[2]}{d}", "H", str(d), str(d + 100), "90", "5", "5", "1", "1.5",
                                 "10", "4", "0.06", "40", "5.5", "3"]
                                for m in mapunits if f"{m[2]}0" not in water for d in (0, 100))]
        return json.dumps({"Table": table}).encode()

    return queries, fake_post


AREA_UNITS = [
    ["FL121", "v", "1", "13", "Blanton-Alpin-Bonneau complex, 0 to 5 percent slopes"],
    ["FL121", "v", "2", "61", "Udorthents-Pits complex, 1 to 8 percent slopes"],
    ["FL121", "v", "3", "99", "Water"],
    ["FL121", "v", "4", "83", "Urban land"],
]


def test_fetch_soils_takes_every_map_unit_in_the_survey_area(tmp_path: Path) -> None:
    queries, post = _soils_post(AREA_UNITS)
    lock = fetch.Lock()
    fetch.fetch_soils(REGION, tmp_path, lock, post=post)
    assert "mu.muname IN" not in queries[0] and "'FL121'" in queries[0]
    assert "IN (1,2,3,4)" in queries[1]
    assert [m["musym"] for m in read_json(tmp_path / "sda_mapunits.json")] == ["13", "61", "99", "83"]
    assert [e["note"] for e in lock.entries] == ["mapunits", "components", "horizons"]


def test_fetch_soils_fails_when_a_non_farmable_unit_is_missing(tmp_path: Path) -> None:
    _, post = _soils_post(AREA_UNITS[:2])  # no Water (99) in the survey area
    with pytest.raises(PipelineError, match="symbol '99'"):
        fetch.fetch_soils(REGION, tmp_path, fetch.Lock(), post=post)
    assert not (tmp_path / "sda_mapunits.json").exists()


def test_fetch_soils_fails_on_empty_survey_area(tmp_path: Path) -> None:
    _, post = _soils_post([])
    with pytest.raises(PipelineError, match="no map units"):
        fetch.fetch_soils(REGION, tmp_path, fetch.Lock(), post=post)


def test_region_parcels_config_is_registered() -> None:
    cfg = REGION["parcels"]
    assert cfg["source"] in REGISTRY
    assert REGISTRY[cfg["source"]]["url"] == cfg["url"]
    assert cfg["county_no"] == 71 and cfg["use_codes"] == [51, 52, 53]


def test_fetch_parcels_writes_only_aggregates(tmp_path: Path) -> None:
    f = REGION["parcels"]["fields"]
    string_keys = {"use_code", "tax_authority"}
    meta = {"objectIdField": "OBJECTID",
            "fields": [{"name": n, "type": "esriFieldTypeString" if k in string_keys else "esriFieldTypeDouble"}
                       for k, n in f.items()]}
    rows = [{f["county"]: 71, f["use_code"]: "052", f["class_use_assessed"]: 250.0 * a, f["class_use_just"]: None,
             f["land_sqft"]: a * 43560.0, f["tax_authority"]: "1", f["year"]: 2026} for a in range(10, 30)]

    def fake_get(url: str) -> bytes:
        body = meta if url.endswith("?f=json") else {"features": [{"attributes": r} for r in rows]}
        return json.dumps(body).encode()

    lock = fetch.Lock()
    lock.step = "parcels"
    fetch.fetch_parcels(REGION, tmp_path, lock, get=fake_get)
    summary = read_json(tmp_path / "parcels_summary.json")
    assert summary["parcels_used"] == 20
    assert summary["classified_use_assessed_usd_ac"]["median"] == 250.0
    text = (tmp_path / "parcels_summary.json").read_text(encoding="utf-8")
    assert "OWN_" not in text and "PARCEL_ID" not in text
    assert [e["note"] for e in lock.entries] == ["layer metadata", "query page 1"]


def test_region_ers_config_is_registered() -> None:
    cfg = REGION["ers"]
    assert cfg["source"] in REGISTRY
    assert REGISTRY[cfg["source"]]["url"] == cfg["url"]
    assert set(cfg["items"]) == {"taxes_and_insurance", "general_farm_overhead"}


def test_fetch_ers_writes_selected_items(tmp_path: Path) -> None:
    cfg = REGION["ers"]
    header = '"Commodity","Category","Item","Units","Size","Region","Country","Year","Value","Survey base year"\n'
    rows = "".join(
        f'"Corn","Allocated overhead","{label}","{cfg["units"]}","No specific size","{cfg["region"]}",'
        f'"United States",2024,{value},"Base survey of 2021"\n'
        for label, value in (("Taxes and insurance", 18.5), ("General farm overhead", 22.25))
    )
    lock = fetch.Lock()
    lock.step = "ers"
    fetch.fetch_ers(REGION, tmp_path, lock, get=lambda url: (header + rows).encode())
    out = read_json(tmp_path / "ers_costs.json")
    assert out["latest_year"] == 2024
    assert out["items"]["general_farm_overhead"]["latest_value"] == 22.25
    assert [e["note"] for e in lock.entries] == ["commodity costs and returns CSV"]

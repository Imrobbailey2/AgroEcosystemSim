"""Synthetic inputs for offline tests (no network, no copyrighted files)."""

from __future__ import annotations

import io
import json
import math
import shutil
import zipfile
from datetime import date, timedelta
from pathlib import Path

from agroeco_pipeline.common import PIPELINE_DIR, write_csv, write_json
from agroeco_pipeline.weather import DAILY_FIELDS


def make_xlsx(rows: list[list[object]], sheet: str = "Budget") -> bytes:
    """Build a tiny .xlsx with shared strings for text and numbers inline."""
    strings: list[str] = []
    cells_xml = []
    for r, row in enumerate(rows, start=1):
        cs = []
        for c, value in enumerate(row):
            ref = f"{chr(65 + c)}{r}"
            if value is None:
                continue
            if isinstance(value, str):
                strings.append(value)
                cs.append(f'<c r="{ref}" t="s"><v>{len(strings) - 1}</v></c>')
            else:
                cs.append(f'<c r="{ref}"><v>{value}</v></c>')
        cells_xml.append(f'<row r="{r}">{"".join(cs)}</row>')
    m = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    r_ns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    pkg_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
    sheet_xml = f'<worksheet xmlns="{m}"><sheetData>{"".join(cells_xml)}</sheetData></worksheet>'
    sst = "".join(f"<si><t>{s.replace('&', '&amp;')}</t></si>" for s in strings)
    files = {
        "xl/workbook.xml": f'<workbook xmlns="{m}" xmlns:r="{r_ns}"><sheets>'
        f'<sheet name="{sheet}" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{pkg_ns}">'
        '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/sharedStrings.xml": f'<sst xmlns="{m}">{sst}</sst>',
        "xl/worksheets/sheet1.xml": sheet_xml,
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, text in files.items():
            zf.writestr(name, text)
    return buf.getvalue()


def daily_rows(years: list[int], rain_scale: dict[int, float]) -> list[dict[str, object]]:
    rows = []
    for y in years:
        d = date(y, 1, 1)
        while d.year == y:
            doy = d.timetuple().tm_yday
            season = math.sin(math.pi * (doy - 30) / 365)
            rows.append({
                "date": d.isoformat(), "doy": doy,
                "tmax_c": round(22 + 10 * season, 2), "tmin_c": round(10 + 9 * season, 2),
                "rhmax_pct": 95.0, "rhmin_pct": 50.0,
                "rain_mm": round(rain_scale[y] * (3.0 if doy % 4 == 0 else 0.0), 2),
                "solar_mj_m2": round(14 + 8 * season, 3), "wind2m_ms": 2.0,
                "et0_mm": round(2 + 3 * season, 3), "n_obs": 96,
            })
            d += timedelta(days=1)
    return rows


# Budget lines as (label, sheet, label_cell, occurrence, values). Same column layout
# as the real 2026 workbooks: per-unit values in C, per-acre values in D, a
# land-rent row holding the whole-farm total (D) before the per-acre value (E), and
# "Total net farm-gate crop revenue" appearing first on BudgetSummary (whole-farm
# total in D here, so picking without the configured sheet would be wrong) and then
# on Marketing (per-acre value in D).
# Revenue: 205 bu/A x $4.20 = $861.00/A; minus the $12.20/A premium = $848.80/A.
BUDGET_LINES: list[tuple[str, str, str, int, list[list[object]]]] = [
    ("Crop yield (units/acre)", "Marketing", "B10", 0, [["C10", 205.0]]),
    ("Average delivered gross price ($/unit)", "Marketing", "B11", 0, [["C11", 4.5]]),
    ("Drying fees", "Marketing", "B12", 0, [["C12", 0.12], ["D12", 24.6]]),
    ("Buying point hauling charges", "Marketing", "B13", 0, [["C13", 0.3], ["D13", 61.5]]),
    ("Hauling cost", "Marketing", "B14", 0, [["D14", 0.0]]),
    ("Net farm-gate crop sales revenue", "Marketing", "B15", 0, [["C15", 4.2], ["D15", 861.0]]),
    ("Revenue Protection, 75%", "Marketing", "B16", 0, [["C16", 0.06], ["D16", 12.2]]),
    ("Total net farm-gate crop revenue", "BudgetSummary", "B39", 0, [["D39", 118832.0]]),
    ("Total net farm-gate crop revenue", "Marketing", "B17", 1, [["C17", 4.14], ["D17", 848.8]]),
    ("Annual interest rate", "OperatingRates", "B22", 0, [["C22", 0.08]]),
]
RENT_LINE = ("Land rental cost", "FieldDetails", "B20", 0, [["D20", 19600.0], ["E20", 140.0]])
# Owned budget only. Same layout as the real workbook: whole-farm total in D
# ($1,400 on 140 acres), per-acre value in E ($10.00/A).
OWNED_LAND_LINE = ("Property tax and insurance", "FieldDetails", "B21", 0, [["D21", 1400.0], ["E21", 10.0]])

# Synthetic extracts with the values of the real 2026 fetches:
# $278.63/A x 14.4745 mills / 1,000 = $4.03/A property tax; ERS overhead $23.96/A.
PARCELS_SUMMARY = {
    "assessment_years": {"2026": 431},
    "classified_use_assessed_usd_ac": {"max": 1253.0, "median": 278.63, "min": 41.81, "p25": 235.0, "p75": 285.0},
    "county_no": 71,
    "parcels_used": 431,
    "source": "fgio-fl-statewide-parcels",
    "use_codes": [51, 52, 53],
}
ERS_COSTS = {
    "commodity": "Corn",
    "items": {
        "general_farm_overhead": {"item": "General farm overhead", "latest_value": 23.96, "latest_year": 2024,
                                  "units": "dollars per planted acre"},
        "taxes_and_insurance": {"item": "Taxes and insurance", "latest_value": 17.02, "latest_year": 2024,
                                "units": "dollars per planted acre"},
    },
    "latest_year": 2024,
    "region": "Southern Seaboard",
    "source": "usda-ers-ccr-corn",
    "units": "dollars per planted acre",
}


def _mu(mukey: str, musym: str, muname: str) -> dict[str, str]:
    return {"areasymbol": "FL121", "saverest": "Aug 1 2025", "mukey": mukey, "musym": musym, "muname": muname}


def _comp(mukey: str, cokey: str, name: str, pct: int, drainage: str = "Well drained") -> dict[str, object]:
    return {"mukey": mukey, "cokey": cokey, "compname": name, "comppct_r": pct, "majcompflag": "Yes",
            "hydgrp": "A", "drainagecl": drainage, "taxclname": "x"}


# The whole synthetic survey area: two soils plus the three non-farmable units named in
# the real region config (soils.non_farmable, rule A). Water and Urban land have no horizons.
SDA_MAPUNITS = [
    _mu("1001", "13", "Blanton-Alpin-Bonneau complex, 0 to 5 percent slopes"),
    _mu("1002", "11", "Bonneau-Blanton-Padlock complex, 0 to 5 percent slopes"),
    _mu("1061", "61", "Udorthents-Pits complex, 1 to 8 percent slopes"),
    _mu("1083", "83", "Urban land"),
    _mu("1099", "99", "Water"),
]
SDA_COMPONENTS = [
    _comp("1001", "11", "Blanton", 45, "Moderately well drained"),
    _comp("1001", "12", "Alpin", 30, "Excessively drained"),
    _comp("1002", "21", "Bonneau", 50),
    _comp("1061", "61", "Udorthents", 60),
    _comp("1083", "83", "Urban land", 96, ""),
    _comp("1099", "99", "Water", 100, ""),
]


def write_budget_csvs(
    ex: Path,
    lines: list[tuple[str, str, str, int, list[list[object]]]] | None = None,
    owned_lines: list[tuple[str, str, str, int, list[list[object]]]] | None = None,
) -> None:
    """Write budget_owned.csv and budget_rented.csv.

    Rented adds the land-rent row; owned adds ``owned_lines`` (default: the
    "Property tax and insurance" row).
    """
    lines = BUDGET_LINES if lines is None else lines
    owned_lines = [OWNED_LAND_LINE] if owned_lines is None else owned_lines
    for tenure in ("owned", "rented"):
        chosen = [*lines, RENT_LINE] if tenure == "rented" else [*lines, *owned_lines]
        rows = [{"label": lab, "sheet": sheet, "label_cell": cell, "occurrence": occ, "values": json.dumps(v)}
                for lab, sheet, cell, occ, v in chosen]
        write_csv(ex / f"budget_{tenure}.csv", rows, ["label", "sheet", "label_cell", "occurrence", "values"])


def make_sources_tree(root: Path) -> Path:
    """Copy the real committed sources and add synthetic extracts for 'suwannee'."""
    base = root / "sources"
    for sub in ("manual", "review", "regions"):
        shutil.copytree(PIPELINE_DIR / "sources" / sub, base / sub)
    shutil.copy(PIPELINE_DIR / "sources" / "sources.json", base / "sources.json")
    ex = base / "extracted" / "suwannee"
    ex.mkdir(parents=True)
    write_json(ex / "sda_mapunits.json", SDA_MAPUNITS)
    write_json(ex / "sda_components.json", SDA_COMPONENTS)
    hz = []
    for cokey, fc, wp in (("11", 8.0, 3.0), ("12", 6.0, 2.5), ("21", 14.0, 6.0), ("61", 10.0, 4.0)):
        for i, (top, bottom) in enumerate(((0, 30), (30, 100), (100, 203))):
            hz.append({"cokey": cokey, "chkey": f"{cokey}{i}", "hzname": f"H{i}", "hzdept_r": top,
                       "hzdepb_r": bottom, "sandtotal_r": 90, "silttotal_r": 5, "claytotal_r": 5,
                       "om_r": 1.0, "dbthirdbar_r": 1.5, "wthirdbar_r": fc, "wfifteenbar_r": wp,
                       "awc_r": 0.06, "ksat_r": 40, "ph1to1h2o_r": 5.5, "cec7_r": 3})
    write_json(ex / "sda_horizons.json", hz)
    write_budget_csvs(ex)
    write_json(ex / "parcels_summary.json", PARCELS_SUMMARY)
    write_json(ex / "ers_costs.json", ERS_COSTS)
    write_json(ex / "station.json", {"latitude": 30.3, "longitude": -82.9, "elevation_m": 50.0,
                                     "station_id": 170, "name": "Live Oak",
                                     "source": "fawn-gapfree-liveoak-170",
                                     "location_source": "fawn-station-locations",
                                     "location_loc": "Live Oak (Station ID 170)"})
    years = [2010, 2011, 2012, 2013, 2014]
    write_csv(ex / "weather_daily.csv",
              daily_rows(years, {2010: 1.0, 2011: 0.5, 2012: 1.5, 2013: 0.9, 2014: 1.2}), DAILY_FIELDS)
    write_json(ex / "fetch-lock.json", {"region": "suwannee", "fetched_at": {"soils": "test"}, "downloads": []})
    return base

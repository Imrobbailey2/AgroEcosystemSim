"""Tests for the Web Soil Survey AOI export (zipped shapefiles per parcel)."""

from __future__ import annotations

import io
import struct
import sys
import zipfile
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import export_aoi as ea  # noqa: E402

TODAY = date(2026, 12, 9)


def square(x: int, y: int, size: int) -> list[int]:
    """Clockwise square ring, delta-encoded as in the map pack."""
    return [x, y, 0, size, size, 0, 0, -size, -size, 0]


def hole(x: int, y: int, size: int) -> list[int]:
    """Counter-clockwise square ring (a hole), delta-encoded."""
    return [x, y, size, 0, 0, size, -size, 0, 0, -size]


def fake_project(coords: np.ndarray) -> np.ndarray:
    """Affine stand-in for pyproj: metres to degrees near Live Oak (keeps ring orientation)."""
    return np.column_stack([-83.0 + coords[:, 0] / 100000.0, 30.3 + coords[:, 1] / 100000.0])


def make_pack() -> dict[str, Any]:
    return {
        "format": "agroeco-mappack",
        "crs": "EPSG:3086",
        "parcels": {"count": 2, "items": [
            {"id": "P0001", "acres": 22.24, "rings": [square(0, 0, 300)]},
            {"id": "P0002", "acres": 98.5, "rings": [square(1000, 0, 700), hole(1100, 100, 100)]},
        ]},
    }


def measurements() -> dict[str, Any]:
    return {"spot_check": [
        {"id": "P0001", "shares": [
            {"mukey": "1023357", "musym": "43", "muname": "Blanton-Foxworth-Alpin complex", "pct": 70.7},
            {"mukey": "1023329", "musym": "14", "muname": "Blanton-Bonneau complex", "pct": 29.3}]},
        {"id": "P0009", "shares": [{"mukey": "1", "musym": "99", "muname": "Water", "pct": 100.0}]},
    ]}


def read_shp(data: bytes) -> tuple[int, tuple[float, ...], list[list[tuple[float, float]]]]:
    """Minimal reader for a one-record polygon .shp: (shape type, bbox, rings)."""
    assert struct.unpack(">i", data[0:4])[0] == 9994
    assert struct.unpack(">i", data[24:28])[0] * 2 == len(data)
    version, shape_type = struct.unpack("<ii", data[28:36])
    assert version == 1000
    bbox = struct.unpack("<4d", data[36:68])
    rec_no, content_words = struct.unpack(">ii", data[100:108])
    assert rec_no == 1 and 108 + content_words * 2 == len(data)
    rtype, *rbbox, nparts, npoints = struct.unpack("<i4dii", data[108:152])
    assert rtype == shape_type and tuple(rbbox) == bbox
    parts = list(struct.unpack(f"<{nparts}i", data[152:152 + 4 * nparts]))
    pts_at = 152 + 4 * nparts
    pts = [struct.unpack("<2d", data[pts_at + 16 * i:pts_at + 16 * i + 16]) for i in range(npoints)]
    bounds = parts + [npoints]
    return shape_type, bbox, [pts[bounds[i]:bounds[i + 1]] for i in range(nparts)]


def signed_area(ring: list[tuple[float, float]]) -> float:
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(ring, ring[1:], strict=False)) / 2


def unzip(path: Path) -> dict[str, bytes]:
    with zipfile.ZipFile(path) as zf:
        return {n: zf.read(n) for n in zf.namelist()}


def test_one_zip_per_parcel_with_all_sidecar_files(tmp_path: Path) -> None:
    written = ea.export(make_pack(), ["P0001", "P0002"], tmp_path, fake_project, today=TODAY)
    assert [p.name for p in written] == ["P0001.zip", "P0002.zip"]
    files = unzip(tmp_path / "P0002.zip")
    assert sorted(files) == ["P0002.cpg", "P0002.dbf", "P0002.prj", "P0002.shp", "P0002.shx"]
    assert b"WGS_1984" in files["P0002.prj"]
    assert files["P0002.cpg"] == b"UTF-8"


def test_shapefile_geometry_is_projected_closed_and_oriented(tmp_path: Path) -> None:
    ea.export(make_pack(), ["P0002"], tmp_path, fake_project, today=TODAY)
    shape_type, bbox, rings = read_shp(unzip(tmp_path / "P0002.zip")["P0002.shp"])
    assert shape_type == 5
    for got, want in zip(bbox, (-82.99, 30.3, -82.983, 30.307), strict=True):
        assert got == pytest.approx(want)
    assert len(rings) == 2
    for ring in rings:
        assert ring[0] == ring[-1] and len(ring) == 5
    assert signed_area(rings[0]) < 0  # outer ring clockwise
    assert signed_area(rings[1]) > 0  # hole counter-clockwise


def test_shx_points_at_the_record(tmp_path: Path) -> None:
    ea.export(make_pack(), ["P0001"], tmp_path, fake_project, today=TODAY)
    files = unzip(tmp_path / "P0001.zip")
    shx, shp = files["P0001.shx"], files["P0001.shp"]
    assert len(shx) == 108 and struct.unpack(">i", shx[24:28])[0] == 54
    assert shx[28:100] == shp[28:100]
    offset, words = struct.unpack(">ii", shx[100:108])
    assert offset == 50 and words == struct.unpack(">i", shp[104:108])[0]


def test_dbf_holds_only_parcel_id_and_acres(tmp_path: Path) -> None:
    ea.export(make_pack(), ["P0002"], tmp_path, fake_project, today=TODAY)
    dbf = unzip(tmp_path / "P0002.zip")["P0002.dbf"]
    nrec, header_len, record_len = struct.unpack("<IHH", dbf[4:12])
    assert (nrec, header_len, record_len) == (1, 97, 21)
    assert dbf[32:38] == b"PARCEL" and dbf[64:69] == b"ACRES"
    assert dbf[header_len:header_len + record_len] == b" P0002          98.50"
    assert dbf[-1:] == b"\x1a" and len(dbf) == header_len + record_len + 1


def test_output_is_byte_identical_across_runs(tmp_path: Path) -> None:
    a = ea.export(make_pack(), ["P0001"], tmp_path / "a", fake_project, today=TODAY)[0].read_bytes()
    b = ea.export(make_pack(), ["P0001"], tmp_path / "b", fake_project, today=TODAY)[0].read_bytes()
    assert a == b


def test_compare_csv_lists_pipeline_shares_for_exported_parcels(tmp_path: Path) -> None:
    written = ea.export(make_pack(), ["P0001", "P0002"], tmp_path, fake_project, measurements(), TODAY)
    assert written[-1].name == "compare.csv"
    lines = written[-1].read_text(encoding="utf-8").splitlines()
    assert lines[0] == "parcel,musym,muname,pipeline_pct,wss_pct,diff_points"
    assert lines[1:] == ["P0001,43,Blanton-Foxworth-Alpin complex,70.7,,", "P0001,14,Blanton-Bonneau complex,29.3,,"]


def test_duplicate_ids_are_written_once(tmp_path: Path) -> None:
    written = ea.export(make_pack(), ["P0001", "P0001"], tmp_path, fake_project, today=TODAY)
    assert [p.name for p in written] == ["P0001.zip"]


@pytest.mark.parametrize("ids", [["p0001"], ["P1"], ["../x"], ["P0001.zip"], []])
def test_malformed_or_missing_ids_are_rejected(tmp_path: Path, ids: list[str]) -> None:
    with pytest.raises(ValueError):
        ea.export(make_pack(), ids, tmp_path, fake_project)
    assert not any(tmp_path.iterdir())


def test_unknown_parcel_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="P9999"):
        ea.export(make_pack(), ["P0001", "P9999"], tmp_path, fake_project)


def test_too_many_parcels_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="at most"):
        ea.export(make_pack(), [f"P{n:04d}" for n in range(ea.MAX_PARCELS + 1)], tmp_path, fake_project)


def test_non_lonlat_projection_is_caught(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="longitude"):
        ea.export(make_pack(), ["P0001"], tmp_path, lambda c: c * 1000.0)


def test_main_reports_bad_pack(tmp_path: Path) -> None:
    assert ea.main(["P0001", "--pack", str(tmp_path / "missing.json"), "--out", str(tmp_path)]) == 2


def test_pyproj_projects_suwannee_into_florida() -> None:
    pytest.importorskip("pyproj")
    project = ea.default_projector("EPSG:3086")
    lon, lat = project(np.array([[520000.0, 700000.0]]))[0]  # roughly Suwannee County in Florida GDL Albers
    assert -84.5 < lon < -82.0 and 29.5 < lat < 31.0


def test_zip_reads_as_valid_archive(tmp_path: Path) -> None:
    path = ea.export(make_pack(), ["P0001"], tmp_path, fake_project, today=TODAY)[0]
    assert zipfile.ZipFile(io.BytesIO(path.read_bytes())).testzip() is None

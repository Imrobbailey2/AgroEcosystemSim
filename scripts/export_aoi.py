"""Export map-pack parcels as zipped shapefiles for a Web Soil Survey area of interest.

Increment 4a spot-check: Web Soil Survey (WSS) builds an area of interest (AOI)
from a zipped shapefile (Area of Interest tab, Import AOI, "Create AOI from
Zipped Shapefile"). This script writes one zip per parcel, so the Map Unit
Legend in WSS ("Percent of AOI") can be compared with the soil shares the
pipeline computed for the same parcel.

The parcel outline is the one in the committed map pack (5 m simplified,
EPSG:3086), which is exactly the geometry the pipeline intersected with the
soil map. It is projected to WGS84 longitude/latitude (EPSG:4326) with pyproj,
and the .prj file says so. Each zip holds .shp, .shx, .dbf, .prj and .cpg; the
only attributes are the made-up parcel ID and its acres (no owner, address or
real parcel number: the shapes are already public in the map pack).

If ``soil_measurements.json`` is present, ``compare.csv`` lists the pipeline's
shares for every exported parcel, ready to fill in with the WSS percentages.

Usage (from the repository root, with the pipeline installed)::

    python scripts/export_aoi.py --out aoi P0001 P2988 P2891

Exit code 0 on success, 2 when the pack cannot be read or a parcel ID is
unknown or malformed.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import struct
import sys
import zipfile
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np

from agroeco_pipeline.mappack import decode_ring

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PACK = REPO_ROOT / "data" / "packs" / "suwannee-map-v0.1.0.json"
DEFAULT_MEASUREMENTS = REPO_ROOT / "pipeline" / "sources" / "extracted" / "suwannee" / "soil_measurements.json"
PARCEL_ID = re.compile(r"^P\d{4,6}$")
MAX_PARCELS = 20
# ESRI WKT for WGS84 geographic coordinates (what WSS and most GIS tools expect in a .prj).
WGS84_PRJ = ('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],'
             'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]')
SHAPE_POLYGON = 5
ZIP_TIME = (2026, 1, 1, 0, 0, 0)  # fixed timestamp inside the zip, so the same input gives the same bytes

# Takes an (N, 2) array of x/y in the pack CRS and returns an (N, 2) array of lon/lat.
Project = Callable[[np.ndarray], np.ndarray]


def default_projector(src_crs: str) -> Project:
    """Pack CRS (EPSG:3086) to WGS84 lon/lat with pyproj (imported here so tests can inject a projector)."""
    from pyproj import Transformer

    transformer = Transformer.from_crs(src_crs, "EPSG:4326", always_xy=True)

    def project(coords: np.ndarray) -> np.ndarray:
        lon, lat = transformer.transform(coords[:, 0], coords[:, 1])
        return np.column_stack([lon, lat])

    return project


def parcel_rings(item: dict[str, Any], project: Project) -> list[list[tuple[float, float]]]:
    """The parcel's rings in lon/lat, outer rings clockwise and holes counter-clockwise (shapefile order)."""
    rings = []
    for flat in item["rings"]:
        pts = np.array(decode_ring(flat), dtype=float)
        lonlat = project(pts)
        ring = [(round(float(x), 8), round(float(y), 8)) for x, y in lonlat]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        rings.append(ring)
    return rings


def _bbox(rings: list[list[tuple[float, float]]]) -> tuple[float, float, float, float]:
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def _shp_header(file_words: int, bbox: tuple[float, float, float, float]) -> bytes:
    return (struct.pack(">i", 9994) + b"\x00" * 20 + struct.pack(">i", file_words)
            + struct.pack("<ii", 1000, SHAPE_POLYGON) + struct.pack("<4d", *bbox) + b"\x00" * 32)


def write_shp_shx(rings: list[list[tuple[float, float]]]) -> tuple[bytes, bytes]:
    """One polygon record (all rings as parts) as .shp and .shx bytes (ESRI Shapefile Technical Description)."""
    bbox = _bbox(rings)
    parts, offset = [], 0
    for r in rings:
        parts.append(offset)
        offset += len(r)
    content = struct.pack("<i4dii", SHAPE_POLYGON, *bbox, len(rings), offset)
    content += struct.pack(f"<{len(parts)}i", *parts)
    content += b"".join(struct.pack("<2d", x, y) for r in rings for x, y in r)
    record = struct.pack(">ii", 1, len(content) // 2) + content
    shp = _shp_header((100 + len(record)) // 2, bbox) + record
    shx = _shp_header((100 + 8) // 2, bbox) + struct.pack(">ii", 50, len(content) // 2)
    return shp, shx


def write_dbf(parcel_id: str, acres: float, today: date) -> bytes:
    """dBase III table with one record: PARCEL (C 8) and ACRES (N 12.2)."""
    fields = [(b"PARCEL", b"C", 8, 0), (b"ACRES", b"N", 12, 2)]
    record_len = 1 + sum(f[2] for f in fields)
    header_len = 32 + 32 * len(fields) + 1
    out = struct.pack("<BBBBIHH20x", 0x03, today.year - 1900, today.month, today.day, 1, header_len, record_len)
    for name, kind, length, decimals in fields:
        out += struct.pack("<11sc4xBB14x", name, kind, length, decimals)
    out += b"\x0d"
    out += b" " + parcel_id.encode("ascii").ljust(8) + f"{acres:12.2f}".encode("ascii")
    return out + b"\x1a"


def parcel_zip(item: dict[str, Any], project: Project, today: date) -> bytes:
    """Zipped shapefile (.shp, .shx, .dbf, .prj, .cpg) for one parcel."""
    pid = item["id"]
    rings = parcel_rings(item, project)
    check_lonlat(rings)
    shp, shx = write_shp_shx(rings)
    files = {f"{pid}.shp": shp, f"{pid}.shx": shx, f"{pid}.dbf": write_dbf(pid, float(item["acres"]), today),
             f"{pid}.prj": WGS84_PRJ.encode("ascii"), f"{pid}.cpg": b"UTF-8"}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, data in files.items():
            info = zipfile.ZipInfo(name, ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, data)
    return buf.getvalue()


def compare_rows(measurements: dict[str, Any], ids: list[str]) -> list[dict[str, Any]]:
    """Pipeline shares for the exported parcels (from soil_measurements.json spot_check), plus empty WSS columns."""
    spot = {s["id"]: s for s in measurements.get("spot_check") or []}
    rows = []
    for pid in ids:
        for s in (spot.get(pid) or {}).get("shares") or []:
            rows.append({"parcel": pid, "musym": s.get("musym"), "muname": s.get("muname"),
                         "pipeline_pct": s.get("pct"), "wss_pct": "", "diff_points": ""})
    return rows


def export(pack: dict[str, Any], ids: list[str], out: Path, project: Project | None = None,
           measurements: dict[str, Any] | None = None, today: date | None = None) -> list[Path]:
    """Write <out>/<id>.zip for each parcel (and compare.csv when measurements are given)."""
    bad = [i for i in ids if not PARCEL_ID.match(i)]
    if bad:
        raise ValueError(f"not a map-pack parcel ID (P followed by 4-6 digits): {bad}")
    if not ids:
        raise ValueError("name at least one parcel ID, e.g. P0001")
    if len(ids) > MAX_PARCELS:
        raise ValueError(f"at most {MAX_PARCELS} parcels per run")
    by_id = {it["id"]: it for it in (pack.get("parcels") or {}).get("items") or []}
    missing = [i for i in ids if i not in by_id]
    if missing:
        raise ValueError(f"parcel(s) not in the map pack: {missing}")
    project = project or default_projector(pack.get("crs") or "EPSG:3086")
    today = today or date.today()
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for pid in dict.fromkeys(ids):
        path = out / f"{pid}.zip"
        path.write_bytes(parcel_zip(by_id[pid], project, today))
        written.append(path)
    if measurements is not None:
        rows = compare_rows(measurements, list(dict.fromkeys(ids)))
        if rows:
            path = out / "compare.csv"
            with path.open("w", newline="", encoding="utf-8") as fh:
                writer = csv.DictWriter(fh, fieldnames=list(rows[0]), lineterminator="\n")
                writer.writeheader()
                writer.writerows(rows)
            written.append(path)
    return written


def check_lonlat(rings: list[list[tuple[float, float]]]) -> None:
    """Sanity check that projected coordinates are plausible WGS84 (Florida is about 79-88 W, 24-31.1 N)."""
    for lon, lat in (p for r in rings for p in r):
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError(f"projected point ({lon}, {lat}) is not a longitude/latitude")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Export map-pack parcels as zipped shapefiles for a WSS AOI.")
    parser.add_argument("parcels", nargs="+", help="parcel IDs, e.g. P0001 P2988 P2891")
    parser.add_argument("--out", type=Path, default=Path("aoi"), help="output folder (default ./aoi)")
    parser.add_argument("--pack", type=Path, default=DEFAULT_PACK, help=f"map pack (default {DEFAULT_PACK.name})")
    parser.add_argument("--measurements", type=Path, default=DEFAULT_MEASUREMENTS,
                        help="soil_measurements.json for compare.csv (skipped if missing)")
    args = parser.parse_args(argv)
    ids = [p for arg in args.parcels for p in re.split(r"[\s,]+", arg.strip()) if p]
    try:
        pack = json.loads(args.pack.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"cannot read map pack {args.pack}: {exc}", file=sys.stderr)
        return 2
    measurements = None
    if args.measurements.exists():
        measurements = json.loads(args.measurements.read_text(encoding="utf-8"))
    try:
        written = export(pack, ids, args.out, measurements=measurements)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    for path in written:
        print(f"wrote {path} ({path.stat().st_size:,} bytes)")
    if measurements is None:
        print(f"note: {args.measurements} not found; compare.csv not written")
    return 0


if __name__ == "__main__":
    sys.exit(main())

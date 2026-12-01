/**
 * Plane geometry for the county map (pack CRS: EPSG:3086, metres).
 *
 * Rings follow Esri order (outer boundaries clockwise, holes counter-clockwise),
 * so a polygon's signed area is the sum over its rings and holes subtract.
 * Point-in-polygon uses the even-odd rule over all rings, which handles holes
 * and multi-part parcels without knowing which ring is which.
 */

import type { BBox, Parcel, Point, Ring } from './mappack';

export const SQ_M_PER_ACRE = 4046.8564224;

/** Twice the signed area of a closed ring (positive = counter-clockwise). */
export function ringArea2(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i + 1 < ring.length; i += 1) {
    const [x0, y0] = ring[i] as Point;
    const [x1, y1] = ring[i + 1] as Point;
    sum += x0 * y1 - x1 * y0;
  }
  return sum;
}

/** Area of a polygon in square metres (outer rings minus holes). */
export function polygonAreaM2(rings: readonly Ring[]): number {
  // Clockwise outer rings have negative signed area, counter-clockwise holes positive.
  return Math.abs(rings.reduce((s, r) => s + ringArea2(r), 0)) / 2;
}

export function polygonAreaAcres(rings: readonly Ring[]): number {
  return polygonAreaM2(rings) / SQ_M_PER_ACRE;
}

export function bboxContains(b: BBox, x: number, y: number): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

export function bboxOfRings(rings: readonly Ring[]): BBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rings) {
    for (const [x, y] of r) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  return [x0, y0, x1, y1];
}

/** True when (x, y) is inside the polygon (even-odd rule over all rings). */
export function pointInPolygon(rings: readonly Ring[], x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i] as Point;
      const [xj, yj] = ring[j] as Point;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Uniform grid over parcel bounding boxes for fast hit testing.
 * Each cell lists the parcels whose bbox overlaps it.
 */
export class ParcelIndex {
  private readonly cells = new Map<number, Parcel[]>();
  private readonly parcels: readonly Parcel[];
  private readonly cellSize: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly cols: number;
  private readonly rows: number;

  /** `cellSize` in metres (default 2 km). */
  constructor(parcels: readonly Parcel[], cellSize = 2000) {
    if (!(cellSize > 0)) throw new Error('cell size must be positive');
    this.parcels = parcels;
    this.cellSize = cellSize;
    if (parcels.length === 0) {
      this.x0 = 0;
      this.y0 = 0;
      this.cols = 1;
      this.rows = 1;
      return;
    }
    const all = parcels.map((p) => p.bbox);
    this.x0 = Math.min(...all.map((b) => b[0]));
    this.y0 = Math.min(...all.map((b) => b[1]));
    this.cols = Math.max(1, Math.ceil((Math.max(...all.map((b) => b[2])) - this.x0) / cellSize) + 1);
    this.rows = Math.max(1, Math.ceil((Math.max(...all.map((b) => b[3])) - this.y0) / cellSize) + 1);
    for (const p of parcels) {
      const [c0, r0] = this.cell(p.bbox[0], p.bbox[1]);
      const [c1, r1] = this.cell(p.bbox[2], p.bbox[3]);
      for (let c = c0; c <= c1; c += 1) {
        for (let r = r0; r <= r1; r += 1) {
          const key = r * this.cols + c;
          const list = this.cells.get(key);
          if (list) list.push(p);
          else this.cells.set(key, [p]);
        }
      }
    }
  }

  private cell(x: number, y: number): [number, number] {
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.x0) / this.cellSize)));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.y0) / this.cellSize)));
    return [c, r];
  }

  /** The parcel containing (x, y), or null. Parcels earlier in pack order win ties. */
  parcelAt(x: number, y: number): Parcel | null {
    if (this.parcels.length === 0) return null;
    const [c, r] = this.cell(x, y);
    for (const p of this.cells.get(r * this.cols + c) ?? []) {
      if (bboxContains(p.bbox, x, y) && pointInPolygon(p.rings, x, y)) return p;
    }
    return null;
  }

  /** Parcels whose bbox intersects `b` (for drawing only what is on screen). */
  parcelsInBBox(b: BBox): Parcel[] {
    const [c0, r0] = this.cell(b[0], b[1]);
    const [c1, r1] = this.cell(b[2], b[3]);
    const seen = new Set<string>();
    const out: Parcel[] = [];
    for (let c = c0; c <= c1; c += 1) {
      for (let r = r0; r <= r1; r += 1) {
        for (const p of this.cells.get(r * this.cols + c) ?? []) {
          const pb = p.bbox;
          if (!seen.has(p.id) && pb[0] <= b[2] && pb[2] >= b[0] && pb[1] <= b[3] && pb[3] >= b[1]) {
            seen.add(p.id);
            out.push(p);
          }
        }
      }
    }
    return out;
  }
}

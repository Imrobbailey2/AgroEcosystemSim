/**
 * Map pack coordinates to SVG coordinates, and the pan and zoom view box.
 *
 * Pack coordinates are EPSG:3086 metres with y pointing north. SVG y points
 * down, so a point (x, y) is drawn at (x - minX, maxY - y) relative to the
 * county bounding box. One SVG user unit is one metre.
 */

import type { BBox, Ring } from '../../engine';

/** Origin of the SVG coordinate system in pack coordinates. */
export interface Frame {
  readonly minX: number;
  readonly maxY: number;
}

/** SVG view box in user units (metres). */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Narrowest view (metres) the zoom-in button allows. */
export const MIN_VIEW_WIDTH = 400;

export function frameOf(b: BBox): Frame {
  return { minX: b[0], maxY: b[3] };
}

/** SVG path data for polygon rings (closed with Z; draw with fill-rule evenodd). */
export function ringsToPath(rings: readonly Ring[], frame: Frame): string {
  const parts: string[] = [];
  for (const ring of rings) {
    // Rings repeat the first point at the end; Z closes the path instead.
    const n = ring.length > 1 ? ring.length - 1 : ring.length;
    for (let i = 0; i < n; i += 1) {
      const p = ring[i];
      if (!p) continue;
      parts.push(`${i === 0 ? 'M' : 'L'}${p[0] - frame.minX} ${frame.maxY - p[1]}`);
    }
    if (n > 0) parts.push('Z');
  }
  return parts.join('');
}

/** View box showing `b`, with a margin as a fraction of its size. */
export function bboxToView(b: BBox, frame: Frame, margin = 0.03): View {
  const w = b[2] - b[0];
  const h = b[3] - b[1];
  const mx = Math.max(w * margin, 50);
  const my = Math.max(h * margin, 50);
  return { x: b[0] - frame.minX - mx, y: frame.maxY - b[3] - my, w: w + 2 * mx, h: h + 2 * my };
}

/** Zoom about the centre; factor < 1 zooms in. Width never goes below MIN_VIEW_WIDTH or above `max`. */
export function zoomView(v: View, factor: number, max?: View): View {
  let w = v.w * factor;
  if (w < MIN_VIEW_WIDTH) w = MIN_VIEW_WIDTH;
  if (max && w > max.w) return max;
  const h = (v.h * w) / v.w;
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Move by a fraction of the view size (dx east, dy south). */
export function panView(v: View, dx: number, dy: number): View {
  return { ...v, x: v.x + v.w * dx, y: v.y + v.h * dy };
}

export function viewBoxAttr(v: View): string {
  return `${round(v.x)} ${round(v.y)} ${round(v.w)} ${round(v.h)}`;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

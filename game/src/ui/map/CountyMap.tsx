/**
 * SVG county map (requirement F5): county outline, city limits as background,
 * the selectable parcels, pan and zoom buttons, and details on click.
 *
 * Parcels are drawn once per pack; only the overlays for the selected parcel
 * and the parcel shown in the details panel change. Parcels are not tab stops:
 * the keyboard and screen-reader route is the parcel list (F6).
 */

import { useMemo, useState } from 'preact/hooks';
import { parcelLookup, type MapPack, type Parcel } from '../../engine';
import { bboxToView, frameOf, panView, ringsToPath, viewBoxAttr, zoomView, type View } from './viewport';

interface Props {
  readonly pack: MapPack;
  readonly selectedIds: readonly string[];
  readonly detailsId: string | null;
  readonly onParcelClick: (id: string) => void;
}

const PAN_STEP = 0.25;

export function CountyMap({ pack, selectedIds, detailsId, onParcelClick }: Props) {
  const frame = useMemo(() => frameOf(pack.countyOutline.bbox), [pack]);
  const home = useMemo(() => bboxToView(pack.countyOutline.bbox, frame), [pack, frame]);
  const byId = useMemo(() => parcelLookup(pack), [pack]);
  const [view, setView] = useState<View>(home);

  const background = useMemo(
    () => (
      <g>
        <path class="map-county" d={ringsToPath(pack.countyOutline.rings, frame)} />
        {pack.municipalities.map((m) => {
          const cx = (m.bbox[0] + m.bbox[2]) / 2 - frame.minX;
          const cy = frame.maxY - (m.bbox[1] + m.bbox[3]) / 2;
          return (
            <g key={m.name}>
              <path class="map-city" d={ringsToPath(m.rings, frame)} />
              <text class="map-city-label" x={cx} y={cy}>
                {titleCase(m.name)}
              </text>
            </g>
          );
        })}
      </g>
    ),
    [pack, frame],
  );

  const parcels = useMemo(
    () => (
      <g class="map-parcels">
        {pack.parcels.map((p) => (
          <path key={p.id} data-parcel={p.id} d={ringsToPath(p.rings, frame)} />
        ))}
      </g>
    ),
    [pack, frame],
  );

  const selected = selectedIds.flatMap((id) => {
    const p = byId.get(id);
    return p ? [p] : [];
  });
  const details = detailsId ? byId.get(detailsId) : undefined;

  const onClick = (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    const id = target?.closest('[data-parcel]')?.getAttribute('data-parcel');
    if (id) onParcelClick(id);
  };

  const zoomTo = (p: Parcel) => setView(bboxToView(p.bbox, frame, 0.6));

  return (
    <figure class="county-map">
      <div class="map-controls" role="group" aria-label="Map controls">
        <button type="button" onClick={() => setView((v) => zoomView(v, 0.5, home))}>
          Zoom in
        </button>
        <button type="button" onClick={() => setView((v) => zoomView(v, 2, home))}>
          Zoom out
        </button>
        <button type="button" onClick={() => setView((v) => panView(v, 0, -PAN_STEP))}>
          Move north
        </button>
        <button type="button" onClick={() => setView((v) => panView(v, 0, PAN_STEP))}>
          Move south
        </button>
        <button type="button" onClick={() => setView((v) => panView(v, -PAN_STEP, 0))}>
          Move west
        </button>
        <button type="button" onClick={() => setView((v) => panView(v, PAN_STEP, 0))}>
          Move east
        </button>
        <button type="button" onClick={() => setView(home)}>
          Whole county
        </button>
        {details ? (
          <button type="button" onClick={() => zoomTo(details)}>
            Zoom to {details.id}
          </button>
        ) : null}
      </div>
      <svg
        class="map-svg"
        viewBox={viewBoxAttr(view)}
        role="img"
        aria-labelledby="map-title map-desc"
        data-view={viewBoxAttr(view)}
      >
        <title id="map-title">Map of {pack.region.name} farm parcels</title>
        <desc id="map-desc">
          {pack.parcels.length.toLocaleString('en-US')} parcels that can be farmed in the game, inside the county
          outline. City limits are shaded grey. Use the parcel list to find and choose a parcel with the keyboard.
        </desc>
        <defs>
          {/* Diagonal stripes in metres: visible once zoomed in; the thick outline marks the farm at any zoom. */}
          <pattern id="hatch-selected" width="40" height="40" patternUnits="userSpaceOnUse">
            <rect class="hatch-bg" width="40" height="40" />
            <path class="hatch-line" d="M-10 10L10 -10M0 40L40 0M30 50L50 30" />
          </pattern>
        </defs>
        {background}
        {/* Pointer shortcut only; keyboard users choose parcels from the parcel list (F6). */}
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <g onClick={onClick}>{parcels}</g>
        {selected.map((p) => (
          <path
            key={`sel-${p.id}`}
            class="map-selected"
            data-selected={p.id}
            d={ringsToPath(p.rings, frame)}
            fill="url(#hatch-selected)"
          />
        ))}
        {details ? <path class="map-details" data-details={details.id} d={ringsToPath(details.rings, frame)} /> : null}
      </svg>
      <figcaption class="map-legend">
        <span class="legend-item">
          <span class="swatch swatch-parcel" aria-hidden="true" /> Parcel that can be farmed
        </span>
        <span class="legend-item">
          <span class="swatch swatch-selected" aria-hidden="true" /> Your farm: striped, with a thick black outline
        </span>
        <span class="legend-item">
          <span class="swatch swatch-details" aria-hidden="true" /> Shown in details: dashed blue outline
        </span>
        <span class="legend-item">
          <span class="swatch swatch-city" aria-hidden="true" /> City limits (not available)
        </span>
      </figcaption>
    </figure>
  );
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

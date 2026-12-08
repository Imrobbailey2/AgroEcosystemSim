/**
 * Details for one parcel, with its eligibility and a Select or Deselect button.
 *
 * The heading is one element for every parcel and is never removed: removing
 * the element under VoiceOver's reading position sent VoiceOver back to the
 * map legend (issue #48). MapScreen moves focus to it and announces the parcel
 * shown in its status region. The whole panel is updated in place.
 */

import type { Ref } from 'preact';
import { evaluate, type EligibilityStatus, type MapPack, type Parcel } from '../../engine';
import { landUseLabel } from './landUse';

interface Props {
  readonly pack: MapPack;
  readonly parcel: Parcel | null;
  readonly selected: boolean;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onSelect: (id: string) => void;
  readonly onDeselect: (id: string) => void;
}

const STATUS_TEXT: Record<EligibilityStatus, string> = {
  selectable: 'Yes',
  restricted: 'Yes, with restrictions',
  blocked: 'No',
};

export function formatAcres(acres: number): string {
  return acres.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function ParcelDetails({ pack, parcel, selected, headingRef, onSelect, onDeselect }: Props) {
  if (!parcel) {
    return (
      <section class="parcel-details" aria-labelledby="details-heading">
        <h3 id="details-heading" ref={headingRef} tabIndex={-1}>
          Parcel details
        </h3>
        <p>Choose a parcel on the map, or use Details in the parcel list, to see it here.</p>
      </section>
    );
  }
  const e = evaluate(parcel, pack.eligibilityRules);
  return (
    <section class="parcel-details" aria-labelledby="details-heading">
      <h3 id="details-heading" ref={headingRef} tabIndex={-1}>
        Parcel {parcel.id}
      </h3>
      {selected ? <p class="your-farm">This parcel is your farm.</p> : null}
      <dl class="details-list">
        <dt>Size</dt>
        <dd>{formatAcres(parcel.acres)} acres</dd>
        <dt>Land use</dt>
        <dd>
          {landUseLabel(parcel.dorUc)} (Florida land-use code {parcel.dorUc})
        </dd>
        <dt>Zoning</dt>
        <dd>{parcel.zoning === 'unknown' ? 'Not yet available' : parcel.zoning}</dd>
        <dt>Can it be farmed?</dt>
        <dd>{STATUS_TEXT[e.status]}</dd>
      </dl>
      {e.reasons.length > 0 ? (
        <ul class="details-reasons">
          {e.reasons.map((r) => (
            <li key={r.code}>{r.message}</li>
          ))}
        </ul>
      ) : null}
      {selected ? (
        <button type="button" onClick={() => onDeselect(parcel.id)}>
          Deselect {parcel.id}
        </button>
      ) : e.status !== 'blocked' ? (
        <button type="button" onClick={() => onSelect(parcel.id)}>
          Select {parcel.id} as your farm
        </button>
      ) : null}
    </section>
  );
}

/**
 * Details for one parcel, with its eligibility and a Select or Deselect button.
 *
 * The heading is keyed by parcel ID so each parcel gets its own heading
 * element: moving focus to it is then always a change of focused element,
 * which VoiceOver announces. Focusing the same element again is ignored
 * (issue #48). The rest of the panel is updated in place.
 *
 * Increment 4a, step 4: once the data pack is loaded the panel lists the
 * parcel's soils, and the selected parcel gets a "Farm this parcel" button
 * (or the reason it cannot be farmed). After the farm is set up, the Select
 * and Deselect buttons are gone: the parcel cannot change (decision D7).
 */

import type { Ref } from 'preact';
import {
  evaluate,
  isFarmable,
  soilUnitsByMukey,
  type DataPack,
  type EligibilityStatus,
  type Farm,
  type MapPack,
  type Parcel,
} from '../../engine';
import { formatPct, soilLabel, type SoilDataState } from '../farm/soilData';
import { landUseLabel } from './landUse';

interface Props {
  readonly pack: MapPack;
  readonly parcel: Parcel | null;
  readonly selected: boolean;
  /** The farm, once set up; null before. */
  readonly farm?: Farm | null;
  /** The data pack's load state; soils and farming need it. */
  readonly soil?: SoilDataState;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onSelect: (id: string) => void;
  readonly onDeselect: (id: string) => void;
  readonly onFarm?: (id: string) => void;
}

const STATUS_TEXT: Record<EligibilityStatus, string> = {
  selectable: 'Yes',
  restricted: 'Yes, with restrictions',
  blocked: 'No',
};

export function formatAcres(acres: number): string {
  return acres.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function SoilList({ parcel, data }: { readonly parcel: Parcel; readonly data: DataPack }) {
  const units = soilUnitsByMukey(data);
  const shares = [...parcel.soils].sort((a, b) => b.pct - a.pct || Number(a.mukey) - Number(b.mukey));
  return (
    <>
      <h4>Soils</h4>
      <ul class="soil-shares">
        {shares.map((s) => {
          const u = units.get(s.mukey);
          return (
            <li key={s.mukey}>
              {formatPct(s.pct)} {u ? soilLabel(u) : s.musym}
              {u?.farmable === false ? ' (not farmable)' : ''}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** What the selected parcel offers before a farm exists: farm it, or why not. */
function FarmAction({
  parcel,
  soil,
  onFarm,
}: {
  readonly parcel: Parcel;
  readonly soil: SoilDataState;
  readonly onFarm: (id: string) => void;
}) {
  if (soil.status === 'loading') return <p>Loading soil data...</p>;
  if (soil.status === 'error') {
    return <p class="details-problem">Soil data could not be loaded, so a farm cannot be set up yet. {soil.message}</p>;
  }
  if (!isFarmable(parcel, soil.data)) {
    return (
      <p class="details-problem">
        {parcel.id} has no farmable soil (only water, pits or urban land), so it cannot be farmed. Choose another parcel.
      </p>
    );
  }
  return (
    <>
      <p>Farming this parcel sets up 2 fields on it. After that you cannot change parcels.</p>
      <button type="button" class="primary" onClick={() => onFarm(parcel.id)}>
        Farm this parcel<span class="visually-hidden"> ({parcel.id})</span>
      </button>
    </>
  );
}

export function ParcelDetails({
  pack,
  parcel,
  selected,
  farm = null,
  soil = { status: 'loading' },
  headingRef,
  onSelect,
  onDeselect,
  onFarm = () => undefined,
}: Props) {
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
      <h3 key={parcel.id} id="details-heading" ref={headingRef} tabIndex={-1}>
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
      {soil.status === 'ready' ? <SoilList parcel={parcel} data={soil.data} /> : null}
      {farm ? (
        farm.parcelId === parcel.id ? (
          <p>Your farm is set up on this parcel. Its fields are shown in the farm summary.</p>
        ) : (
          <p>Your farm is on {farm.parcelId}, so you cannot choose another parcel now.</p>
        )
      ) : selected ? (
        <div class="details-actions">
          <FarmAction parcel={parcel} soil={soil} onFarm={onFarm} />
          <button type="button" onClick={() => onDeselect(parcel.id)}>
            Deselect {parcel.id}
          </button>
        </div>
      ) : e.status !== 'blocked' ? (
        <button type="button" onClick={() => onSelect(parcel.id)}>
          Select {parcel.id} as your farm
        </button>
      ) : null}
    </section>
  );
}

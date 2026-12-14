/**
 * Farm summary (Increment 4a, step 4): the two fields on the farm parcel,
 * their soils, and the choice of owned or rented land (requirements F4, F5,
 * F6; decisions D4, D8).
 *
 * The heading takes focus when the farm is set up, so a screen reader reads
 * the summary from the top. Tenure is a group of radio buttons; each choice
 * goes through the engine (`setTenure`).
 */

import type { Ref } from 'preact';
import { soilUnitsByMukey, soilsWithoutField, type DataPack, type Farm, type Parcel, type TenureId } from '../../engine';
import { formatAcres } from '../map/ParcelDetails';
import { formatFieldAcres, formatPct, formatWater, soilLabel } from './soilData';

interface Props {
  readonly farm: Farm;
  readonly parcel: Parcel;
  readonly data: DataPack;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onTenure: (tenure: TenureId) => void;
}

const TENURE_TEXT: Record<TenureId, { readonly label: string; readonly hint: string }> = {
  owned: {
    label: 'Owned',
    hint: "You own the land. You pay no rent, but you pay property tax, insurance and upkeep, and the land's value can rise or fall.",
  },
  rented: {
    label: 'Rented',
    hint: 'You rent the land and pay rent to the landowner each year.',
  },
};

export function FarmSummary({ farm, parcel, data, headingRef, onTenure }: Props) {
  const units = soilUnitsByMukey(data);
  const others = soilsWithoutField(parcel, data);
  const [f1, f2] = farm.fields;
  const sameSoil = f1.mukey === f2.mukey;
  return (
    <section class="farm-summary" aria-labelledby="farm-heading">
      <h3 id="farm-heading" ref={headingRef} tabIndex={-1}>
        Your farm: parcel {farm.parcelId}
      </h3>
      <p>
        {formatAcres(parcel.acres)} acres in 2 fields{sameSoil ? ', both on the same soil' : ''}.
      </p>
      <table class="farm-fields">
        <caption>Fields on your farm</caption>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Soil</th>
            <th scope="col">Acres</th>
            <th scope="col">Drainage</th>
            <th scope="col">Plant-available water, top 1 m of soil</th>
          </tr>
        </thead>
        <tbody>
          {farm.fields.map((f, i) => {
            const u = units.get(f.mukey);
            return (
              <tr key={f.id}>
                <th scope="row">Field {i + 1}</th>
                <td>{u ? soilLabel(u) : f.mukey}</td>
                <td>{formatFieldAcres(f.acres)}</td>
                <td>{u?.drainageClass ?? 'Not recorded'}</td>
                <td>{formatWater(u?.tawMmTop100cm ?? null)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {others.length > 0 ? (
        <>
          <p>The fields cover the whole parcel. These smaller soils lie within them:</p>
          <ul class="soil-shares">
            {others.map((s) => {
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
      ) : null}
      <fieldset class="tenure">
        <legend>Do you own or rent this land?</legend>
        {data.tenureIds.map((t) => (
          <div key={t} class="tenure-option">
            <input
              type="radio"
              id={`tenure-${t}`}
              name="tenure"
              value={t}
              checked={farm.tenure === t}
              aria-describedby={`tenure-${t}-hint`}
              onChange={() => onTenure(t)}
            />
            <label htmlFor={`tenure-${t}`}>{TENURE_TEXT[t].label}</label>
            <p id={`tenure-${t}-hint`} class="hint">
              {TENURE_TEXT[t].hint}
            </p>
          </div>
        ))}
      </fieldset>
      {farm.tenure === null ? <p>Choose owned or rented to finish setting up your farm.</p> : null}
    </section>
  );
}

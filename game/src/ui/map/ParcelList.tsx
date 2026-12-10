/**
 * Filterable parcel list (requirement F6): find, inspect and select a parcel
 * with the keyboard alone. Results are shown 50 at a time. Once the farm is
 * set up (`locked`) only the Details buttons remain (decision D7).
 */

import { useMemo, useState } from 'preact/hooks';
import type { Parcel } from '../../engine';
import { formatAcres } from './ParcelDetails';
import { LAND_USE_GROUPS, landUseGroup, landUseLabel } from './landUse';
import { DEFAULT_FILTER, filterParcels, pageOf, parseAcres, type ParcelFilter, type ParcelSort } from './parcelFilter';

interface Props {
  readonly parcels: readonly Parcel[];
  readonly selectedIds: readonly string[];
  /** True once the farm is set up: the selection can no longer change. */
  readonly locked?: boolean;
  readonly onDetails: (id: string) => void;
  readonly onSelect: (id: string) => void;
  readonly onDeselect: (id: string) => void;
}

export function ParcelList({ parcels, selectedIds, locked = false, onDetails, onSelect, onDeselect }: Props) {
  const [idQuery, setIdQuery] = useState(DEFAULT_FILTER.idQuery);
  const [minText, setMinText] = useState('');
  const [maxText, setMaxText] = useState('');
  const [groupId, setGroupId] = useState(DEFAULT_FILTER.groupId);
  const [sort, setSort] = useState<ParcelSort>(DEFAULT_FILTER.sort);
  const [page, setPage] = useState(0);

  const matches = useMemo(() => {
    const filter: ParcelFilter = {
      idQuery,
      minAcres: parseAcres(minText),
      maxAcres: parseAcres(maxText),
      groupId,
      sort,
    };
    return filterParcels(parcels, filter);
  }, [parcels, idQuery, minText, maxText, groupId, sort]);
  const shown = pageOf(matches, page);

  const change = (apply: () => void) => {
    apply();
    setPage(0);
  };

  return (
    <section class="parcel-list" aria-labelledby="list-heading">
      <h3 id="list-heading">Parcel list</h3>
      <form class="parcel-filters" onSubmit={(e) => e.preventDefault()}>
        <div class="field">
          <label htmlFor="filter-id">Parcel ID contains</label>
          <input
            id="filter-id"
            type="search"
            autoComplete="off"
            value={idQuery}
            onInput={(e) => change(() => setIdQuery(e.currentTarget.value))}
          />
        </div>
        <div class="field">
          <label htmlFor="filter-min">Minimum acres</label>
          <input
            id="filter-min"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={minText}
            onInput={(e) => change(() => setMinText(e.currentTarget.value))}
          />
        </div>
        <div class="field">
          <label htmlFor="filter-max">Maximum acres</label>
          <input
            id="filter-max"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={maxText}
            onInput={(e) => change(() => setMaxText(e.currentTarget.value))}
          />
        </div>
        <div class="field">
          <label htmlFor="filter-use">Land use</label>
          <select id="filter-use" value={groupId} onChange={(e) => change(() => setGroupId(e.currentTarget.value))}>
            <option value="">All land uses</option>
            {LAND_USE_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </div>
        <div class="field">
          <label htmlFor="filter-sort">Sort by</label>
          <select
            id="filter-sort"
            value={sort}
            onChange={(e) => change(() => setSort(e.currentTarget.value as ParcelSort))}
          >
            <option value="id">Parcel ID</option>
            <option value="acres-desc">Largest first</option>
            <option value="acres-asc">Smallest first</option>
          </select>
        </div>
      </form>

      <p class="list-status" role="status">
        {shown.total
          ? `Showing ${shown.first}-${shown.last} of ${shown.total.toLocaleString('en-US')} parcels.`
          : 'No parcels match these filters.'}
      </p>

      <ul class="parcel-results">
        {shown.items.map((p) => {
          const isSelected = selectedIds.includes(p.id);
          return (
            <li key={p.id} class={isSelected ? 'is-selected' : undefined}>
              <span class="parcel-summary">
                <strong>{p.id}</strong>, {formatAcres(p.acres)} acres, {landUseGroup(p.dorUc)?.label ?? landUseLabel(p.dorUc)}
                {isSelected ? <strong class="your-farm-tag"> (your farm)</strong> : null}
              </span>
              <span class="parcel-actions">
                <button type="button" onClick={() => onDetails(p.id)}>
                  Details<span class="visually-hidden"> for {p.id}</span>
                </button>
                {locked ? null : isSelected ? (
                  <button type="button" onClick={() => onDeselect(p.id)}>
                    Deselect<span class="visually-hidden"> {p.id}</span>
                  </button>
                ) : (
                  <button type="button" onClick={() => onSelect(p.id)}>
                    Select<span class="visually-hidden"> {p.id}</span>
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      {shown.pageCount > 1 ? (
        <nav class="list-pages" aria-label="Parcel list pages">
          <button type="button" disabled={shown.page === 0} onClick={() => setPage(shown.page - 1)}>
            Previous page
          </button>
          <span>
            Page {shown.page + 1} of {shown.pageCount}
          </span>
          <button
            type="button"
            disabled={shown.page >= shown.pageCount - 1}
            onClick={() => setPage(shown.page + 1)}
          >
            Next page
          </button>
        </nav>
      ) : null}
    </section>
  );
}

/**
 * Map screen (Increment 3, step 4): choose a farm parcel in Suwannee County.
 *
 * Every selection goes through the engine (`applyDecision`), so rejected
 * selections never reach the game state and are announced with their reason.
 * The game holds one parcel for now (project-owner decision 2026-12-01);
 * choosing another replaces it.
 *
 * Showing a parcel in the details panel (from the list or the map) moves focus
 * to the panel heading in the same frame as the update, so a screen reader
 * starts reading the new parcel from its heading, and announces "Showing
 * details for P...." in the status region (issue #48). The heading element is
 * kept across parcels (see ParcelDetails); the announcement makes the change
 * heard even when focus returns to the same heading, which VoiceOver ignores.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  applyDecision,
  loadMapPack,
  newGame,
  parcelLookup,
  type Decision,
  type GameState,
  type MapPack,
} from '../../engine';
import { CountyMap } from './CountyMap';
import { ParcelDetails } from './ParcelDetails';
import { ParcelList } from './ParcelList';
import { loadDefaultMapPack, type PackLoader } from './loadPack';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly pack: MapPack };

interface Props {
  readonly loadPack?: PackLoader;
}

export function MapScreen({ loadPack = loadDefaultMapPack }: Props) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadPack()
      .then((data) => {
        if (!cancelled) setLoad({ status: 'ready', pack: loadMapPack(data) });
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [loadPack]);

  return (
    <section class="map-screen" aria-labelledby="map-screen-heading">
      <h2 id="map-screen-heading">Choose your farm parcel</h2>
      {load.status === 'loading' ? (
        <p role="status">Loading the county map...</p>
      ) : load.status === 'error' ? (
        <p role="alert">The county map could not be loaded. {load.message}</p>
      ) : (
        <MapWorkspace pack={load.pack} />
      )}
    </section>
  );
}

function MapWorkspace({ pack }: { readonly pack: MapPack }) {
  const [game, setGame] = useState<GameState>(() => newGame(pack));
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [focusTick, setFocusTick] = useState(0);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const byId = useMemo(() => parcelLookup(pack), [pack]);

  useLayoutEffect(() => {
    if (focusTick === 0) return;
    detailsHeading.current?.focus();
  }, [focusTick]);

  const showDetails = (id: string) => {
    setDetailsId(id);
    setAnnouncement(`Showing details for ${id}.`);
    setFocusTick((n) => n + 1);
  };

  const decide = (decision: Decision, describe: (before: GameState, after: GameState) => string) => {
    const result = applyDecision(game, decision, pack);
    if (result.rejection) {
      const reasons = (result.rejection.reasons ?? []).map((r) => r.message).join(' ');
      setAnnouncement(`${result.rejection.message}${reasons ? ` ${reasons}` : ''}`);
      return;
    }
    setGame(result.state);
    setAnnouncement(describe(game, result.state));
  };

  const select = (id: string) =>
    decide({ type: 'selectParcel', parcelId: id }, (before) => {
      const replaced = before.selectedParcelIds.filter((old) => old !== id);
      return replaced.length && game.maxParcels === 1
        ? `${id} is now your farm. ${replaced.join(', ')} is no longer selected.`
        : `${id} is now your farm.`;
    });

  const deselect = (id: string) => decide({ type: 'deselectParcel', parcelId: id }, () => `${id} is no longer selected.`);

  const detailsParcel = detailsId ? (byId.get(detailsId) ?? null) : null;

  return (
    <>
      <p class="disclaimer">
        <strong>Please note:</strong> {pack.disclaimer}
      </p>
      <p class="announcement" role="status">
        {announcement}
      </p>
      <div class="map-layout">
        <CountyMap
          pack={pack}
          selectedIds={game.selectedParcelIds}
          detailsId={detailsId}
          onParcelClick={showDetails}
        />
        <ParcelDetails
          pack={pack}
          parcel={detailsParcel}
          selected={detailsParcel ? game.selectedParcelIds.includes(detailsParcel.id) : false}
          headingRef={detailsHeading}
          onSelect={select}
          onDeselect={deselect}
        />
      </div>
      <ParcelList
        parcels={pack.parcels}
        selectedIds={game.selectedParcelIds}
        onDetails={showDetails}
        onSelect={select}
        onDeselect={deselect}
      />
    </>
  );
}

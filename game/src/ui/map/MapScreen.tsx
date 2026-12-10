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
 * starts reading the new parcel from its heading (issue #48). Each parcel has
 * its own heading element (see ParcelDetails), so every move is a real focus
 * change that VoiceOver announces.
 *
 * Increment 4a, step 4: the data pack (soil properties, tenure options) loads
 * alongside the map. A selected parcel with farmable soil can then be farmed
 * ("Farm this parcel", decision `establishFarm`); the farm summary appears
 * and takes focus. Once the farm exists the parcel is fixed (decision D7), so
 * the Select and Deselect buttons are no longer shown.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  applyDecision,
  checkPackPair,
  loadDataPack,
  loadMapPack,
  newGame,
  parcelLookup,
  type Decision,
  type GameState,
  type MapPack,
  type TenureId,
} from '../../engine';
import { FarmSummary } from '../farm/FarmSummary';
import type { SoilDataState } from '../farm/soilData';
import { CountyMap } from './CountyMap';
import { ParcelDetails } from './ParcelDetails';
import { ParcelList } from './ParcelList';
import { loadDefaultDataPack, loadDefaultMapPack, type PackLoader } from './loadPack';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly pack: MapPack };

interface Props {
  readonly loadPack?: PackLoader;
  /** Data pack loader; tests pass a small fixture. Defaults to the bundled Suwannee data pack. */
  readonly loadData?: PackLoader;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function MapScreen({ loadPack = loadDefaultMapPack, loadData = loadDefaultDataPack }: Props) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [soil, setSoil] = useState<SoilDataState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadPack()
      .then((data) => {
        if (!cancelled) setLoad({ status: 'ready', pack: loadMapPack(data) });
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [loadPack]);

  useEffect(() => {
    let cancelled = false;
    setSoil({ status: 'loading' });
    loadData()
      .then((json) => {
        if (!cancelled) setSoil({ status: 'ready', data: loadDataPack(json) });
      })
      .catch((err: unknown) => {
        if (!cancelled) setSoil({ status: 'error', message: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  return (
    <section class="map-screen" aria-labelledby="map-screen-heading">
      <h2 id="map-screen-heading">Choose your farm parcel</h2>
      {load.status === 'loading' ? (
        <p role="status">Loading the county map...</p>
      ) : load.status === 'error' ? (
        <p role="alert">The county map could not be loaded. {load.message}</p>
      ) : (
        <MapWorkspace pack={load.pack} soilData={soil} />
      )}
    </section>
  );
}

function MapWorkspace({ pack, soilData }: { readonly pack: MapPack; readonly soilData: SoilDataState }) {
  const [game, setGame] = useState<GameState>(() => newGame(pack));
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [focusTick, setFocusTick] = useState(0);
  const [farmFocusTick, setFarmFocusTick] = useState(0);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const farmHeading = useRef<HTMLHeadingElement>(null);
  const byId = useMemo(() => parcelLookup(pack), [pack]);

  // The data pack must describe every soil on this map (checkPackPair);
  // otherwise farms cannot be set up, and the details panel says why.
  const soil = useMemo<SoilDataState>(() => {
    if (soilData.status !== 'ready') return soilData;
    try {
      checkPackPair(pack, soilData.data);
      return soilData;
    } catch (err) {
      return { status: 'error', message: errorMessage(err) };
    }
  }, [pack, soilData]);
  const data = soil.status === 'ready' ? soil.data : undefined;

  useLayoutEffect(() => {
    if (focusTick === 0) return;
    // The heading element is replaced per parcel; fall back to the ID in case
    // the ref was cleared while the old heading was removed.
    const heading = detailsHeading.current ?? document.getElementById('details-heading');
    heading?.focus();
  }, [focusTick]);

  useLayoutEffect(() => {
    if (farmFocusTick === 0) return;
    const heading = farmHeading.current ?? document.getElementById('farm-heading');
    heading?.focus();
  }, [farmFocusTick]);

  const showDetails = (id: string, moveFocus: boolean) => {
    setDetailsId(id);
    if (moveFocus) setFocusTick((n) => n + 1);
  };

  const decide = (decision: Decision, describe: (before: GameState, after: GameState) => string): boolean => {
    const result = applyDecision(game, decision, pack, data);
    if (result.rejection) {
      const reasons = (result.rejection.reasons ?? []).map((r) => r.message).join(' ');
      setAnnouncement(`${result.rejection.message}${reasons ? ` ${reasons}` : ''}`);
      return false;
    }
    setGame(result.state);
    setAnnouncement(describe(game, result.state));
    return true;
  };

  const select = (id: string) =>
    decide({ type: 'selectParcel', parcelId: id }, (before) => {
      const replaced = before.selectedParcelIds.filter((old) => old !== id);
      return replaced.length && game.maxParcels === 1
        ? `${id} is now your farm. ${replaced.join(', ')} is no longer selected.`
        : `${id} is now your farm.`;
    });

  const deselect = (id: string) => decide({ type: 'deselectParcel', parcelId: id }, () => `${id} is no longer selected.`);

  const establish = (id: string) => {
    const done = decide(
      { type: 'establishFarm', parcelId: id },
      () => `Your farm is set up on ${id} with 2 fields. Next, choose whether you own or rent the land.`,
    );
    if (done) setFarmFocusTick((n) => n + 1);
  };

  const setTenure = (tenure: TenureId) =>
    decide({ type: 'setTenure', tenure }, (_before, after) =>
      tenure === 'owned' ? `You own the land on ${after.farm?.parcelId ?? ''}.` : `You rent the land on ${after.farm?.parcelId ?? ''}.`,
    );

  const detailsParcel = detailsId ? (byId.get(detailsId) ?? null) : null;
  const farm = game.farm;
  const farmParcel = farm ? (byId.get(farm.parcelId) ?? null) : null;

  return (
    <>
      <p class="disclaimer">
        <strong>Please note:</strong> {pack.disclaimer}
      </p>
      <p class="announcement" role="status">
        {announcement}
      </p>
      {farm && farmParcel && data ? (
        <FarmSummary farm={farm} parcel={farmParcel} data={data} headingRef={farmHeading} onTenure={setTenure} />
      ) : null}
      <div class="map-layout">
        <CountyMap
          pack={pack}
          selectedIds={game.selectedParcelIds}
          detailsId={detailsId}
          onParcelClick={(id) => showDetails(id, true)}
        />
        <ParcelDetails
          pack={pack}
          parcel={detailsParcel}
          selected={detailsParcel ? game.selectedParcelIds.includes(detailsParcel.id) : false}
          farm={farm}
          soil={soil}
          headingRef={detailsHeading}
          onSelect={select}
          onDeselect={deselect}
          onFarm={establish}
        />
      </div>
      <ParcelList
        parcels={pack.parcels}
        selectedIds={game.selectedParcelIds}
        locked={farm !== null}
        onDetails={(id) => showDetails(id, true)}
        onSelect={select}
        onDeselect={deselect}
      />
    </>
  );
}

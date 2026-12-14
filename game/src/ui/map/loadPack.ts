/**
 * Loads the county map pack and the data pack from `data/packs/` at the
 * repository root.
 *
 * `import.meta.glob` makes Vite put each pack in the build as its own chunk,
 * fetched from the same origin only when the map screen opens. Nothing comes
 * from the network outside the package (requirement NF1).
 */

export type PackLoader = () => Promise<unknown>;

export const DEFAULT_MAP_PACK = 'suwannee-map-v0.1.0.json';

const packs = import.meta.glob<unknown>('../../../../data/packs/*-map-v*.json', { import: 'default' });

export const loadDefaultMapPack: PackLoader = async () => {
  const key = Object.keys(packs).find((k) => k.endsWith(`/${DEFAULT_MAP_PACK}`));
  const load = key ? packs[key] : undefined;
  if (!load) throw new Error(`Map data ${DEFAULT_MAP_PACK} is missing from this build.`);
  return load();
};

/** Soil properties and costs for the region (Increment 4a, step 4). */
export const DEFAULT_DATA_PACK = 'suwannee-v0.1.0.json';

const dataPacks = import.meta.glob<unknown>(['../../../../data/packs/*-v*.json', '!**/*-map-v*.json'], {
  import: 'default',
});

export const loadDefaultDataPack: PackLoader = async () => {
  const key = Object.keys(dataPacks).find((k) => k.endsWith(`/${DEFAULT_DATA_PACK}`));
  const load = key ? dataPacks[key] : undefined;
  if (!load) throw new Error(`Soil data ${DEFAULT_DATA_PACK} is missing from this build.`);
  return load();
};

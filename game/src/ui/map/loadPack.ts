/**
 * Loads the county map pack from `data/packs/` at the repository root.
 *
 * `import.meta.glob` makes Vite put the pack in the build as its own chunk,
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

/**
 * Page shell: skip link, landmarks and a single h1, with the county map
 * screen as the main content (Increment 3).
 */
import { MapScreen } from './ui/map/MapScreen';
import type { PackLoader } from './ui/map/loadPack';

interface Props {
  /** Map pack loader; tests pass a small fixture. Defaults to the bundled Suwannee pack. */
  readonly loadPack?: PackLoader;
  /** Data pack loader; tests pass a small fixture. Defaults to the bundled Suwannee data pack. */
  readonly loadData?: PackLoader;
}

export function App({ loadPack, loadData }: Props = {}) {
  return (
    <>
      <a class="skip-link" href="#main">
        Skip to main content
      </a>
      <header class="site-header">
        <p class="site-name">AgroEcosystemSim</p>
      </header>
      <main id="main" tabIndex={-1}>
        <h1>Florida Agroecosystem Farm Simulator</h1>
        <p>
          A farm management game about soils, water, crops and money in Florida, starting in Suwannee County. Begin by
          choosing the parcel of land you will farm.
        </p>
        <MapScreen loadPack={loadPack} loadData={loadData} />
      </main>
      <footer class="site-footer">
        <p>
          Source code under the MIT License.{' '}
          <a href="https://github.com/Imrobbailey2/AgroEcosystemSim">View the project on GitHub</a>.
        </p>
      </footer>
    </>
  );
}

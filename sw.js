/* Versioned, immutable offline snapshots. A new version is loaded and started as the site opens, behind
   its loading screen (js/loader.js); a page already in use keeps its version until the next open. */
const APP_VERSION = '0.100.0';
const THREE_VERSION = '0.185.1';
// Caches are origin-wide; isolate each project path before deleting old versions.
const CACHE_PREFIX = `bridge3d-${encodeURIComponent(new URL(self.registration.scope).pathname)}-`;
const SHELL_CACHE = `${CACHE_PREFIX}shell-v${APP_VERSION}`;
const VENDOR_CACHE = `${CACHE_PREFIX}vendor-three-${THREE_VERSION}`;
// The textured models (models/: the standard set for Lite FX, models/hd/ for full FX) are cached on
// first use and kept across app versions until the sets change: MODELS_VERSION is a hash of their
// list, models/manifest.json (tests/offline.test.mjs checks it and gives the new value).
const MODELS_VERSION = '8a0eb7ddd867';
const MODELS_CACHE = `${CACHE_PREFIX}models-${MODELS_VERSION}`;
// The areas' charts and grids (data/areas/, all but the start chart's previews.json, which is in the
// shell, and the Mediterranean's tiles, data/med/) are cached on first use, not at install, and kept
// across app versions until the data changes: AREAS_VERSION is a hash of those files
// (tests/offline.test.mjs checks it and gives the new value).
const AREAS_VERSION = 'e4e8406f60ff';
const AREAS_CACHE = `${CACHE_PREFIX}areas-${AREAS_VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './css/ecdis-console.css',
  './css/radar-console.css',
  './manifest.json',
  './assets/icon.svg',
  './js/loader.js',
  './js/main.js',
  './js/sim.js',
  './js/ecdis.js',
  './js/radar.js',
  './js/drag.js',
  './js/view3d.js',
  './js/berth3d.js',
  './js/wheelhouse3d.js',
  './js/cabin-light.js',
  './js/ship-light.js',
  './js/ship-yard.js',
  './js/yard/kit.js',
  './js/yard/container.js',
  './js/yard/gear.js',
  './js/yard/tanker.js',
  './js/yard/bulk.js',
  './js/yard/lng.js',
  './js/yard/coaster.js',
  './js/yard/passenger.js',
  './js/yard/cruise.js',
  './js/yard/ferry.js',
  './js/yard/craft.js',
  './js/yard/tug.js',
  './js/yard/trawler.js',
  './js/yard/pilot.js',
  './js/yard/barge.js',
  './js/cabin-fittings.js',
  './js/cabin-devices.js',
  './js/console-displays.js',
  './js/bridge-gauges.js',
  './js/poster.js',
  './js/poster-view.js',
  './js/models3d.js',
  './js/ownship3d.js',
  './js/weather3d.js',
  './js/aids3d.js',
  './js/cull3d.js',
  './js/occlusion-fan.js',
  './js/near-glow.js',
  './js/terrain3d.js',
  './js/land-cover.js',
  './js/cover3d.js',
  './js/horizon3d.js',
  './js/areas/areas.js',
  './js/areas/ocean.js',
  './js/areas/med.js',
  './js/areas/izmit.js',   // Gulf of Izmit passages
  './js/areas/suez.js',    // Suez Canal convoys and transits
  './js/canal.js',         // Suez Canal: the published sections over the grid
  './js/chart/geo.js',
  './js/chart/grid.js',
  './js/chart/s52.js',
  './js/chart/render.js',
  './js/chart/lights.js',
  './js/chart/iala.js',
  './js/chart/chart1.js',
  './js/route.js',
  './js/rebase.js',
  './js/bam.js',
  './js/alarm-log.js',
  './js/alarm-panel.js',
  './js/sound-out.js',
  './js/targets.js',
  './js/keel.js',
  './js/seakeeping.js',
  './js/heavy-weather.js',
  './js/heavy-panel.js',
  './js/windage.js',
  './js/mmg.js',
  './js/sea-waves.js',
  './js/sea-short.js',
  './js/sea3d.js',
  './js/rewind.js',
  './js/fx-watch.js',
  './js/sar.js',
  './js/sar-drill.js',
  './js/sar-pyro.js',
  './js/dwr.js',
  './js/sar3d.js',
  './js/exercise.js',
  './js/fog.js',
  './js/mob.js',
  './js/anchor.js',
  './js/berths.js',
  './js/fenders.js',
  './js/tugs.js',
  './js/berthing.js',
  './js/sounder.js',
  './js/steer-test.js',
  './js/handover.js',
  './js/compass-error.js',
  './js/almanac.js',
  './js/celestial.js',
  './js/celestial-drill.js',
  './js/emergency.js',
  './js/identify.js',
  './js/cyclone.js',
  './js/daylight.js',
  './js/cyclone-panel.js',
  './js/emergency-panel.js',
  './js/coastal-panel.js',
  './js/signals-panel.js',
  './js/pindex-panel.js',
  './js/chart/cyclone.js',
  // Manoeuvring and warning signals (Rule 34): the log and drill, and the 3D manoeuvring lights.
  './js/signals.js',
  './js/signals3d.js',
  // Parallel indexing.
  './js/pindex.js',
  './js/coastal.js',
  './js/sextant3d.js',
  './js/sextant-tool.js',
  './js/sea-trials.js',
  './js/emergency-steering.js',
  './js/start-chart.js',
  './js/setup-choices.js',
  './js/setup-drills.js',
  './js/setup-icons.js',
  './js/gmdss/satc.js',
  './js/gmdss/satc-panel.js',
  './js/gmdss/navtex.js',
  './js/gmdss/navtex-panel.js',
  './js/gmdss/med-services.js',
  './js/gmdss/dsc.js',
  './js/gmdss/vhf.js',
  './js/vts.js',
  './js/gmdss/dsc-panel.js',
  './js/fleet.js',
  './js/sounder-panel.js',
  './js/mob3d.js',
  './js/people-shape.js',
  './js/people3d.js',
  './js/mob-cinematic.js',
  './js/gear3d.js',
  './js/hsc3d.js',
  './js/tide.js',
  './js/fishing.js',
  './js/fleet-rules.js',
  './js/fleet-agents.js',
  './js/fishing3d.js',
  './js/replay.js',
  './js/voyage.js',
  './js/panes.js',
  './js/screens.js',
  './js/input.js',
  './js/controls.js',
  './js/steering.js',
  './js/faults.js',
  './js/vdr.js',
  './js/blind.js',
  './js/blind-viewer.js',
  './js/passage.js',
  './js/bank.js',
  './js/lamp.js',
  './js/lamp3d.js',
  './js/pilot.js',
  './js/heli.js',
  './js/heli-panel.js',
  './js/helideck.js',
  './js/heli3d.js',
  './js/pilot3d.js',
  './js/pilot-path.js',
  './js/flotsam.js',
  './js/telegraph-lever.js',
  './js/ais.js',
  './js/arpa.js',
  './js/target-symbols.js',
  './js/target-filter.js',
  './js/radar-readouts.js',
  './js/net/codec.js',
  './js/net/frame.js',
  './js/net/mirror.js',
  './js/net/clock.js',
  './js/net/vts-seat.js',
  './js/net/towline.js',
  './js/net/seats.js',
  './js/net/crew.js',
  './js/net/world.js',
  './js/net/bubbles.js',
  './js/net/warp.js',
  './js/net/regions.js',
  './js/net/session.js',
  './js/net/voice.js',
  './js/net/voice-worklet.js',
  './js/net/adpcm.js',
  './js/net/overview.js',
  './js/net/link.js',
  './js/net/ticker.js',
  './js/colreg/sim-core.js',
  './js/colreg/sim-world.js',
  './js/colreg/navigation.js',
  './js/colreg/encounter.js',
  './js/colreg/imazu.js',
  './js/colreg/lights.js',
  './js/colreg/scene.js',
  './js/colreg/ship-models.js',
  './js/colreg/debrief.js',
  './js/colreg/domain.js',
  './data/colreg-rules.json',
  './data/areas/previews.json',
  './THIRD_PARTY_NOTICES',
  './LICENSE'
];

const VENDOR_ASSETS = [
  './vendor/three/three.module.min.js',
  './vendor/three/three.core.min.js',
  './vendor/three/addons/controls/OrbitControls.js',
  './vendor/three/addons/loaders/GLTFLoader.js',
  './vendor/three/addons/utils/BufferGeometryUtils.js',
  './vendor/three/addons/utils/SkeletonUtils.js',
  './vendor/three/LICENSE'
];
// The terrain atlases (1.8 MB): only the full 3D asks for them (Lite FX never does), so they are cached
// on first use, in the shell cache of this version, and not at install.
const LAZY_ASSETS = [
  './assets/environment/surface-albedo-roughness.webp',
  './assets/environment/surface-normal-ao.webp'
];
const absolute = (path) => new URL(path, self.registration.scope).href;
const shellURLs = new Set([...APP_SHELL, ...LAZY_ASSETS].map(absolute));
const vendorURLs = new Set(VENDOR_ASSETS.map(absolute));
const MODELS_ROOT = absolute('./models/');
const AREAS_ROOT = absolute('./data/areas/');
// The Mediterranean's tiles (data/med/, js/areas/med.js): fetched as she nears them, kept with the areas.
const MED_ROOT = absolute('./data/med/');
const NAV_TIMEOUT_MS = 3500;
// Only the app's own pages fall back to the cached index; other documents load as themselves.
const ENTRY_URLS = new Set([absolute('./'), absolute('./index.html')]);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    const vendor = await caches.open(VENDOR_CACHE);
    const missing = [];
    for (const path of VENDOR_ASSETS) if (!await vendor.match(absolute(path))) missing.push(path);
    // Every file asked of the server itself (not the browser's HTTP cache, which may still hold the
    // last version's copy for a few minutes): one version, whole. The loading screen shows the count.
    // Each goes into this version's own cache as it comes (its body read, so the browser's few
    // connections to the server free up); a failed install leaves this version unused, and the next
    // activation clears its cache.
    const files = [...APP_SHELL.map((p) => [shell, p]), ...missing.map((p) => [vendor, p])];
    let next = 0, done = 0, told = 0;
    // Progress for the loading screen: a word that cannot be said is no reason to fail the install.
    const tell = async () => {
      told = done;
      try {
        for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
          c.postMessage({ type: 'INSTALL_PROGRESS', version: APP_VERSION, done, total: files.length });
        }
      } catch {}
    };
    await tell();
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        const [cache, path] = files[i];
        const response = await fetch(new Request(absolute(path), { cache: 'no-cache' }));
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
        await cache.put(absolute(path), response);
        done++;
        if (done === files.length || done - told >= 3) await tell();
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  })());
  // No skipWaiting here: an active page keeps its own matching module snapshot.
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, VENDOR_CACHE, MODELS_CACHE, AREAS_CACHE]);
    await Promise.all((await caches.keys()).filter((name) =>
      name.startsWith(CACHE_PREFIX) && !keep.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && ENTRY_URLS.has(url.origin + url.pathname)) event.respondWith(navigation(request));
  else if (vendorURLs.has(url.href)) event.respondWith(cacheFirst(request, VENDOR_CACHE));
  else if (shellURLs.has(url.href)) event.respondWith(cacheFirst(request, SHELL_CACHE));
  else if (url.href.startsWith(MODELS_ROOT) && !url.search) event.respondWith(cacheFirst(request, MODELS_CACHE));
  else if ((url.href.startsWith(AREAS_ROOT) || url.href.startsWith(MED_ROOT)) && !url.search) event.respondWith(cacheFirst(request, AREAS_CACHE));
});

async function cacheFirst(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response.ok && response.status === 200 && response.type === 'basic') await cache.put(request, response.clone());
    return response;
  } catch {
    return new Response('Offline asset unavailable', { status: 504 });
  }
}

async function navigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(absolute('./index.html'));
  if (hit) return hit;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), NAV_TIMEOUT_MS);
  try {
    const response = await fetch(request, { signal: abort.signal });
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) return response;
  } catch { /* fall through to the offline page */ }
  finally { clearTimeout(timer); }
  return new Response('<!doctype html><meta charset="utf-8"><title>Offline</title>' +
    '<h1>Bridge 3D is offline</h1><p>Reconnect once to complete installation.</p>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  // A first visit loaded the models before this worker controlled it: the worker caches the whole
  // set that FX level uses here, so that a failed fetch (offline meanwhile) never reaches the console.
  if (event.data?.type === 'CACHE_MODELS') event.waitUntil(cacheModels(event.data.set === 'hd' ? 'hd' : 'std'));
});

async function cacheModels(set) {
  const cache = await caches.open(MODELS_CACHE);
  const store = async (href) => {
    const response = await fetch(href);
    if (!response.ok || response.status !== 200 || response.type !== 'basic') return null;
    await cache.put(href, response.clone());
    return response;
  };
  try {
    const manifestURL = `${MODELS_ROOT}manifest.json`;
    const manifest = (await cache.match(manifestURL)) ?? (await store(manifestURL));
    if (!manifest) return;
    for (const entry of await manifest.json()) {
      // A ship built on the page (js/ship-yard.js) has no file to keep.
      if (entry.built) continue;
      const href = absolute(`./${(set === 'hd' && entry.hd?.file) || entry.file}`);
      if (href.startsWith(MODELS_ROOT) && !(await cache.match(href))) await store(href);
    }
  } catch { /* offline: the next online visit caches them on use */ }
}

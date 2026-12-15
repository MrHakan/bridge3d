// The loading screen. As the site opens it asks for a new version first and, when there is one, loads it
// and starts it before the app runs, so nobody works in an old copy (or half of one) of the site. Then it
// starts the app (main.js), and takes the screen away once the app is ready. A new version that takes
// over while the app's scripts load is caught by main.js before it starts (oneVersion there): its HTML
// and its version differ, or this page saw the takeover (<html data-taken-over>); and here, should the
// scripts not load at all for it (retried). A script that did not come (the network, not the code) is
// fetched again by a reload, at most once a minute (refetched).

/** The most the screen waits for the server's answer to "is there a new version?" (offline: at once). */
export const CHECK_MS = 6000;
/** The least time between two reloads for scripts that did not come. */
export const REFETCH_MS = 60000;
/** A script that did not come, as the browsers say it (Chromium, Firefox, Safari): not one that failed to run. */
const NOT_FETCHED = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;
/** A new version that stops coming in for this long is left for the next open; this version starts. */
export const STALL_MS = 12000;
/** And the most it waits for a new version in all. */
export const UPDATE_MS = 90000;
/** The most it waits for the page's start-up traffic to settle before the new version takes over. */
export const SETTLE_MS = 5000;

const screen = document.getElementById('boot');
const text = document.getElementById('boot-text');
const bar = document.getElementById('boot-bar');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Someone at the controls from the first touch: a version found later waits for the next open (main.js,
// registerWorker, reads this).
for (const type of ['pointerdown', 'keydown', 'wheel']) {
  addEventListener(type, () => { document.documentElement.dataset.used = '1'; }, { capture: true, once: true, passive: true });
}

function say(what, share = null) {
  if (text) text.textContent = what;
  if (!bar) return;
  bar.dataset.busy = share === null ? '1' : '0';
  bar.style.setProperty('--share', share === null ? '0' : String(Math.max(0, Math.min(1, share))));
}

/** The page's start-up traffic settled (SETTLE_MS at most), or `stop()`: the worker taking over now is not held up behind it. */
async function settled(stop) {
  let last = performance.now();
  const end = last + SETTLE_MS;
  const seen = new PerformanceObserver(() => { last = performance.now(); });
  seen.observe({ type: 'resource' });
  try {
    while (!stop() && performance.now() < end && (document.readyState !== 'complete' || performance.now() - last < 400)) await sleep(100);
  } finally {
    seen.disconnect();
  }
}

/**
 * A new version on the server: load it with this screen up and start it. Resolves true when the page is
 * reloading into it, false to start the version this page has.
 */
async function update() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return false;
  const sw = navigator.serviceWorker;
  const mark = () => { document.documentElement.dataset.takenOver = '1'; };
  // A first visit (no worker yet) came from the network, the newest there is. A page loaded past the worker
  // (a hard reload, a worker active already) is taken over by a newer one that claims it as it loads
  // (another tab's update): marked so, for main.js and retried() (a first visit's claim is its own version).
  if (!sw.controller) {
    // (Whether a worker was active as it loaded: asked now, heard at once, a claim that comes before the
    // answer not missed.)
    const had = sw.getRegistration().then((reg) => !!reg?.active, () => false);
    sw.addEventListener('controllerchange', () => {
      marking = had.then((h) => { if (h) mark(); });
      // (main.js waits for it too before it reads the mark: js/main.js oneVersion.)
      globalThis.bridge3dMarking = marking;
    }, { once: true });
    return false;
  }
  // A new version that takes over meanwhile (this page's ask, or another tab's) is the one to start: this
  // page reloads into it whatever else happened, never runs the old one under it.
  let changed = false;
  const taken = new Promise((done) => sw.addEventListener('controllerchange', () => {
    changed = true;
    mark();
    done(true);
  }, { once: true }));
  const reload = () => { location.reload(); return true; };
  const left = () => (changed ? reload() : false);
  const reg = await Promise.race([sw.getRegistration().catch(() => null), sleep(CHECK_MS).then(() => null)]);
  if (!reg) return left();
  let progress = performance.now(), version = '';
  sw.addEventListener('message', (e) => {
    const m = e.data;
    if (m?.type !== 'INSTALL_PROGRESS') return;
    progress = performance.now();
    version = typeof m.version === 'string' ? m.version.slice(0, 16) : '';
    say(`Loading the new version${version ? ` v${version}` : ''}: ${m.done} of ${m.total} files`, m.total ? m.done / m.total : null);
  });
  sw.startMessages();
  if (!reg.waiting) {
    say('Checking for a new version');
    await Promise.race([reg.update().catch(() => null), sleep(CHECK_MS), taken]);
  }
  if (!reg.waiting && !reg.installing) return left();
  if (!reg.waiting) say('Loading the new version');
  // Wait for it to be in, as long as it keeps coming.
  const t0 = performance.now();
  progress = t0;
  while (!reg.waiting && !changed) {
    const w = reg.installing;
    if (!w || w.state === 'redundant') return left();
    if (performance.now() - progress > STALL_MS || performance.now() - t0 > UPDATE_MS) return left();
    await sleep(100);
  }
  if (changed) return reload();
  say(`Starting the new version${version ? ` v${version}` : ''}`, 1);
  await settled(() => changed);
  // Asked once more if the first ask is not taken up (see main.js, registerWorker).
  for (let i = 0; i < 2 && !changed; i++) {
    reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
    await Promise.race([taken, sleep(4000)]);
  }
  return left();
}

/** The app is ready (any version of main.js has bridge3d.ready): the screen goes. */
async function shown() {
  while (!globalThis.bridge3d?.ready) {
    if (screen?.dataset.failed) return;
    await sleep(50);
  }
  if (!screen?.isConnected) return;
  screen.dataset.gone = '1';
  setTimeout(() => screen.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
}

function failed(err) {
  console.error('[boot]', err);
  say(`Bridge 3D could not start: ${err?.message ?? err}. Reload the page to try again.`, 0);
  screen?.setAttribute('data-failed', '1');
}
// main.js says so if its start fails after it loaded.
addEventListener('bridge3d:boot-failed', (e) => failed(e.detail));

/**
 * The app's scripts would not load while a new version took over (some of them came from each, and one
 * asked another for what it no longer has): the page reloads into the new version, once in this tab for
 * this page's version.
 */
/** The mark of a new version taken over while it is still being made (a claim heard, the answer to whether a worker was active not yet in): retried() waits for it. */
let marking = null;

function retried() {
  if (!document.documentElement.dataset.takenOver) return false;
  try {
    const key = `bridge3d.boot.retried.${document.querySelector('.brand .version')?.textContent.trim() ?? ''}`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
  } catch {
    return false;
  }
  console.warn('[boot] the app would not load as a new version took over: reloading');
  location.reload();
  return true;
}

/**
 * One of the app's scripts did not come (a dropped connection, a busy server): the page reloads to ask for
 * it again, at most once a minute in this tab, instead of saying it could not start.
 */
function refetched(err) {
  if (!(err instanceof TypeError) || !NOT_FETCHED.test(String(err.message))) return false;
  try {
    const key = 'bridge3d.boot.refetched', last = Number(sessionStorage.getItem(key)) || 0;
    if (Date.now() - last < REFETCH_MS) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  console.warn('[boot] a script of the app did not come: reloading', err.message);
  location.reload();
  return true;
}

update()
  .catch((err) => { console.warn('[boot] update check', err); return false; })
  .then((reloading) => {
    if (reloading) return;
    say('Loading the bridge');
    return import('./main.js').then(shown, async (err) => { await marking; if (!retried() && !refetched(err)) throw err; });
  })
  .catch(failed);

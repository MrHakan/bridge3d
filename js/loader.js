// The loading screen. As the site opens it asks for a new version first and, when there is one, loads it
// and starts it before the app runs, so nobody works in an old copy (or half of one) of the site. Then it
// starts the app (main.js), which takes the screen away once it is ready (bootScreen there).

/** The most the screen waits for the server's answer to "is there a new version?" (offline: at once). */
export const CHECK_MS = 6000;
/** A new version that stops coming in for this long is left for the next open; this version starts. */
export const STALL_MS = 12000;
/** And the most it waits for a new version in all. */
export const UPDATE_MS = 90000;

const screen = document.getElementById('boot');
const text = document.getElementById('boot-text');
const bar = document.getElementById('boot-bar');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function say(what, share = null) {
  if (text) text.textContent = what;
  if (!bar) return;
  bar.dataset.busy = share === null ? '1' : '0';
  bar.style.setProperty('--share', share === null ? '0' : String(Math.max(0, Math.min(1, share))));
}

/** The page's start-up traffic settled: the worker taking over now is not held up behind it. */
async function settled() {
  let last = performance.now();
  const seen = new PerformanceObserver(() => { last = performance.now(); });
  seen.observe({ type: 'resource' });
  while (document.readyState !== 'complete' || performance.now() - last < 400) await sleep(100);
  seen.disconnect();
}

/**
 * A new version on the server: load it with this screen up and start it. Resolves true when the page is
 * reloading into it, false to start the version this page has.
 */
async function update() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return false;
  const sw = navigator.serviceWorker;
  // A first visit (no worker yet) came from the network, the newest there is.
  if (!sw.controller) return false;
  const reg = await sw.getRegistration().catch(() => null);
  if (!reg) return false;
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
    await Promise.race([reg.update().catch(() => null), sleep(CHECK_MS)]);
  }
  const next = () => reg.waiting ?? reg.installing;
  if (!next()) return false;
  if (!reg.waiting) say('Loading the new version');
  // Wait for it to be in, as long as it keeps coming.
  const t0 = performance.now();
  progress = t0;
  while (!reg.waiting) {
    const w = reg.installing;
    if (!w || w.state === 'redundant') return false;
    if (performance.now() - progress > STALL_MS || performance.now() - t0 > UPDATE_MS) return false;
    await sleep(100);
  }
  say(`Starting the new version${version ? ` v${version}` : ''}`, 1);
  await settled();
  const taken = new Promise((done) => sw.addEventListener('controllerchange', () => done(true), { once: true }));
  // Asked once more if the first ask is not taken up (see main.js, registerWorker).
  for (let i = 0; i < 2; i++) {
    reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
    if (await Promise.race([taken, sleep(4000).then(() => false)])) {
      location.reload();
      return true;
    }
  }
  return false;
}

function failed(err) {
  console.error('[boot]', err);
  say(`Bridge 3D could not start: ${err?.message ?? err}. Reload the page to try again.`, 0);
  screen?.setAttribute('data-failed', '1');
}
// main.js says so if its start fails after it loaded.
addEventListener('bridge3d:boot-failed', (e) => failed(e.detail));

update()
  .catch((err) => { console.warn('[boot] update check', err); return false; })
  .then((reloading) => {
    if (reloading) return;
    say('Loading the bridge');
    return import('./main.js');
  })
  .catch(failed);

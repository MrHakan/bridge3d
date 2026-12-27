// Browser flows: setup dialog, both areas, ECDIS/radar/3D rendering, controls, layouts and offline start.
// Run with `npm run test:browser`; set BROWSER_EXECUTABLE_PATH to use a cached Chromium.
// BROWSER_ENGINE=firefox runs the Firefox smoke steps only (FIREFOX_STEPS); CI runs them after group 3.
import { chromium, firefox } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { serve } from './serve.mjs';

const root = new URL('..', import.meta.url).pathname;
const shots = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(shots, { recursive: true });

const srv = await serve(root);
const FIREFOX = process.env.BROWSER_ENGINE === 'firefox';
/** Firefox: the session, the three displays, the conning keys and the ECDIS and radar controls. */
const FIREFOX_STEPS = [
  'setup dialog starts an Istanbul Strait session',
  'Istanbul: chart, radar picture and 3D bridges render',
  'quick start: an area from the URL',
  'helm and telegraph answer the keyboard',
  'ECDIS controls: category, palette, range, pick report, settings',
  'radar controls and the ECDIS radar overlay',
];
const browser = FIREFOX ? await firefox.launch({
  // Headless Firefox on a runner finds no GL driver for WebGL; CI runs it headed under Xvfb (Mesa's
  // software GL) with BROWSER_HEADED=1.
  headless: !process.env.BROWSER_HEADED,
  // Silent as Chromium below, and a fake microphone that nothing asks for.
  firefoxUserPrefs: { 'media.volume_scale': '0.0', 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'webgl.force-enabled': true },
}) : await chromium.launch({
  executablePath: process.env.BROWSER_EXECUTABLE_PATH || undefined,
  // Silent: the fog signals and alarms must not sound through the speakers of the machine running
  // the tests (--disable-audio-output swaps in a fake output device; --mute-audio alone still opens the speakers).
  // A fake microphone (a beep) for the VHF voice, never the machine's; nothing asks for it.
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
});
// BROWSER_CPU_SLOW=4 runs every page on a CPU that many times slower, like CI's shared runner, so a
// step that only holds on a fast machine fails here first (pair it with BROWSER_TIMEOUT_SCALE=4).
const CPU_SLOW = Number(process.env.BROWSER_CPU_SLOW) || 0;
{
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}, ...rest) => {
    const ctx = await newContext(options, ...rest);
    // No service worker unless a step asks for one with serviceWorkers: 'allow' (the updates and offline steps):
    // the pages run as in a browser without them. Every module CI dropped (Failed to fetch dynamically imported
    // module) was asked for by a page under the worker and never reached its fetch event (status 0, no failed
    // request); in every context the suite opens the worker installs, takes the page over mid-boot and caches,
    // and its caches carried one step's files into the next. (Playwright's 'block' leaves register() resolving
    // to nothing, which the app's update check would trip on.)
    if (options.serviceWorkers !== 'allow') await ctx.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
    // Every page starts as if Lite FX had been offered already (js/fx-watch.js): CI's software renderer draws
    // Full slowly enough to be offered it, and the line would come and go under the steps. The step that tests
    // the offer opts in with sessionStorage's test.fxWatch.
    await ctx.addInitScript(() => {
      try { if (!sessionStorage.getItem('test.fxWatch')) localStorage.setItem('bridge3d.fxOffered', '1'); } catch { /* no storage */ }
    });
    // The FPS view keeps the conning panel under it: the steps give their orders at its keys. The step that tests
    // the panel folded away (a new visitor's, where there is a mouse) asks for it with ?conning=folded.
    await ctx.addInitScript(() => { try { localStorage.getItem('bridge3d.conning') ?? localStorage.setItem('bridge3d.conning', 'shown'); } catch { /* no storage */ } });
    if (CPU_SLOW > 1 && !FIREFOX) ctx.on('page', (p) => ctx.newCDPSession(p).then((s) => s.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOW })).catch(() => {}));
    return ctx;
  };
}
let failed = 0;
const errors = [];
// CI's software renderer runs the full bridge at a few frames per second, so the
// short waits that suit a desktop are stretched there (BROWSER_TIMEOUT_SCALE overrides).
const SLOW = Number(process.env.BROWSER_TIMEOUT_SCALE ?? (process.env.CI ? 4 : 1)) || 1;
const T = (ms) => ms * SLOW;
// BROWSER_GROUP=1–4 runs one of four groups of steps (CI runs them side by side, each well inside the
// job's timeout); unset, every step. A `group = n;` before a step puts it and the steps after it in group n:
// the groups are cut from CI's own step times (about 16 minutes each), every group's first step opens its own
// page, and the steps that go on on the page before them stay with it.
const GROUP = Number(process.env.BROWSER_GROUP) || 0;
// The 3D window's frame budget per FX tier (#159): draw calls and triangles of the whole scene, at night in the
// Istanbul Strait (the 3D window step) and in other waters, about 25 % over what it draws here. A software renderer (CI's, and the
// local default) loads a step fewer models than a GPU: the standard set in Full, none in Lite (js/view3d.js).
// A PR that needs more raises it and quotes tests/frame-time.mjs's numbers in its body (README → Frame time).
const FRAME_BUDGET = {
  full: { calls: 105, triangles: 780000 }, lite: { calls: 90, triangles: 170000 },
  // Off Singapore and Dover it is the marks and the ships that count, in fog how little there is to see.
  singapore: { calls: 95, triangles: 370000 }, dover: { calls: 80, triangles: 240000 }, fog: { calls: 50, triangles: 440000 }
};
let group = 1;

/**
 * The whole scene's draw calls and triangles once the models are in, against its budget (#159). CI's frame
 * times say nothing about a GPU; these do not depend on it.
 */
async function inBudget(page, name) {
  const drawn = await page.evaluate(async (wait) => {
    const v = bridge3d.view3d, s = bridge3d.session, held = s.paused, models = () => JSON.stringify([v.models?.loaded, v.models?.hdLoaded]);
    // Counted as the run begins and with the models in, on a slow machine as on a fast one: a software renderer takes
    // 15 to 30 s over them, and the scene without them is another (Lite FX has none there).
    s.paused = true;
    let last = models(), since = performance.now();
    for (const t0 = performance.now(); (performance.now() - since < 2000 || !(v.scene.lite || v.models?.loaded)) && performance.now() - t0 < wait;) {
      await new Promise((r) => setTimeout(r, 250));
      if (models() !== last) { last = models(); since = performance.now(); }
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // The sea is the dearest thing to draw: what may stand before it is drawn first, or its pixels are worked out for nothing.
    const isSea = (o) => !!o.material?.uniforms?.uDeep, solid = [];
    v.scene.scene.traverse((o) => { if (o.isMesh && ![o.material].flat().some((m) => m.transparent)) solid.push(o); });
    const sea = Math.min(...solid.filter(isSea).map((o) => o.renderOrder));
    const late = solid.filter((o) => !isSea(o) && o.renderOrder >= sea && o.name !== 'terrain' && !o.material.uniforms?.uZenith).map((o) => o.name || o.material.type);
    s.paused = held;
    return { calls: v.renderInfo.calls, triangles: v.renderInfo.triangles, models: v.models?.loaded, lite: v.scene.lite, sea, late };
  }, T(60000));
  console.log(`  ${name}: ${drawn.calls} calls, ${Math.round(drawn.triangles / 1000)} thousand triangles, ${drawn.models} models`);
  assert.ok(drawn.lite || drawn.models > 0, `the ${name} scene has its models in`);
  assert.ok(drawn.sea > 0 && !drawn.late.length, `drawn no sooner than the sea (${drawn.sea}): ${drawn.late.slice(0, 5)}`);
  const budget = FRAME_BUDGET[name];
  assert.ok(drawn.calls <= budget.calls && drawn.triangles <= budget.triangles,
    `${name} draws ${drawn.calls} calls and ${drawn.triangles} triangles (${drawn.models} models), over its budget of ${budget.calls} and ${budget.triangles}`);
  return drawn;
}

/** Waits until `fn` is true in the page, asking it again and again from here: a page too busy to run its timers still answers. */
async function pageUntil(page, fn, timeout) {
  for (const end = Date.now() + timeout; ;) {
    if (await page.evaluate(fn)) return;
    if (Date.now() > end) throw new Error(`not so within ${timeout} ms: ${fn}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function step(name, fn) {
  // ONLY=<a|b|c> runs just the steps whose name contains one of them (each must open its own page).
  if (process.env.ONLY && !process.env.ONLY.split('|').some((o) => name.includes(o)) && name !== 'no page errors') return;
  if (FIREFOX ? !FIREFOX_STEPS.includes(name) && name !== 'no page errors' : GROUP && group !== GROUP && name !== 'no page errors') return;
  const t0 = Date.now();
  try {
    await fn();
    console.log(`✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    failed++;
    // The message as it is now (a wait may have added what it saw after the error was made) and the frames.
    const frames = String(err?.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    console.error(`✖ ${name}\n${err?.message ?? err}${frames ? `\n${frames}` : ''}`);
  }
}

/**
 * Screenshots are artifacts, not checks: on CI's software renderer a busy
 * full-bridge page can take longer than Playwright's default to capture.
 */
async function shot(page, name) {
  try { await page.screenshot({ path: `${shots}${name}`, timeout: 60000 }); }
  catch (err) { console.warn(`  (screenshot ${name} skipped: ${String(err.message).split('\n')[0]})`); }
}

// Scaled like every other wait: CI's runner once took more than a minute to start a page with no 3D.
const ready = (page) => page.waitForFunction(() => globalThis.bridge3d?.ready && globalThis.bridge3d.session, null, { timeout: T(60000) });
// Opens a URL from a blank page and waits for the DOM only: on a slow CI runner the outgoing
// page's 3D render loop (SwiftShader) can hold the load event past Playwright's 30 s default.
// Each caller then waits for the app itself with ready().
// A session started from the setup dialog opens with its briefing; start the exercise from it.
async function startBriefed(page) {
  await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
  await page.click('#brief-start');
  await page.waitForFunction(() => bridge3d.session && !bridge3d.session.paused && bridge3d.phase === 'run', null, { timeout: T(10000) });
}

// A step in contexts of its own lets the main page go first: on CI's software renderer the bridge the step
// before left running there starved the new tabs (a muster dialog not open in two minutes, a click that
// waited as long, a station's wheel order not seen in 80 s).
const letGo = (page) => page.goto('about:blank').catch(() => {});
/** New session keeps its drills under tabs (js/setup-drills.js): opens the tab with the drill's row. */
async function drillTab(page, name) {
  const tab = await page.evaluate((n) => document.querySelector(`#setup [data-choice="${n}"]`)?.closest('[data-drill-panel]')?.dataset.drillPanel, name);
  if (tab) await page.click(`#setup [data-drill-tab="${tab}"]`);
}

/** Presses an entry of the app bar's Tools menu. */
async function tool(page, id) {
  await page.click('#btn-tools');
  await page.click(id);
}

// Lite FX unless the URL says otherwise: on the software renderer a picture in Full takes four times as long (0.9 s
// against 0.2 s here, more on CI), and the steps that are about it ask for it with fx=full. `fx: null` leaves it unsaid.
async function open(page, url, { fx = 'lite' } = {}) {
  if (fx && !/[?&]fx=/.test(url)) url += `${url.includes('?') ? '&' : '?'}fx=${fx}`;
  await page.goto('about:blank');
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
}

/** Distinct colours and non-background pixels inside a canvas (sampled). */
const canvasStats = (page, sel, bg = null) => page.evaluate(([sel, bg]) => {
  const c = document.querySelector(sel);
  const ctx = c.getContext('2d');
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const colours = new Set();
  let lit = 0;
  for (let i = 0; i < data.length; i += 4 * 7) {
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    colours.add(key);
    if (bg && data[i] > 150 && data[i + 1] > 100 && data[i + 2] < 120) lit++;
  }
  return { colours: colours.size, lit, w: c.width, h: c.height };
}, [sel, bg]);

try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  context.setDefaultTimeout(T(30000));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  // Firefox reports each of the old page's unsettled promises when a test navigates away; the page did
  // nothing wrong.
  page.on('console', (m) => { if (m.type() === 'error' && !(FIREFOX && /Navigated away from page/.test(m.text()))) errors.push(`console: ${m.text()}`); });
  // A page that reloaded for a module that did not come (js/loader.js refetched, js/main.js refetch3d) goes
  // on, but the run says so at the end: what drops them on CI is not known yet.
  const refetches = [];
  page.on('console', (m) => { if (m.type() === 'warning' && /did not come: reloading/.test(m.text())) refetches.push(m.text().slice(0, 400)); });
  // A script or module that never arrived (not a page's own abort on leaving): logged, so a step that
  // times out on CI says why.
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    if (/\.(m?js|json)$/.test(new URL(r.url()).pathname) && !/ERR_ABORTED/.test(why)) console.log(`  (request failed: ${r.url()} ${why})`);
  });

  await step('setup dialog starts an Istanbul Strait session', async () => {
    // A new visitor's own FX (Full), for this step and the two that go on on its page.
    await open(page, srv.url, { fx: null });
    await page.waitForSelector('#setup[open]');
    // The areas are frames on the start chart: Istanbul's over the Bosphorus, north-east of Çanakkale's.
    await page.waitForSelector('#area-chart.on-chart');
    const box = async (id) => page.locator(`.area-card:has(input[value="${id}"])`).boundingBox();
    const [ist, can] = [await box('istanbul'), await box('canakkale')];
    assert.ok(ist.x > can.x + can.width && ist.y < can.y, 'Istanbul north-east of Çanakkale');
    // Istanbul for a new visitor.
    assert.match(await page.textContent('#area-caption'), /Bosphorus/);
    // A radio group: the arrow keys move the choice and the caption follows.
    await page.focus('input[name="area"][value="istanbul"]');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(() => document.querySelector('#setup-form').elements.area.value), 'med');
    assert.match(await page.textContent('#area-caption'), /whole Mediterranean/);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.querySelector('#setup-form').elements.area.value), 'istanbul');
    assert.match(await page.textContent('#area-caption'), /Bosphorus/);
    // The short choices: icon buttons, a radio group each; the select behind them follows.
    const [first, second] = await page.$eval('#setup select[name="visibility"]', (s) => [s.options[0].value, s.options[1].value]);
    await page.focus(`[data-choice="visibility"] .choice[data-value="${first}"]`);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.inputValue('#setup select[name="visibility"]'), second);
    assert.equal(await page.getAttribute(`[data-choice="visibility"] .choice[data-value="${second}"]`, 'aria-checked'), 'true');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.inputValue('#setup select[name="visibility"]'), first);
    // A drill's full wording under its row.
    await drillTab(page, 'navtex');
    await page.click('[data-choice="navtex"] .choice[data-value="warning"]');
    assert.match(await page.textContent('#choice-navtex-note'), /\w{4}/);
    // The drills' tabs: the radio tab counts the drill chosen, and the line beside the tabs names it.
    assert.equal(await page.textContent('[data-drill-tab="radio"] .drill-count'), '1');
    assert.match(await page.textContent('#drill-on'), /NAVTEX/);
    await page.click('[data-choice="navtex"] .choice[data-value="off"]');
    assert.equal(await page.isVisible('[data-drill-tab="radio"] .drill-count'), false);
    assert.match(await page.textContent('#drill-on'), /None chosen/);
    // Spoken alerts: a switch, kept in this browser.
    await page.click('.setup-switch:has([name="voice"])');
    assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.voice')), 'off');
    await page.click('.setup-switch:has([name="voice"])');
    assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.voice')), 'on');
    // Sound: every sound, kept in this browser; the conning panel says when it is off.
    await page.click('.setup-switch:has([name="sound"])');
    assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.sound')), 'off');
    assert.equal(await page.isVisible('#sound-note'), true);
    await page.click('.setup-switch:has([name="sound"])');
    assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.sound')), 'on');
    assert.equal(await page.isVisible('#sound-note'), false);
    await page.click('.area-card:has(input[value="istanbul"])');
    await page.selectOption('select[name="ship"]', 'coaster');
    await page.click('[data-choice="daylight"] .choice[data-value="day"]');
    // One drill a run: the anchoring drill turns the man overboard drill off, and the other way round.
    await drillTab(page, 'mob');
    await page.click('[data-choice="mob"] .choice[data-value="drill"]');
    await drillTab(page, 'anchor');
    await page.click('[data-choice="anchor"] .choice[data-value="drill"]');
    assert.equal(await page.inputValue('select[name="mob"]'), 'off');
    await drillTab(page, 'mob');
    await page.click('[data-choice="mob"] .choice[data-value="drill"]');
    assert.equal(await page.inputValue('select[name="anchor"]'), 'off');
    await page.click('[data-choice="mob"] .choice[data-value="off"]');
    await page.click('#setup button[type="submit"]');
    await ready(page);
    await startBriefed(page);
    const s = await page.evaluate(() => ({ area: bridge3d.area.id, ship: bridge3d.session.shipLabel, name: document.querySelector('#area-name').textContent }));
    assert.equal(s.area, 'istanbul');
    assert.equal(s.name, 'Istanbul Strait');
    assert.match(s.ship, /General cargo/);
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*OpenStreetMap/i);
  });

  await step('Istanbul: chart, radar picture and 3D bridges render', async () => {
    // Like the other areas' first look, on CI's scale: a busy runner draws its first frames slowly.
    await page.waitForFunction(() => bridge3d.radar.sweep > 200 || bridge3d.frames > 400, null, { timeout: T(60000) }).catch(async (err) => {
      err.message += `\n  seen: ${await page.evaluate(() => JSON.stringify({ sweep: bridge3d.radar.sweep, frames: bridge3d.frames, phase: bridge3d.phase })).catch(() => '?')}`;
      throw err;
    });
    const chart = await canvasStats(page, '#ecdis-panel canvas');
    assert.ok(chart.colours > 12, `chart colours ${chart.colours}`);
    const radar = await canvasStats(page, '#radar-canvas', true);
    assert.ok(radar.lit > 40, `radar echo pixels ${radar.lit}`);
    const v = await page.evaluate(() => ({ failed: bridge3d.view3d?.failed, bridges: !!bridge3d.view3d?.scene.scene.getObjectByName('chart-bridges'), ships: bridge3d.view3d?.ships, traffic: bridge3d.session.traffic.ships.filter((s) => s.alive !== false).length }));
    assert.equal(v.failed, false);
    assert.ok(v.bridges, 'charted bridges built in 3D');
    assert.ok(v.ships > 0 && Math.abs(v.ships - v.traffic) <= 1, `3D ships ${v.ships} vs traffic ${v.traffic}`);
    const terrain = await page.evaluate(async () => {
      const mesh = bridge3d.view3d?.world?.group?.getObjectByName('terrain');
      const tm = mesh?.userData?.terrainMaterial;
      if (tm?.ready) await tm.ready;
      return tm ? { patched: !!mesh.material?.userData?.terrainPatched, loaded: tm.loaded, hd: tm.hd, style: tm.style } : null;
    });
    assert.deepEqual(terrain, { patched: true, loaded: true, hd: true, style: 'istanbul' });
    // The towns and woods of the area's land cover, near and far, in shaders the browser takes.
    const cover = await page.evaluate(() => {
      const { scene, renderer } = bridge3d.view3d.scene, group = scene.getObjectByName('land-cover');
      const drawn = Object.fromEntries((group?.children ?? []).map((m) => [m.name, m.visible ? m.count : 0]));
      return { drawn, failed: renderer.info.programs.filter((p) => p.diagnostics && !p.diagnostics.runnable).map((p) => p.name) };
    });
    assert.ok(cover.drawn['cover-walls-far'] > 500 && cover.drawn['cover-crowns-far'] > 100, `towns and woods in view: ${JSON.stringify(cover.drawn)}`);
    assert.deepEqual(cover.failed, []);
    await shot(page, 'istanbul-bridge.png');
  });

  await step('3D window: wheelhouse, own deck, light sightlines and Lite FX', async () => {
    const counts = [];
    for (const lite of [false, true]) {
      await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&daylight=night&fx=${lite ? 'lite' : 'full'}`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
      const drawn = await inBudget(page, lite ? 'lite' : 'full');
      // The sea of Full FX in place of colreg3d's water (js/sea3d.js), one or the other; its wave tiles drawn and not blank.
      const sea = await page.evaluate(() => {
        const v = bridge3d.view3d, r = v.scene.renderer, seas = [], px = new Uint16Array(4 * 64);
        v.scene.scene.traverse((o) => { if (o.isMesh && o.material?.uniforms?.uDeep) seas.push([o.name, o.visible]); });
        const mesh = v.scene.scene.getObjectByName('sea'), tile = mesh?.material.uniforms.uSlope1.value?.renderTarget;
        if (tile) r.readRenderTargetPixels(tile, 0, 0, 8, 8, px, undefined, 1);
        return { fine: v.fineSea, seas, waves: new Set(px).size, foam: v.scene.scene.getObjectByName('weather-whitecaps')?.visible };
      });
      assert.equal(sea.fine, !lite);
      assert.deepEqual(sea.seas.filter(([, on]) => on).map(([name]) => name), lite ? ['', ''] : ['sea', 'sea-round'], JSON.stringify(sea.seas));
      if (!lite) assert.ok(sea.waves > 40 && !sea.foam, `the wave tile has waves in it: ${JSON.stringify(sea)}`);
      const result = await page.evaluate(() => {
        const v = bridge3d.view3d, { THREE, scene, camera } = v.scene;
        const cabin = scene.getObjectByName('wheelhouse'), hull = scene.getObjectByName('ownship-near');
        if (!cabin?.visible || !hull?.visible || cabin.parent !== hull.parent) return null;
        bridge3d.session.paused = true;
        // Aim one aid through a real mullion, not just through the empty pane.
        // The second ray slopes down into the container stacks.
        const origin = camera.position.clone();
        const aim = (x, y) => cabin.localToWorld(new THREE.Vector3(x, y, 1)).sub(origin).normalize();
        const ray = new THREE.Raycaster(origin, aim(0.86 / 2.06, 0));
        const lights = v.aids.lights.slice(0, 2);
        for (const [i, light] of lights.entries()) {
          light.owner.floating = false;
          light.sprite.position.copy(origin).addScaledVector(i ? aim(0, -0.18) : ray.ray.direction, 100);
          light.sight = -1;
        }
        // (The model's own meshes: the overhead repeaters' group is the same in both.)
        const triangles = (group) => group.children.reduce((n, m) => n + (m.geometry?.index?.count ?? 0) / 3, 0);
        return { layout: bridge3d.layout, lite: v.scene.lite, atEye: cabin.getWorldPosition(new THREE.Vector3()).distanceTo(origin) < 0.001,
          hitsFrame: ray.intersectObject(cabin).length > 0, cabin: triangles(cabin), hull: triangles(hull) };
      });
      assert.ok(result?.atEye && result.hitsFrame, 'ship-fixed wheelhouse at the eye, with a mullion ahead');
      assert.equal(result.layout, 'window');
      assert.equal(result.lite, lite);
      // (Six lights a frame have their sight line worked out, and a slow runner draws a frame in some 4 s: 40 s were
      // not enough for the turn of these two on #197.)
      await pageUntil(page, () => bridge3d.view3d.aids.lights.slice(0, 2).every((l) => l.sight !== -1), T(40000));
      assert.deepEqual(await page.evaluate(() => bridge3d.view3d.aids.lights.slice(0, 2).map((l) => l.sight)), [1, 0], 'cargo blocks light, frames do not');
      // A light still seen past a mullion glows on either side of it, never on it (js/near-glow.js).
      const glow = await page.evaluate(async () => {
        const v = bridge3d.view3d, { THREE, scene, camera, renderer } = v.scene;
        // The built-in mesh and points glows (the dan buoys', a points cloud) compile with the depth patch too.
        const { nearGlow } = await import('/js/near-glow.js');
        const extra = [
          new THREE.Mesh(new THREE.PlaneGeometry(4, 4), nearGlow(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }))),
          new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), nearGlow(new THREE.PointsMaterial({ size: 4, depthWrite: false })))
        ];
        for (const o of extra) { o.position.copy(camera.position).add(new THREE.Vector3(0, 0, -50).applyQuaternion(camera.quaternion)); scene.add(o); }
        const cabin = scene.getObjectByName('wheelhouse'), origin = camera.position.clone();
        const aim = (x) => cabin.localToWorld(new THREE.Vector3(x, 0, 1)).sub(origin).normalize();
        const lights = v.aids.lights.slice(0, 2);
        const keep = lights.map((l) => [l.sprite.visible, l.sprite.material.opacity, l.sprite.scale.x]);
        const gl = renderer.getContext(), size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const shine = (sprite) => {
          const q = sprite.position.clone().project(camera);
          const x = Math.round((q.x + 1) / 2 * size.x), y = Math.round((q.y + 1) / 2 * size.y), px = new Uint8Array(4);
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return px[0] + px[1] + px[2];
        };
        for (const [i, l] of lights.entries()) {
          l.sprite.position.copy(origin).addScaledVector(aim(0.86 / 2.06 + (i ? 0.12 : 0)), 1500);
          l.sprite.visible = true;
          l.sprite.material.opacity = 1;
          l.sprite.scale.setScalar(40);
        }
        renderer.render(scene, camera);
        const out = lights.map((l) => shine(l.sprite));
        out.push(renderer.info.programs.filter((p) => p.diagnostics && !p.diagnostics.runnable).length);
        for (const o of extra) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
        lights.forEach((l, i) => { [l.sprite.visible, l.sprite.material.opacity] = keep[i]; l.sprite.scale.setScalar(keep[i][2]); });
        return out;
      });
      assert.ok(glow[1] > 200 && glow[0] < 80, `glow hidden by the mullion, shown in the pane: ${glow}`);
      assert.equal(glow[2], 0, 'every glow program compiled');
      counts.push({ ...result, drawn });
      await page.keyboard.press('b');
      await page.waitForFunction(() => !bridge3d.view3d.scene.scene.getObjectByName('wheelhouse').visible, null, { timeout: T(10000) });
      assert.ok(await page.evaluate(() => bridge3d.view3d.scene.scene.getObjectByName('ownship-near').visible));
    }
    assert.ok(counts[1].cabin < counts[0].cabin && counts[1].hull < counts[0].hull, 'Lite reduces both models');
    assert.ok(counts[1].drawn.triangles < counts[0].drawn.triangles, `Lite draws fewer triangles: ${counts[1].drawn.triangles} against ${counts[0].drawn.triangles}`);
  });

  await step('3D window: the console shows the ECDIS to port and the radar to starboard', async () => {
    for (const lite of [false, true]) {
      await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&precip=rain&fx=${lite ? 'lite' : 'full'}`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2 && bridge3d.view3d.consoleShown, null, { timeout: T(20000) });
      // The rain and the wipers are on the forward windows, not over the screen: on the wheelhouse, depth-tested,
      // ahead of the eye and above the console.
      const wet = await page.evaluate(() => {
        const g = bridge3d.view3d.scene.scene.getObjectByName('weather-glass');
        const c = bridge3d.view3d.scene.scene.getObjectByName('console-displays');
        const at = g.getWorldPosition(c.position.clone()), eye = g.parent.getWorldPosition(c.position.clone());
        const dc = c.getWorldPosition(c.position.clone());
        return { parent: g.parent.name, visible: g.visible, depthTest: g.material.depthTest, ahead: at.distanceTo(eye), above: at.y - dc.y };
      });
      assert.deepEqual({ parent: wet.parent, visible: wet.visible, depthTest: wet.depthTest }, { parent: 'wheelhouse', visible: true, depthTest: true });
      assert.ok(wet.ahead > 1.5 && wet.ahead < 3 && wet.above > 0.4, JSON.stringify(wet));
      await page.evaluate(() => bridge3d.view3d.setLook({ yaw: 0, pitch: -22, fov: 48 }));
      assert.deepEqual(await page.evaluate(() => ({ yaw: bridge3d.view3d.look.yaw, pitch: bridge3d.view3d.look.pitch, fov: bridge3d.view3d.look.fov })),
        { yaw: 0, pitch: -22, fov: 48 });
      // With neither station on the page, the chart and the PPI are drawn for the console and copied in:
      // each picture area has many colours (a blank glass with its NO PICTURE caption has a few).
      // Asked for from here, not by a timer in the page: a page busy with its frames is slow to run those.
      const displays = () => page.evaluate(() => {
        const mesh = bridge3d.view3d.scene.scene.getObjectByName('console-displays');
        const [ecdis, radar] = (mesh?.material ?? []).map((m) => m.map.image);
        if (!ecdis?.width || !radar?.width) return null;
        // Colours in a picture area of a display (in its 1024-wide units).
        const colours = (cv, x, y, w, h) => {
          const k = cv.width / 1024;
          const d = cv.getContext('2d').getImageData(Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)).data;
          const set = new Set();
          for (let i = 0; i < d.length; i += 4) set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
          return set.size;
        };
        const out = { ecdis: colours(ecdis, 40, 90, 620, 440), radar: colours(radar, 296, 100, 440, 440), lite: bridge3d.view3d.scene.lite, w: [ecdis.width, radar.width], detail: bridge3d.view3d.consoleDetail };
        return { ...out, frames: bridge3d.view3d.renders };
      });
      const pictures = async () => {
        for (const end = Date.now() + T(15000); ;) {
          const out = await displays();
          if (out?.ecdis > 150 && out.radar > 150) return out;
          assert.ok(Date.now() < end, `the displays have no pictures: ${JSON.stringify(out)}`);
          await page.waitForTimeout(250);
        }
      };
      const seen = await pictures();
      assert.equal(seen.lite, lite);
      assert.deepEqual(seen.w, lite ? [512, 512] : [1024, 1024]);
      // A close-up on each display: she steps up to it and looks square on, in the wheelhouse (not the
      // binoculars), its texture twice the size.
      for (const which of ['ecdis', 'radar']) {
        await page.evaluate((w) => bridge3d.view3d.closeUp(w), which);
        await page.waitForFunction((w) => bridge3d.view3d.consoleDetail === w, which, { timeout: T(10000) });
        const close = await page.evaluate(() => ({ ...bridge3d.view3d.look, shown: bridge3d.view3d.consoleShown, bino: bridge3d.view3d.binocular, overlay: !document.querySelector('#bino').hidden }));
        assert.ok(close.fov < 32 && close.pitch < -10 && close.shown && !close.bino && !close.overlay, JSON.stringify(close));
        const big = await pictures();
        assert.equal(big.w[which === 'ecdis' ? 0 : 1], lite ? 1024 : 2048);
      }
      // The binoculars take the wheelhouse away: nothing more is drawn for it, and the view is out of the window.
      await page.keyboard.press('b');
      await page.waitForFunction(() => !bridge3d.view3d.consoleShown, null, { timeout: T(10000) });
      assert.ok(await page.evaluate(() => bridge3d.view3d.binocular && bridge3d.view3d.look.pitch > -10));
    }
  });

  await step('Full FX too slow: the 3D view offers Lite once, and the URL\'s FX wins', async () => {
    // Every page here starts as offered already (the context's init script): this step opts in.
    await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=full`);
    await ready(page);
    await page.evaluate(() => { sessionStorage.setItem('test.fxWatch', '1'); localStorage.removeItem('bridge3d.fx'); localStorage.removeItem('bridge3d.fxOffered'); });
    try {
      // A URL FX is a choice made: nothing watches the frames.
      await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=full`);
      await ready(page);
      assert.deepEqual(await page.evaluate(() => [bridge3d.fxWatch, bridge3d.lite]), [null, false]);
      // No choice made: 15 s of frames at 20 a second (fed here; CI's software renderer may get there by itself).
      await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4`, { fx: null });
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
      assert.equal(await page.evaluate(() => bridge3d.lite), false);
      await page.evaluate(() => { for (let i = 0; i < 400 && bridge3d.fxWatch; i++) bridge3d.watchFx(50); });
      await page.waitForSelector('#fx-offer:not([hidden])', { timeout: T(5000) });
      assert.match(await page.textContent('#fx-offer-text'), /^The 3D view runs at \d+ frames a second here\.$/);
      assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.fxOffered')), '1');
      // Lite FX: the page reloads in Lite, and is not offered it again.
      await Promise.all([page.waitForEvent('domcontentloaded', { timeout: T(30000) }), page.click('#fx-offer-lite')]);
      await ready(page);
      assert.deepEqual(await page.evaluate(() => [bridge3d.lite, document.documentElement.dataset.fx, localStorage.getItem('bridge3d.fx'), bridge3d.fxWatch, document.querySelector('#fx-offer').hidden]),
        [true, 'lite', 'lite', null, true]);
    } finally {
      await page.evaluate(() => { sessionStorage.removeItem('test.fxWatch'); localStorage.removeItem('bridge3d.fx'); localStorage.setItem('bridge3d.fxOffered', '1'); }).catch(() => {});
    }
  });

  await step('3D window: what floats past gives its geometry back once it is gone; the sounder\'s trace stands while paused', async () => {
    await open(page, `${srv.url}?area=istanbul&ship=container&seed=5&layout=window&daylight=day&fx=lite`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(60000) });
    const left = await page.evaluate(async () => {
      const s = bridge3d.session, v = bridge3d.view3d, mem = v.scene.renderer.info.memory;
      const until = (n) => new Promise((r) => { const end = v.renders + n, look = () => (v.renders >= end ? r() : requestAnimationFrame(look)); look(); });
      const show = (list) => Object.defineProperty(s, 'flotsam', { configurable: true, writable: true, value: list });
      s.paused = true;
      const h = s.own.heading * Math.PI / 180, out = {};
      let id = 9000;
      for (const kind of ['container', 'oil', 'ewmb', 'debris', 'fogbank']) {
        const one = async () => {
          show([{ id: id++, kind, e: s.own.e + Math.sin(h) * 400, n: s.own.n + Math.cos(h) * 400, heading: 0 }]);
          await until(2);
          const shown = mem.geometries;
          show([]);
          await until(2);
          return [shown, mem.geometries];
        };
        // The first of a kind may bring what is kept for the next (a shared sprite's): from the second on, no more.
        // The count is the whole scene's: a ship or a mark the sea's motion swings into the picture meanwhile adds
        // to it too, once. What floats past and stays adds every time, so three more are asked for before it is said.
        let more = 0, drawn = false;
        for (let round = 0; round < 4; round++) {
          const [, base] = await one();
          let shown = 0, now = 0;
          for (let i = 0; i < 3; i++) [shown, now] = await one();
          more = now - base;
          drawn ||= shown > base;
          if (!more) break;
        }
        out[kind] = { more, drawn };
      }
      return out;
    });
    for (const [kind, r] of Object.entries(left)) assert.equal(r.more, 0, `${kind}: geometries kept of three gone: ${JSON.stringify(left)}`);
    for (const kind of ['container', 'oil', 'ewmb', 'debris']) assert.ok(left[kind].drawn, `${kind} was drawn: ${JSON.stringify(left)}`);
    // The overhead repeaters' canvas, over more than two soundings' time of the window's clock.
    const still = await page.evaluate(async () => {
      const face = bridge3d.view3d.scene.scene.getObjectByName('wheelhouse').getObjectByName('overhead-face').material.map.image;
      const read = () => face.getContext('2d').getImageData(0, 0, face.width, face.height).data.slice();
      const a = read();
      await new Promise((r) => setTimeout(r, 5000));
      const b = read();
      let n = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
      return { size: a.length, changed: n };
    });
    assert.equal(still.changed, 0, `the repeaters while paused: ${JSON.stringify(still)}`);
    await page.evaluate(() => { bridge3d.session.paused = false; });
  });

  group = 3;
  await step('FPS view: the conning panel folded away, its readings on the bridge\'s own instruments, no bar over the view; 0 brings it back', async () => {
    await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=lite&conning=folded`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
    const seen = () => page.evaluate(() => {
      const shown = (s) => !!document.querySelector(s)?.getClientRects().length, host = document.querySelector('#stations'), view = document.querySelector('#window-panel');
      return { readings: ['#c-helm', '#c-engine', '#c-fog', '#c-hdg', '#c-sog', '#c-roll'].map(shown), corner: ['.passage-row', '#sound-note', '.condition-btns'].some(shown), ground: getComputedStyle(document.querySelector('#conning')).backgroundColor, full: view.getBoundingClientRect().bottom > host.getBoundingClientRect().bottom - 12, pressed: document.querySelector('#btn-conning').getAttribute('aria-pressed') };
    });
    const none = Array(6).fill(false), all = Array(6).fill(true);
    // Nothing in the corner either: no passage panel, no sound note (R says it on the status line).
    await page.keyboard.press('r');
    assert.deepEqual(await seen(), { readings: none, corner: false, ground: 'rgba(0, 0, 0, 0)', full: true, pressed: 'false' });
    // A new status line shows low in the view, then goes.
    const line = () => page.evaluate(() => { const el = document.querySelector('#status'), r = el.getBoundingClientRect(); return { text: el.textContent, fresh: el.dataset.fresh, centred: Math.abs(r.x + r.width / 2 - innerWidth / 2) < 2, seen: Number(getComputedStyle(el).opacity) }; });
    assert.match((await line()).text, /^Sound off: R/);
    assert.ok((await line()).centred);
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#status')).opacity) > 0.9, null, { timeout: T(4000), polling: 50 });
    await page.waitForFunction(() => { const el = document.querySelector('#status'); return el.dataset.fresh === 'false' && Number(getComputedStyle(el).opacity) < 0.1; }, null, { timeout: T(15000), polling: 100 });
    await page.keyboard.press('r');
    // Orders go by the keys, and the instruments are fed what the panel would show.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('f');
    // (The programme is set once the key rests.)
    await page.waitForFunction(() => bridge3d.session.fog.programme === 'way', null, { timeout: T(5000) });
    const fed = await page.evaluate(() => { const f = bridge3d.consoleFeed(), s = bridge3d.session.sensors(); return { helm: f.helm, fog: f.fog.programme, next: Number.isFinite(f.fog.next), sog: Math.abs(f.sog - s.sog) < 0.2, order: f.engineOrder === s.engineOrder, roll: Number.isFinite(f.roll) && Math.abs(f.roll) < 40, draught: f.draftAft === s.draftAft }; });
    assert.deepEqual(fed, { helm: 5, fog: 'way', next: true, sog: true, order: true, roll: true, draught: true });
    await page.keyboard.press('0');
    const back = await seen();
    assert.deepEqual([back.readings, back.corner, back.full, back.pressed], [all, true, false, 'true']);
    assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.conning')), 'shown');
    // With a mouse there is no bar over the view: 0 folds it again.
    assert.equal(await page.isVisible('#look-bar'), false);
    await page.keyboard.press('0');
    assert.deepEqual((await seen()).readings, none);
    // The other layouts keep it, and the bar.
    await page.keyboard.press('1');
    assert.deepEqual((await seen()).readings, all);
    assert.equal(await page.isVisible('#look-bar'), true);
    await page.evaluate(() => localStorage.setItem('bridge3d.conning', 'shown'));
  });

  await step('FPS view: aim at a console display, use it in full over the view, and back where she looked; the repeaters overhead, the gyro and the telegraph on the console', async () => {
    await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=lite`);
    await ready(page);
    // No pointer lock, as the full browser's headless mode refuses it: CI's headless shell gives it, and a click
    // that came a frame before a face's rect locked the mouse there, every later move then turning the look.
    await page.evaluate(() => { HTMLElement.prototype.requestPointerLock = () => Promise.reject(new DOMException('Not in this test', 'NotSupportedError')); });
    // Nothing marked hidden shows (a single ship's run once showed the bridge team's line, and its form loaded the page again).
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[hidden]')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.id || e.className || e.tagName)), []);
    assert.equal(await page.isVisible('#bridge-team'), false);
    await page.evaluate(() => { globalThis.__stayed = true; document.querySelector('#bridge-say input').value = 'hey'; document.querySelector('#bridge-say').requestSubmit(); });
    assert.equal(await page.evaluate(() => globalThis.__stayed === true && !location.search.includes('say=')), true, 'no page load from the bridge team\'s line');
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2 && bridge3d.view3d.consoleShown, null, { timeout: T(20000) });
    assert.match(await page.textContent('[data-layout-btn="window"]'), /FPS/);
    // Her own motion held still: a rolling bridge moves the faces under the pointer.
    await page.evaluate(() => bridge3d.view3d.setMotion(0));
    // A display's face once the look has slewed to it: the same on two samples 200 ms apart, its centre on the
    // view (the first frame it shows can be its edge coming in from the side).
    // Two samples of two frames: a slow page can show the same frame to both, mid-slew (CI's headless shell
    // gave a rect 300 px off where the face then stood).
    const settledFace = (which) => page.waitForFunction((which) => {
      const r = bridge3d.view3d.displayRect(which), host = document.querySelector('#view3d'), was = globalThis.__faceWas, n = bridge3d.view3d.renders;
      if (was && was.n === n) return null;
      const now = r?.on && r.w > 20 ? { x: r.x, y: r.y, w: r.w, h: r.h, n } : null;
      globalThis.__faceWas = now;
      if (!now || !was) return null;
      const still = Math.abs(was.x - now.x) < 1.5 && Math.abs(was.y - now.y) < 1.5 && Math.abs(was.w - now.w) < 1.5;
      const cx = now.x + now.w / 2, cy = now.y + now.h / 2;
      return still && cx > 0 && cy > 0 && cx < host.clientWidth && cy < host.clientHeight ? now : null;
    }, which, { timeout: T(10000), polling: 200 }).then((h) => h.jsonValue())
      .catch(async (e) => { throw new Error(`${e.message}\n${which} face ${JSON.stringify(await page.evaluate(() => globalThis.__faceWas))}`); });
    await page.evaluate(() => bridge3d.view3d.setLook({ yaw: 0, pitch: -22, fov: 48 }));
    // The radar's face on the window, and the pointer over it: a frame and its name.
    const face = await settledFace('radar');
    const box = await page.locator('#view3d').boundingBox();
    const at = { x: box.x + face.x + face.w / 2, y: box.y + face.y + face.h / 2 };
    await page.mouse.move(at.x, at.y);
    await page.waitForFunction(() => !document.querySelector('#fps-aim').hidden, null, { timeout: T(5000) }).catch(async (e) => {
      throw new Error(`${e.message}\nface ${JSON.stringify(face)} at ${JSON.stringify(at)} box ${JSON.stringify(box)}`);
    });
    assert.match(await page.textContent('#fps-aim-name'), /^Radar/);
    // A click: the radar's own panel over the view, its controls hers; the ECDIS stays away.
    await page.evaluate(() => {
      globalThis.__downs = [];
      document.querySelector('#view3d').addEventListener('pointerdown', (ev) => {
        const r = ev.currentTarget.getBoundingClientRect();
        globalThis.__downs.push({ target: ev.target.id || ev.target.className || ev.target.tagName, offset: [ev.offsetX, ev.offsetY], inHost: [Math.round(ev.clientX - r.left), Math.round(ev.clientY - r.top)], at: bridge3d.view3d.displayAt(ev.offsetX, ev.offsetY), atHost: bridge3d.view3d.displayAt(ev.clientX - r.left, ev.clientY - r.top), rect: bridge3d.view3d.displayRect('radar') });
      }, { capture: true });
    });
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => document.querySelector('#stations').dataset.focus === 'radar', null, { timeout: T(5000) }).catch(async (e) => {
      throw new Error(`${e.message}\nclicked ${JSON.stringify(at)} on ${JSON.stringify(face)}; saw ${JSON.stringify(await page.evaluate(() => ({ downs: globalThis.__downs, aim: document.querySelector('#fps-aim-name').textContent, layout: bridge3d.layout })))}`);
    });
    assert.equal(await page.isVisible('#radar-panel'), true);
    assert.equal(await page.isVisible('#ecdis-panel'), false);
    assert.equal(await page.isVisible('#fps-focus'), true);
    assert.equal(await page.isVisible('#fps-aim'), false);
    const range = await page.evaluate(() => bridge3d.radar.state.range);
    await page.click('#radar-panel [data-radar="out"]');
    assert.ok(await page.evaluate(() => bridge3d.radar.state.range) > range, 'the range out on the focused radar');
    await page.screenshot({ path: 'test-results/fps-radar.png' });
    // Esc: the view again, the radar's panel away, looking where she looked before (down at the console).
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#stations').dataset.focus, null, { timeout: T(5000) });
    assert.equal(await page.isVisible('#radar-panel'), false);
    assert.equal(await page.isVisible('#fps-focus'), false);
    assert.equal(await page.evaluate(() => bridge3d.layout), 'window');
    const back = await page.evaluate(() => ({ ...bridge3d.view3d.look }));
    assert.ok(Math.abs(back.yaw) < 0.01 && Math.abs(back.pitch + 22) < 0.01 && back.fov === 48, `the look before the radar: ${JSON.stringify(back)}`);
    // The repeaters overhead and the gyro and telegraph on the console, painted (Lite: half size).
    assert.deepEqual(await page.evaluate(() => ['overhead-face', 'centre-face'].map((n) => { const o = bridge3d.view3d.scene.scene.getObjectByName(n); return o ? [o.visible, o.material.map.image.width] : null; })), [[true, 512], [true, 512]]);
    // The telegraph: a click on its top half rings one order ahead, held on its bottom half it goes astern a
    // detent at a time, rung when let go.
    await page.evaluate(() => {
      bridge3d.session.setTelegraph(2);
      globalThis.__ptr = [];
      for (const type of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(type, () => globalThis.__ptr.push(type), true);
    });
    const tg = await settledFace('telegraph');
    const tx = box.x + tg.x + tg.w / 2;
    await page.mouse.move(tx, box.y + tg.y + tg.h * 0.25);
    await page.waitForFunction(() => /^Telegraph/.test(document.querySelector('#fps-aim-name').textContent), null, { timeout: T(5000) });
    // A click: one detent ahead, rung (a press held past 420 ms would go on; the hold is below).
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(() => bridge3d.session.own.telegraph === 3 && !bridge3d.tgPending, null, { timeout: T(5000) }).catch(async (e) => {
      const saw = await page.evaluate(() => ({ engine: document.querySelector('#c-engine').textContent, telegraph: bridge3d.session.own.telegraph, pending: bridge3d.tgPending ?? null, locked: !!document.pointerLockElement, aim: document.querySelector('#fps-aim-name').textContent, events: globalThis.__ptr }));
      throw new Error(`${e.message}\nsaw ${JSON.stringify(saw)}`);
    });
    await page.mouse.move(tx, box.y + tg.y + tg.h * 0.8);
    await page.mouse.down();
    // Held, it goes on a detent each 420 ms, shown pending ("Dead slow ahead?"): read at Dead slow or past it, as
    // a slow page can poll once in more than that.
    await page.waitForFunction(() => bridge3d.tgPending !== null && bridge3d.tgPending <= 1 && /\?$/.test(document.querySelector('#c-engine').textContent), null, { timeout: T(5000) });
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), 3, 'not rung while held');
    await page.mouse.up();
    // Rung when let go, where the hold had come to: Dead slow, or past it if the release came a detent late
    // (one each 420 ms held; a slow page can take that between the read and the release).
    await page.waitForFunction(() => bridge3d.session.own.telegraph <= 1 && !bridge3d.tgPending, null, { timeout: T(5000) });
    await page.screenshot({ path: 'test-results/fps-console-gauges.png' });
    // The ECDIS by its button-free path too, and another layout leaves it.
    await page.evaluate(() => bridge3d.view3d.setLook({ yaw: 0, pitch: -22, fov: 48 }));
    const ec = await settledFace('ecdis');
    await page.mouse.click(box.x + ec.x + ec.w / 2, box.y + ec.y + ec.h / 2);
    await page.waitForFunction(() => document.querySelector('#stations').dataset.focus === 'ecdis', null, { timeout: T(5000) });
    assert.equal(await page.isVisible('#ecdis-panel'), true);
    await page.click('[data-layout-btn="bridge"]');
    assert.equal(await page.evaluate(() => document.querySelector('#stations').dataset.focus ?? null), null);
    assert.equal(await page.evaluate(() => document.querySelector('#ecdis-panel').style.width), '');
  });

  await step('FPS view: the VHF by the ECDIS (its handset held to talk, the wheel its channel, the set in full) and the wheelhouse poster on the console\'s front', async () => {
    await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=lite`);
    await ready(page);
    await page.evaluate(() => { HTMLElement.prototype.requestPointerLock = () => Promise.reject(new DOMException('Not in this test', 'NotSupportedError')); });
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2 && bridge3d.view3d.consoleShown, null, { timeout: T(20000) });
    const box = await page.locator('#view3d').boundingBox();
    /** Looks there and puts the pointer in the middle of a face, once the bridge names it there. */
    const aim = async (which, look, name) => {
      await page.evaluate((l) => { bridge3d.view3d.setMotion(0); bridge3d.view3d.setLook(l); }, look);
      const n = await page.evaluate(() => bridge3d.view3d.renders);
      await page.waitForFunction((k) => bridge3d.view3d.renders > k + 2, n, { timeout: T(10000) });
      const r = await page.evaluate((w) => ({ ...bridge3d.view3d.displayRect(w) }), which);
      assert.ok(r.on && r.w > 20 && r.h > 20, `${which}: ${JSON.stringify(r)}`);
      await page.mouse.move(box.x + r.x + r.w / 2, box.y + r.y + r.h / 2);
      await page.waitForFunction((t) => !document.querySelector('#fps-aim').hidden && document.querySelector('#fps-aim-name').textContent.startsWith(t), name, { timeout: T(5000) });
    };
    const set = () => page.evaluate(() => { const v = bridge3d.consoleFeed().vhf; return { lifted: v.lifted, tx: v.tx, channel: v.channel }; });
    const side = { yaw: -48, pitch: -24, fov: 40 };
    await aim('handset', side, 'VHF handset');
    assert.deepEqual(await set(), { lifted: false, tx: false, channel: 16 });
    await page.mouse.down();
    assert.deepEqual(await set(), { lifted: true, tx: true, channel: 16 });
    await page.mouse.up();
    assert.deepEqual(await set(), { lifted: false, tx: false, channel: 16 });
    // The talk key takes the same handset, and the page left with it down hangs it up.
    await page.keyboard.down('v');
    assert.equal((await set()).lifted, true);
    await page.evaluate(() => dispatchEvent(new Event('blur')));
    assert.equal((await set()).lifted, false);
    await page.keyboard.up('v');
    // The wheel over the set is its channel knob, not the zoom; a click has the set in full.
    await aim('vhf', side, 'VHF ·');
    await page.mouse.wheel(0, 100);
    await page.waitForFunction(() => bridge3d.session.dsc.channel === 6, null, { timeout: T(5000) });
    assert.equal(await page.evaluate(() => bridge3d.view3d.look.fov), 40);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#stations').dataset.focus === 'vhf', null, { timeout: T(5000) });
    assert.deepEqual(await Promise.all(['#dsc', '#satc', '#navtex', '#window-panel'].map((q) => page.isVisible(q))), [true, false, false, true]);
    await page.click('#dsc [data-dsc="ch:12"]');
    assert.equal((await set()).channel, 12);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#stations').dataset.focus, null, { timeout: T(5000) });
    assert.equal(await page.isVisible('#gmdss-panel'), false);
    // From the set in full to the station itself: the whole rack.
    await aim('vhf', side, 'VHF ·');
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#stations').dataset.focus === 'vhf', null, { timeout: T(5000) });
    await page.click('[data-layout-btn="gmdss"]');
    assert.deepEqual(await Promise.all(['#dsc', '#satc', '#navtex'].map((q) => page.isVisible(q))), [true, true, true]);
    await page.click('[data-layout-btn="window"]');
    // The poster: a click opens it with the run held, and the run goes on once it is closed.
    await aim('poster', { yaw: 0, pitch: -42, fov: 48 }, 'Wheelhouse poster');
    assert.equal(await page.evaluate(() => bridge3d.session.paused), false);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForSelector('#poster[open]');
    assert.equal(await page.evaluate(() => bridge3d.session.paused), true);
    await page.click('#poster button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('#poster').open && !bridge3d.session.paused, null, { timeout: T(5000) });
  });

  await step('FPS view: the alarm monitor beside the radar; a click has every alarm of the run, acknowledged there', async () => {
    await open(page, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=lite&conning=folded`);
    await ready(page);
    await page.evaluate(() => { HTMLElement.prototype.requestPointerLock = () => Promise.reject(new DOMException('Not in this test', 'NotSupportedError')); });
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2 && bridge3d.view3d.consoleShown, null, { timeout: T(20000) });
    const entry = (id) => page.evaluate((k) => { const e = bridge3d.bam.journal.find((x) => x.id === k); return e && { state: e.state, acked: e.acked !== null, cleared: e.cleared !== null }; }, id);
    const until = (id, state) => page.waitForFunction(([k, st]) => bridge3d.bam.journal.find((x) => x.id === k)?.state === st, [id, state], { timeout: T(8000), polling: 50 })
      .catch(async (e) => { throw new Error(`${e.message}\n${id} ${state}: ${JSON.stringify(await page.evaluate(() => bridge3d.bam.journal))}`); });
    // The GNSS lost and back before anyone acknowledged it, then a blackout: both on the monitor, neither over the view.
    await page.evaluate(() => bridge3d.session.faults.inject('gnssLost'));
    await until('gnss-lost', 'unack');
    await page.evaluate(() => bridge3d.session.faults.clear('gnssLost'));
    await until('gnss-lost', 'rectified');
    await page.evaluate(() => bridge3d.session.faults.inject('blackout'));
    await until('blackout', 'unack');
    const fed = await page.evaluate(() => { const f = bridge3d.consoleFeed(); return { ids: f.alarms.journal.map((e) => e.id).filter((id) => /gnss-lost|blackout/.test(id)), power: f.machinery.power, alert: !!f.alert }; });
    assert.deepEqual(fed, { ids: ['blackout', 'gnss-lost'], power: 'dead', alert: true });
    assert.ok(await page.evaluate(() => document.querySelector('#stations').dataset.monitored === 'true' && document.querySelector('#c-alerts').getBoundingClientRect().width <= 1));
    // Aimed at and clicked, it is the whole log over the view.
    await page.evaluate(() => { bridge3d.view3d.setMotion(0); bridge3d.view3d.setLook({ yaw: 50, pitch: -20, fov: 44 }); });
    const n = await page.evaluate(() => bridge3d.view3d.renders);
    await page.waitForFunction((k) => bridge3d.view3d.renders > k + 2, n, { timeout: T(10000) });
    const box = await page.locator('#view3d').boundingBox(), r = await page.evaluate(() => ({ ...bridge3d.view3d.displayRect('alarms') }));
    assert.ok(r.on && r.w > 60 && r.h > 40, JSON.stringify(r));
    await page.mouse.move(box.x + r.x + r.w / 2, box.y + r.y + r.h / 2);
    await page.waitForFunction(() => !document.querySelector('#fps-aim').hidden && document.querySelector('#fps-aim-name').textContent.startsWith('Alarm monitor'), null, { timeout: T(5000) });
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#stations').dataset.focus === 'alarms', null, { timeout: T(5000) });
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#alarms-panel tbody tr')].map((tr) => tr.textContent));
    assert.equal((await rows()).length, await page.evaluate(() => bridge3d.bam.journal.length));
    assert.match((await page.textContent('#alarms-panel .alog-machinery')), /BLACKOUT/);
    await page.click('#alarms-panel [data-ack="gnss-lost"]');
    assert.deepEqual(await entry('gnss-lost'), { state: 'cleared', acked: true, cleared: true });
    await page.click('#alarms-panel [data-ack="blackout"]');
    assert.deepEqual(await entry('blackout'), { state: 'ack', acked: true, cleared: false });
    await page.click('#alarms-panel [data-alog-view="on"]');
    assert.ok((await rows()).some((t) => /Blackout/.test(t)) && !(await rows()).some((t) => /GNSS: position lost/.test(t)));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#stations').dataset.focus && document.querySelector('#alarms-panel').hidden, null, { timeout: T(5000) });
    // The other stations have it from the conning panel's button.
    await page.click('[data-layout-btn="bridge"]');
    await page.click('#btn-alarm-log');
    assert.equal(await page.isVisible('#alarms-panel'), true);
    await page.click('#alarms-panel [data-alog="close"]');
    assert.equal(await page.isVisible('#alarms-panel'), false);
  });

  await step('FPS view on a touch screen: the look bar stays, with its views, displays and poster', async () => {
    // One 3D window at a time on a software renderer: the last step's page is let go first.
    await page.goto('about:blank');
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });
    try {
      const p = await ctx.newPage();
      await open(p, `${srv.url}?area=istanbul&layout=window&ship=container&seed=4&fx=lite`);
      await ready(p);
      await p.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
      assert.equal(await p.isVisible('#look-bar'), true);
      await p.tap('#look-bar [data-look="console"]');
      assert.equal(await p.evaluate(() => bridge3d.view3d.look.pitch), -22);
      await p.tap('#look-bar [data-look="bino"]');
      await p.waitForSelector('#bino:not([hidden])', { timeout: T(5000) });
    } finally { await ctx.close(); }
  });

  await step('a phone: a finger drags the chart and the radar picture, not the page; two step the range', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    try {
      const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
      const touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
      const middle = async (sel) => { const b = await p.locator(sel).boundingBox(); assert.ok(b.width > 250 && b.height > 250, `${sel}: ${b.width} × ${b.height}`); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const drag = async ([x, y]) => {
        await touch('touchStart', [x, y]);
        for (let j = 1; j <= 8; j++) await touch('touchMove', [x, y - 10 * j]);
        await touch('touchEnd');
      };
      const spread = async ([x, y]) => {
        await touch('touchStart', [x - 30, y], [x + 30, y]);
        for (let j = 1; j <= 5; j++) await touch('touchMove', [x - 30 - 3 * j, y], [x + 30 + 3 * j, y]);
        await touch('touchEnd');
      };
      const scrolled = () => p.evaluate(() => document.querySelector('#stations').scrollTop);
      // What the page got of every touch, for the failure below.
      await p.addInitScript(() => {
        globalThis.touchLog = [];
        for (const type of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'click']) {
          addEventListener(type, (ev) => touchLog.push(`${Math.round(performance.now())} ${type} ${ev.target.closest?.('[data-layout-btn]')?.dataset.layoutBtn ?? (ev.target.id || ev.target.tagName)}`), true);
        }
      });
      await open(p, `${srv.url}?area=istanbul&layout=ecdis&ship=container&seed=4&fx=lite`);
      await ready(p);
      assert.ok(await p.evaluate(() => { const s = document.querySelector('#stations'); return s.scrollHeight > s.clientHeight + 100; }), 'a page that could scroll');
      const chart = () => p.evaluate(() => { const s = bridge3d.ecdis.state; return { cn: s.view.cn, scale: s.view.scale, follow: s.follow, range: s.rangeIndex }; });
      const at = await middle('#ecdis-panel .ec-chart > canvas'), a = await chart();
      await spread(at);
      const b = await chart();
      assert.deepEqual([b.range, b.follow], [a.range - 1, true], 'opened: one range in, own ship still followed');
      await p.waitForFunction((was) => bridge3d.ecdis.state.view.scale < was, a.scale, { timeout: T(5000) });
      const c = await chart();
      await drag(at);
      const d = await chart();
      assert.equal(d.follow, false);
      assert.ok(Math.abs((c.cn - d.cn) / c.scale - 80) < 12, `the chart went ${(c.cn - d.cn) / c.scale} px with the finger's 80`);
      assert.equal(await scrolled(), 0);
      // On CI the radar did not come in three runs of five (#218, #221), never on a Mac: the failure says how far the tap got.
      const seen = () => p.evaluate(() => {
        const box = (sel) => { const e = document.querySelector(sel), r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(' '); };
        const b = document.querySelector('[data-layout-btn="radar"]'), r = b.getBoundingClientRect(), over = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { now: Math.round(performance.now()), layout: bridge3d.layout, radius: bridge3d.radar.radius, frames: bridge3d.frames, paused: bridge3d.session?.paused, visible: document.visibilityState, dpr: devicePixelRatio,
          button: box('[data-layout-btn="radar"]'), over: over === b ? 'radar' : over?.id || over?.tagName, canvas: box('#radar-canvas'), panel: box('#radar-panel'), stations: box('#stations'), dialog: document.querySelector('dialog[open]')?.id };
      });
      const before = await seen();
      await p.evaluate(() => { touchLog.push('tap'); });
      await p.tap('[data-layout-btn="radar"]');
      try { await p.waitForFunction(() => bridge3d.radar.radius > 100, null, { timeout: T(5000) }); }
      catch (err) {
        const after = await seen(), log = await p.evaluate(() => touchLog.slice(-24));
        await shot(p, 'phone-radar.png');
        await p.tap('[data-layout-btn="radar"]');
        await p.waitForTimeout(T(1000));
        err.message += `\nbefore ${JSON.stringify(before)}\nafter ${JSON.stringify(after)}\ntouches ${JSON.stringify(log)}\ntapped again ${JSON.stringify(await seen())}`;
        throw err;
      }
      const ppi = await middle('#radar-canvas'), r0 = await p.evaluate(() => ({ range: bridge3d.radar.state.range, ebl: bridge3d.radar.state.ebl.bearing }));
      await drag(ppi);
      const r1 = await p.evaluate(() => { const r = bridge3d.radar; return { y: r.state.offCentre.y * r.radius, range: r.state.range, ebl: r.state.ebl.bearing }; });
      assert.ok(Math.abs(r1.y + 80) < 12, `own ship ${r1.y} px off the centre`);
      assert.deepEqual([r1.range, r1.ebl], [r0.range, r0.ebl], 'a drag is no click');
      await spread(ppi);
      assert.equal(await p.evaluate(() => bridge3d.radar.state.range), r0.range - 1);
      assert.equal(await scrolled(), 0);
      const btn = p.locator('#radar-panel [data-radar="offcent"]');
      assert.equal(await btn.getAttribute('aria-pressed'), 'true');
      await btn.tap();
      assert.deepEqual(await p.evaluate(() => bridge3d.radar.state.offCentre), { x: 0, y: 0 });
    } finally { await ctx.close(); }
  });

  group = 1;
  await step('3D window: the frame budget off Singapore and Dover, and in fog', async () => {
    for (const [name, query] of [['singapore', 'area=singapore&daylight=day'], ['dover', 'area=dover&daylight=day'], ['fog', 'area=istanbul&daylight=night&visibility=fog']]) {
      await open(page, `${srv.url}?${query}&layout=window&ship=container&seed=4&fx=full`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
      await inBudget(page, name);
    }
  });

  await step('3D window: HD models in full FX; the standard set in Lite, HD in the binoculars', async () => {
    const asked = [];
    const onRequest = (r) => { const p = new URL(r.url()).pathname; if (p.endsWith('.glb')) asked.push(p); };
    page.on('request', onRequest);
    const manifest = JSON.parse((await import('node:fs')).readFileSync(new URL('../models/manifest.json', import.meta.url), 'utf8'));
    try {
      // The runner's software WebGL would get a step less (none in Lite, the standard set in full FX):
      // ?models= gives these pages what a GPU gets.
      await open(page, `${srv.url}?area=istanbul&layout=window&ship=coaster&seed=4&daylight=day&fx=lite&models=std`);
      await ready(page);
      await page.waitForFunction((n) => bridge3d.view3d?.models?.loaded === n, manifest.length, { timeout: T(60000) });
      // Steady bridge (the setup's switch): her bridge's sea motion down to a fifth, kept for the next visit; and back.
      const steady = (on) => page.evaluate((v) => {
        const c = document.querySelector('#setup-form [name="steady"]');
        c.checked = v;
        c.dispatchEvent(new Event('change'));
        return [bridge3d.view3d.motion, localStorage.getItem('bridge3d.motion')].join();
      }, on);
      assert.equal(await page.evaluate(() => bridge3d.view3d.motion), 1);
      assert.equal(await steady(true), '0.2,less');
      assert.equal(await steady(false), '1,full');
      assert.equal(await page.evaluate(() => bridge3d.view3d.models.hdSet), false);
      assert.ok(asked.length && asked.every((p) => !p.includes('/models/hd/')), `Lite FX loads the standard set: ${asked.filter((p) => p.includes('/models/hd/'))}`);
      // A ship 1.5 km dead ahead, in the binoculars: it wears its HD file, and gives it back after.
      const key = await page.evaluate((loaded) => {
        const { own, traffic } = bridge3d.session;
        // (One with a file, if there is one: a ship built on the page has none to swap to.)
        const s = traffic.ships.find((t) => t.alive !== false && loaded.includes(t.spec.type)) ?? traffic.ships.find((t) => t.alive !== false);
        const h = own.heading * Math.PI / 180;
        s.e = own.e + 1500 * Math.sin(h); s.n = own.n + 1500 * Math.cos(h); s.pose0 = null;
        bridge3d.view3d.setLook({ yaw: 0, pitch: 0, fov: 9 });
        return s.spec.type;
      }, manifest.filter((m) => !m.built).map((m) => m.key));
      await page.waitForFunction((k) => bridge3d.view3d.models.hd.includes(k), key, { timeout: T(30000) });
      // (A ship built on the page, js/ship-yard.js, has no file: she is at her best as she is.)
      const built = manifest.filter((m) => m.built).map((m) => m.key);
      assert.equal(asked.some((p) => p.endsWith(`/models/hd/ships/${key}.glb`)), !built.includes(key), `HD ${key} asked for`);
      assert.ok(!asked.some((p) => built.some((k) => p.endsWith(`/${k}.glb`))), 'nothing fetched for a ship built here');
      await shot(page, 'models-lite-binoculars.png');
      await page.evaluate(() => bridge3d.view3d.setLook({ fov: 48 }));
      await page.waitForFunction(() => bridge3d.view3d.models.hd.length === 0, null, { timeout: T(10000) });

      asked.length = 0;
      await open(page, `${srv.url}?area=istanbul&layout=window&ship=coaster&seed=4&daylight=day&models=hd&fx=full`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.models?.props > 0 && bridge3d.view3d.models.shore > 0, null, { timeout: T(60000) });
      const got = await page.evaluate(() => {
        const v = bridge3d.view3d, { scene } = v.scene;
        const models = [];
        scene.traverse((o) => { if (o.name === 'ship-model') models.push({ visible: o.visible, siblings: o.parent.children.filter((c) => c !== o && c.visible).length }); });
        let gear = 0;
        scene.traverse((o) => { if (o.name === 'deck-gear') gear++; });
        return { ...v.models, traffic: v.ships, models, gear, town: scene.getObjectByName('town')?.visible };
      });
      assert.equal(got.loaded, manifest.length, JSON.stringify(got));
      assert.equal(got.hdSet, true);
      assert.ok(asked.length && asked.every((p) => p.includes('/models/hd/')), `full FX loads the HD set only: ${asked.filter((p) => !p.includes('/models/hd/'))}`);
      // Every ship, the own one (for the recovery camera) too, wears its model instead of the procedural hull.
      assert.equal(got.ships, got.traffic + 1, JSON.stringify(got));
      assert.ok(got.models.every((m) => m.visible && m.siblings === 0), JSON.stringify(got.models));
      assert.equal(got.props, 5);
      // Every cleaned cargo deck gets its gear back, within a budget a few ships of a type can carry.
      assert.deepEqual(Object.keys(got.decks).sort(), manifest.filter((m) => m.deck && !m.built).map((m) => m.key).sort());
      for (const [key, n] of Object.entries(got.decks)) assert.ok(n > 500 && n < 12000, `${key}: ${n} deck triangles`);
      assert.equal(got.town, false, 'the boxes give way to the buildings');
      await shot(page, 'models-window.png');
    } finally {
      page.off('request', onRequest);
    }
  });

  group = 3;
  await step('quick start: an area from the URL', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=4&daylight=night`);
    await ready(page);
    const s = await page.evaluate(() => ({ area: bridge3d.area.id, seed: bridge3d.session.seed, palette: bridge3d.ecdis.state.settings.palette }));
    assert.deepEqual(s, { area: 'istanbul', seed: 4, palette: 'night' });
  });

  await step('aids to navigation: every charted mark stands in the 3D window and lights flash at night', async () => {
    await page.waitForFunction(() => bridge3d.view3d?.aids, null, { timeout: 60000 });
    const a = await page.evaluate(() => {
      const c = bridge3d.area.chart, aids = bridge3d.view3d.aids;
      return { owners: aids.owners.length, marks: c.buoys.length + (c.beacons ?? []).length + c.lights.length, lights: aids.lights.length,
        lit: c.lights.length + c.buoys.filter((b) => b.light).length + (c.beacons ?? []).filter((b) => b.light).length };
    });
    assert.equal(a.owners, a.marks, 'one 3D mark per charted buoy, beacon and light');
    assert.equal(a.lights, a.lit, 'one light per lit aid');
    // A known light, timed from its chart text rather than from the code's own steps: the nearest
    // single-flashing light in sight ("Fl G 3s" and the like) shows one flash of its colour every
    // period, as long as its light-list sequence says ("1+(2)": 1 s) or else 0.5 s, the exercise's
    // guide. Held at set simulation times (the session paused, so a slow renderer sees the same
    // instants), into the next cycle.
    const seen = await page.evaluate(async () => {
      const s = bridge3d.session, aids = bridge3d.view3d.aids;
      const cam = bridge3d.view3d.scene.camera.position;
      const dist = (l) => Math.hypot(l.sprite.position.x - cam.x, l.sprite.position.z - cam.z);
      const sequence = (x) => (x.owner.lit.src ?? x.owner.lit.aid?.light)?.sequence ?? null;
      const single = (x) => /^Fl [RGWY] \d+s$/.test(x.light.chart) && Number(x.light.chart.match(/(\d+)s$/)[1]) >= 3
        && (!sequence(x) || /^[\d.]+\+\([\d.]+\)$/.test(sequence(x)));
      const l = aids.lights.filter((x) => x.sight && single(x) && x.luminousNm * 1852 * 0.8 > dist(x)).sort((a, b) => dist(a) - dist(b))[0];
      if (!l) return { found: false };
      const period = Number(l.light.chart.match(/(\d+)s$/)[1]), colour = l.light.chart.split(' ')[1];
      const hue = { R: (c) => c.r > 0.6 && c.g < 0.5 && c.b < 0.5, G: (c) => c.g > 0.5 && c.r < 0.5, Y: (c) => c.r > 0.7 && c.g > 0.5 && c.b < 0.5, W: (c) => c.r > 0.6 && c.g > 0.6 && c.b > 0.5 }[colour];
      const frames = (n) => new Promise((done) => { const f = () => (--n > 0 ? requestAnimationFrame(f) : done()); requestAnimationFrame(f); });
      const flash = sequence(l) ? Number(sequence(l).split('+')[0]) : 0.5;
      const probe = [[0.2 * flash, true], [0.8 * flash, true], [flash + 0.1, false], [(flash + period) / 2, false], [period - 0.1, false],
        [period + 0.2 * flash, true], [period + 0.8 * flash, true], [period + flash + 0.1, false]];
      const out = [];
      s.paused = true;
      const base = Math.ceil((s.time + s.acc) / period + 2) * period;
      for (const [at, lit] of probe) {
        s.time = base + at - l.owner.phase - s.acc;
        await frames(3);
        const c = l.sprite.material.color;
        out.push({ at, lit, shown: l.sprite.visible, coloured: hue(c) });
      }
      s.paused = false;
      return { found: true, chart: `${l.light.chart}${sequence(l) ? ` (${sequence(l)})` : ''}`, out };
    });
    assert.ok(seen.found, 'a single-flashing light is in sight and in range');
    const wrong = seen.out.filter((p) => p.lit !== p.shown || (p.lit && !p.coloured));
    assert.equal(wrong.length, 0, `${seen.chart}: ${wrong.map((p) => `${p.lit ? (p.shown ? 'wrong colour' : 'dark while lit') : 'shown while eclipsed'} at ${p.at} s`).join(', ')}`);
  });

  await step('helm and telegraph answer the keyboard', async () => {
    await page.click('#c-hdg');
    const before = await page.evaluate(() => bridge3d.session.own.telegraph);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    let s = await page.evaluate(() => ({ helm: bridge3d.session.own.helm, tel: bridge3d.session.own.telegraph }));
    assert.equal(s.helm, 10);
    assert.equal(s.tel, Math.min(4, before + 1));
    await page.keyboard.press('x');
    s = await page.evaluate(() => bridge3d.session.own.helm);
    assert.equal(s, 0);
    await page.click('#telegraph [data-order="-1"]');
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), -1);
    // R: every sound off; the conning panel's Sound on turns it on again.
    await page.keyboard.press('r');
    assert.equal(await page.isVisible('#sound-note'), true);
    await page.click('#btn-sound');
    assert.equal(await page.isVisible('#sound-note'), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('bridge3d.sound')), 'on');
  });

  await step('ECDIS controls: category, palette, range, pick report, settings', async () => {
    // The ECDIS station alone: with the 3D window up, a slow runner drew a frame every 3 s and each of the
    // step's clicks waited for one (5 min of the group's 44, twice with Firefox's run).
    await page.click('[data-layout-btn="ecdis"]');
    const cat = page.locator('#ecdis-panel [data-act="category"]');
    // The chart opens on IMO ALL; the button cycles Base, Standard, All.
    assert.equal(await cat.textContent(), 'IMO ALL');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.category), 'all');
    await cat.click();
    assert.equal(await cat.textContent(), 'IMO BASE');
    await cat.click();
    assert.equal(await cat.textContent(), 'IMO STND');
    await cat.click();
    assert.equal(await cat.textContent(), 'IMO ALL');
    await page.click('#ecdis-panel [data-act="palette"]');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.palette), 'day');
    // Brilliance: none for DAY; DUSK and NIGHT open brighter than calibrated, and the button steps it.
    const brill = page.locator('#ecdis-panel [data-act="brill"]');
    assert.ok(await brill.isDisabled());
    await page.click('#ecdis-panel [data-act="palette"]');
    assert.equal(await brill.textContent(), 'BRILL 3');
    await brill.click();
    assert.equal(await brill.textContent(), 'BRILL 4');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.brillDusk), 3);
    await page.click('#ecdis-panel [data-act="palette"]');
    assert.equal(await brill.textContent(), 'BRILL 4');
    await brill.click();
    assert.equal(await brill.textContent(), 'BRILL 5');
    await brill.click();
    assert.equal(await brill.textContent(), 'BRILL 1', 'past the brightest, back to the palette as calibrated');
    await page.click('#ecdis-panel [data-act="palette"]');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.palette), 'day', 'and back to DAY');
    const r0 = await page.evaluate(() => bridge3d.ecdis.state.rangeIndex);
    await page.click('#ecdis-panel [data-act="zoomIn"]');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.rangeIndex), r0 - 1);
    // The status bar repeats the range, scale and orientation the boxes show.
    await page.waitForFunction(() => {
      const q = (k) => document.querySelector(`#ecdis-panel [data-out="${k}"]`).textContent;
      return q('sbRange') === q('range') && q('sbScale') === q('ratio');
    }, null, { timeout: T(5000) });
    // Centred on own ship the chart moves under her (RM); panned off, she moves over it (TM).
    const motion = (t) => page.waitForFunction((x) => document.querySelector('#ecdis-panel [data-out="sbMotion"]').textContent === x, t, { timeout: T(5000), polling: 100 }).catch(async (e) => {
      // (Timed out once on CI with nothing to say why: what the chart's own state was then.)
      throw new Error(`${e.message}\n${t}: ${JSON.stringify(await page.evaluate(() => ({ shown: document.querySelector('#ecdis-panel [data-out="sbMotion"]').textContent, follow: bridge3d.ecdis.state.follow, layout: bridge3d.layout, time: bridge3d.session?.time, paused: bridge3d.session?.paused, result: bridge3d.session?.result?.kind })))}`);
    });
    await motion('N UP RM');
    await page.evaluate(() => { bridge3d.ecdis.state.follow = false; });
    await motion('N UP TM');
    await page.click('#ecdis-panel [data-act="centre"]');
    await motion('N UP RM');
    const box = await page.locator('#ecdis-panel canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 + 40);
    assert.ok(await page.isVisible('#ecdis-panel [data-out="pick"]'));
    assert.match(await page.textContent('#ecdis-panel [data-out="pick"]'), /Depth area|Land area/);
    // Haydarpaşa's berth: its quay picked gives its bollards and depth, the water off it is dredged to it.
    const berthPick = async (off) => {
      const at = await page.evaluate((off) => {
        const e = bridge3d.ecdis, st = e.state, [ae, an, be, bn] = bridge3d.session.area.chart.berths[0].quay;
        const L = Math.hypot(be - ae, bn - an), we = (bn - an) / L, wn = -(be - ae) / L;
        st.follow = false; st.view.ce = (ae + be) / 2; st.view.cn = (an + bn) / 2; e.update(0);
        return e.renderer.toScreen(st.view, st.view.ce + we * off, st.view.cn + wn * off);
      }, off);
      await page.mouse.click(box.x + at[0], box.y + at[1]);
      return page.textContent('#ecdis-panel [data-out="pick"]');
    };
    assert.match(await berthPick(0), /Berth.*Haydarpaşa.*bollards 1–\d+; 12 m alongside/s);
    assert.match(await berthPick(40), /Dredged area.*dredged to 12 m.*about 12\.0 m here/s);
    await page.click('#ecdis-panel [data-act="centre"]');
    await page.click('#ecdis-panel [data-act="charts"]');
    await page.selectOption('#ecdis-panel select[name="safetyContour"]', '30');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.safetyContour), 30);
    await page.waitForFunction(() => document.querySelector('#ecdis-panel [data-out="safety"]').textContent === '30 m', null, { timeout: T(5000) });
    // SCAMIN: off, every object at every scale, which the chart says; on again by default.
    const scaleNote = (x) => page.waitForFunction((x) => document.querySelector('#ecdis-panel [data-out="scale"]').textContent.includes('SCAMIN OFF') === x, x, { timeout: T(5000) });
    assert.equal(await page.isChecked('#ecdis-panel input[name="scamin"]'), true);
    await page.uncheck('#ecdis-panel input[name="scamin"]');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.scamin), false);
    await scaleNote(true);
    await page.check('#ecdis-panel input[name="scamin"]');
    await scaleNote(false);
    // Drawn both ways at once: at 12 NM SCAMIN takes the buoys, cables and the like off the chart; at 0.75 NM,
    // larger than every object's scale, it changes nothing. The chart alone, north up and held still: her own
    // symbol and a course-up chart turn with each reading of her sensors. (The first draw at a new range
    // is thrown away; on, off and on again, the two ons the same.)
    const scaminDiff = await page.evaluate(() => {
      const e = bridge3d.ecdis, st = e.state, S = st.settings, c = document.querySelector('#ecdis-panel canvas'), r0 = st.rangeIndex;
      const held = { chartOnly: st.chartOnly, orientation: st.orientation, follow: st.follow };
      Object.assign(st, { chartOnly: true, orientation: 'north', follow: false });
      // Read through a copy: Chrome moves a canvas read back often from the GPU to the CPU part way, and
      // the same chart then rasterises a little differently.
      const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
      const cx = copy.getContext('2d', { willReadFrequently: true });
      const grab = (on) => { S.scamin = on; e.update(0); cx.clearRect(0, 0, c.width, c.height); cx.drawImage(c, 0, 0); return cx.getImageData(0, 0, c.width, c.height).data; };
      const count = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++; return n; };
      // Chrome may also move the chart's own canvas from the GPU to the CPU after a few reads, between two
      // grabs: the same chart then differs by a few thousand edge pixels (CI: 6163). Once moved it stays, so
      // a round whose two ons differ is drawn again, up to three times, and every round is reported.
      const differ = (index) => {
        e.state.rangeIndex = index;
        grab(true);
        const tries = [];
        for (let k = 0; k < 3; k++) {
          const on = grab(true), off = grab(false), again = grab(true);
          tries.push({ off: count(on, off), again: count(on, again) });
          if (tries[k].again === 0) break;
        }
        return { ...tries[tries.length - 1], tries: tries.length > 1 ? tries : undefined };
      };
      const out = { far: differ(6), near: differ(2) };
      Object.assign(st, held);
      S.scamin = true; st.rangeIndex = r0; e.update(0);
      return out;
    });
    const { far, near } = scaminDiff;
    assert.ok(far.off > 200 && far.again === 0 && near.off === 0 && near.again === 0, `pixels SCAMIN changes: ${JSON.stringify(scaminDiff)}`);
    await page.click('#ecdis-panel .ec-settings [data-act="charts"]');
    // The standard display restores layers, not the mariner's safety settings.
    await page.evaluate(() => { bridge3d.ecdis.state.settings.shades = 2; });
    await page.click('#ecdis-panel [data-act="stnd"]');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.safetyContour), 30);
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.settings.shades), 2);
    assert.equal(await cat.textContent(), 'IMO STND');
    // Chart 1 symbol browser: opens over the chart, draws its symbols, closes with Escape.
    await page.click('#ecdis-panel [data-act="chart1"]');
    assert.ok(await page.isVisible('#ecdis-panel [data-out="chart1"]'));
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="chart1"]', 'aria-pressed'), 'true');
    assert.ok(!(await page.isVisible('#ecdis-panel [data-out="settings"]')));
    const c1 = await page.evaluate(() => {
      const list = document.querySelector('#ecdis-panel [data-out="chart1"]');
      const syms = [...list.querySelectorAll('canvas.ec-sym')];
      const inked = syms.filter((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const bg = d.slice(0, 3);
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) return true;
        return false;
      }).length;
      // A rhythm strip's lit steps: columns brighter than the eclipse well, read along the middle row.
      const litColumns = (c) => {
        const d = c.getContext('2d').getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 150) n++;
        return n / c.width;
      };
      const strips = [...list.querySelectorAll('canvas.ec-rhythm')];
      const wreck = strips.find((c) => /Al\.Fl\.BuY\.3s/.test(c.getAttribute('aria-label')));
      return { syms: syms.length, inked, rhythms: strips.length, text: list.textContent,
        dark: strips.filter((c) => litColumns(c) === 0).map((c) => c.getAttribute('aria-label')),
        wreckLit: wreck ? litColumns(wreck) : null };
    });
    assert.ok(c1.syms >= 30 && c1.inked === c1.syms, `symbols drawn: ${c1.inked}/${c1.syms}`);
    assert.ok(c1.rhythms >= 20, `rhythm strips: ${c1.rhythms}`);
    assert.deepEqual(c1.dark, [], 'every rhythm strip shows its lit steps');
    // Emergency wreck: blue 1 s and yellow 1 s of a 3 s cycle are lit.
    assert.ok(c1.wreckLit > 0.55 && c1.wreckLit < 0.75, `wreck strip lit ${c1.wreckLit}`);
    assert.match(c1.text, /South cardinal mark/);
    assert.match(c1.text, /Q\(6\)\+LFl\.W\.15s/);
    // The arrows scroll the list; they are not helm orders.
    const helm0 = await page.evaluate(() => bridge3d.session.own.helm);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => bridge3d.session.own.helm), helm0, 'arrow keys in Chart 1 leave the helm alone');
    // Focus is on the list itself, so the page and arrow keys scroll it, not the telegraph.
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.out), 'chart1List');
    const tel0 = await page.evaluate(() => bridge3d.session.own.telegraph);
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('#ecdis-panel [data-out="chart1List"]').scrollTop > 0, null, { timeout: T(3000) });
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), tel0, 'arrow keys in Chart 1 leave the telegraph alone');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#ecdis-panel [data-out="chart1"]')));
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.act), 'chart1', 'focus is back on the CHART 1 button');
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="chart1"]', 'aria-pressed'), 'false');
    // The Close button closes it too, and also gives focus back.
    await page.click('#ecdis-panel [data-act="chart1"]');
    await page.click('#ecdis-panel [data-act="chart1Close"]');
    assert.ok(!(await page.isVisible('#ecdis-panel [data-out="chart1"]')));
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.act), 'chart1');
    await page.click('[data-layout-btn="bridge"]');
  });

  await step('ECDIS SAR: the LKP picked on the chart, the datum and the search worked, a pattern loaded as the route', async () => {
    await page.click('#c-hdg');
    await page.keyboard.press('2');
    await page.evaluate(() => { globalThis._laneRoute = bridge3d.ecdis.state.plan.route; });
    await page.click('#ecdis-panel .ec-mode[data-act="sar"]');
    assert.ok(await page.isVisible('#ecdis-panel [data-out="sar"]'));
    assert.equal(await page.getAttribute('#ecdis-panel .ec-mode[data-act="sar"]', 'aria-pressed'), 'true');
    await page.click('#ecdis-panel [data-act="sarPick"]');
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="sarPick"]', 'aria-pressed'), 'true');
    const box = await page.locator('#ecdis-panel .ec-chart > canvas').boundingBox();
    const at = [box.x + 40, box.y + box.height / 2];
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).matches('.ec-chart > canvas'), at), true, 'the pick is on the chart');
    await page.mouse.click(...at);
    const sar = () => page.evaluate(() => { const s = bridge3d.ecdis.state.sar; return { lkp: !!s.lkp, picking: s.picking, n: s.plan?.waypoints.length ?? 0, S: s.plan?.spacing.S ?? null }; });
    let s = await sar();
    assert.ok(s.lkp && !s.picking && s.n > 2, JSON.stringify(s));
    assert.match(await page.textContent('#ecdis-panel [data-sar="datum"]'), /°.*N.*°.*E/);
    assert.match(await page.textContent('#ecdis-panel [data-sar="s"]'), /NM/);
    // A sector search: nine legs through the datum; loaded as the route.
    await page.selectOption('#ecdis-panel [name="sarPattern"]', 'VS');
    s = await sar();
    assert.equal(s.n, 10, JSON.stringify(s));
    await page.click('#ecdis-panel [data-act="sarRoute"]');
    assert.deepEqual(await page.evaluate(() => [bridge3d.ecdis.state.plan.route.name, bridge3d.ecdis.state.plan.route.waypoints.length]), ['SAR VS', 10]);
    await page.click('#ecdis-panel [data-act="sarClear"]');
    assert.equal((await sar()).lkp, false);
    await page.focus('#ecdis-panel [data-out="sar"]');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#ecdis-panel [data-out="sar"]')));
    assert.equal(await page.getAttribute('#ecdis-panel .ec-mode[data-act="sar"]', 'aria-pressed'), 'false');
    await page.evaluate(() => { bridge3d.ecdis.setRoute(globalThis._laneRoute); delete globalThis._laneRoute; });
  });

  await step('route: lane plan, route check, editing on the chart, monitoring and BAM alerts', async () => {
    await page.evaluate(() => { bridge3d.ecdis.state.settings.safetyContour = 10; bridge3d.session.setTelegraph(0); });
    await page.click('#c-hdg');
    await page.keyboard.press('2');
    await page.click('#ecdis-panel [data-act="plan"]');
    assert.ok(await page.isVisible('#ecdis-panel [data-out="plan"]'));
    const rows = () => page.locator('#ecdis-panel [data-out="wpts"] tr').count();
    const rows0 = await rows();
    assert.ok(rows0 >= 4, `waypoints: ${rows0}`);
    await page.click('#ecdis-panel [data-act="planCheck"]');
    assert.match(await page.textContent('#ecdis-panel [data-out="check"]'), /Route check passed/);
    // Edit on the chart: a click on open chart inserts a waypoint after the selected one.
    await page.click('#ecdis-panel [data-act="planEdit"]');
    await page.click('#ecdis-panel [data-act="wpSelect"][data-i="0"]');
    const box = await page.locator('#ecdis-panel .ec-chart > canvas').boundingBox();
    const at = [box.x + 30, box.y + box.height - 30];
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).matches('.ec-chart > canvas'), at), true, 'insertion point is open chart');
    await page.mouse.click(...at);
    assert.equal(await rows(), rows0 + 1);
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.plan.route.waypoints[1].name), `WP${rows0}`);
    // A changed XTD limit rebuilds the route.
    await page.fill('#ecdis-panel input[name="xtd"][data-i="1"]', '250');
    await page.dispatchEvent('#ecdis-panel input[name="xtd"][data-i="1"]', 'change');
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.plan.route.legs[0].xtdM), 250);
    await page.click('#ecdis-panel [data-act="wpDelete"][data-i="1"]');
    assert.equal(await rows(), rows0);
    await page.click('#ecdis-panel [data-act="planLane"]');
    await page.focus('#ecdis-panel [data-out="plan"]');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.isVisible('#ecdis-panel [data-out="plan"]')));
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.plan.editing), false, 'closing the panel ends editing');
    // Focus goes back to the header's PLAN button, which shows the panel closed.
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.ec-mode[data-act="plan"]')), true, 'focus back on PLAN');
    assert.equal(await page.getAttribute('#ecdis-panel .ec-mode[data-act="plan"]', 'aria-pressed'), 'false');
    // Monitoring: the route box follows own ship.
    // Read in one frame: a frame between two reads may be one where the route was just set again and is
    // not monitored yet (*** in every cell), which a read per cell would take for a wrong cell.
    const routeBox = () => page.evaluate(() => Object.fromEntries(['rmon', 'wpt', 'wptNo', 'wttg', 'weta'].map((k) => [k, document.querySelector(`#ecdis-panel [data-out="${k}"]`).textContent])));
    await page.waitForFunction(() => document.querySelector('#ecdis-panel [data-out="rmon"]').textContent === 'MONITORED', null, { timeout: T(5000) });
    let rb = await routeBox();
    for (let i = 0; i < 20 && (rb.rmon !== 'MONITORED' || rb.wpt === '***'); i++) { await page.waitForTimeout(100); rb = await routeBox(); }
    assert.equal(rb.rmon, 'MONITORED', JSON.stringify(rb));
    assert.match(rb.wpt, /^WP\d+$/);
    // Her place in the route, the time to the next waypoint and her ETA there (UTC).
    assert.match(rb.wptNo, /^\d+\/\d+$/);
    assert.match(rb.wttg, /^(\d+:\d\d min|\d+:\d\d h|—)$/);
    assert.match(rb.weta, /^(\d\d:\d\d UTC|—)$/);
    // Off track: an unacknowledged alarm that flashes until acknowledged, then clears when back on track.
    // Stopped dead, set off square to her track and put back where she was, never undone by a relative
    // offset: with way on, where "back" landed depended on how long the runner took between the moves
    // (CI once timed out waiting for the alarm to clear).
    const track = await (await page.waitForFunction(() => {
      const s = bridge3d.session, i = bridge3d.ecdis.state.plan.info;
      if (!i) return null;
      s.setTelegraph(0); s.own.speed = 0;
      const c = i.course * Math.PI / 180;
      return { e: s.own.e, n: s.own.n, de: 400 * Math.cos(c), dn: -400 * Math.sin(c) };
    }, null, { timeout: T(5000) })).jsonValue();
    const offTrack = () => page.evaluate((t) => { const o = bridge3d.session.own; o.e = t.e + t.de; o.n = t.n + t.dn; }, track);
    const onTrack = () => page.evaluate((t) => { const o = bridge3d.session.own; o.e = t.e; o.n = t.n; }, track);
    // A wait that gives up says where the monitor had her, so a failure on CI explains itself.
    const seen = (wait) => wait.catch(async (err) => {
      const at = await page.evaluate(() => {
        const i = bridge3d.ecdis.state.plan.info, o = bridge3d.session.own;
        const alerts = [...document.querySelectorAll('#ecdis-panel [data-alert]')].map((li) => `${li.dataset.alert}.${li.className}`);
        // And the chain from the monitor to the page: the alert manager's list, the last list the frame
        // kept, the page's state and whether the ECDIS is still painted (its clock against the run's).
        const a = bridge3d, s = a.session;
        const bam = a.bam.list().map((x) => `${x.id}.${x.state}${x.active ? '' : '.off'}`);
        const kept = (a.lastAlerts ?? []).map((x) => x.id);
        const clock = document.querySelector('#ecdis-panel [data-out="clock"]')?.textContent;
        return JSON.stringify({ leg: i?.leg, element: i?.element, xtd: i && Math.round(i.xtd), limit: i?.xtdLimit, finished: i?.finished, own: [Math.round(o.e), Math.round(o.n)], sog: +s.sensors().sog.toFixed(1), alerts, bam, kept, layout: a.layout, phase: a.phase, paused: s.paused, result: s.result?.kind ?? null, frames: a.frames, hidden: document.hidden, dialogs: [...document.querySelectorAll('dialog[open]')].map((d) => d.id), clock, time: Math.round(s.time), bamClock: Math.round(a.bamClock) });
      }).catch(() => '?');
      err.message += `\n  route monitor: ${at}`;
      throw err;
    });
    await offTrack();
    await seen(page.waitForSelector('#ecdis-panel [data-alert="xtd"].is-unack', { timeout: T(5000) }));
    assert.match(await page.textContent('#ecdis-panel [data-out="xtd"]'), /^\d+ m S$/);
    // The status bar's indicator carries the top alert, unacknowledged.
    assert.equal(await page.getAttribute('#ecdis-panel [data-out="sbAlert"]', 'data-unack'), 'true');
    assert.notEqual(await page.getAttribute('#ecdis-panel [data-out="sbAlert"]', 'data-level'), 'none');
    await page.click('#c-alerts [data-alert="xtd"]');
    await seen(page.waitForSelector('#ecdis-panel [data-alert="xtd"]:not(.is-unack)', { timeout: T(5000) }));
    await onTrack();
    await seen(page.waitForFunction(() => !document.querySelector('#ecdis-panel [data-alert="xtd"]'), null, { timeout: T(5000) }));
    // Back on track before the ACK: the alert stays, cleared, until acknowledged, and the status bar
    // shows its top alert as cleared, not as a live condition.
    await offTrack();
    await seen(page.waitForSelector('#ecdis-panel [data-alert="xtd"].is-unack', { timeout: T(5000) }));
    await onTrack();
    await seen(page.waitForSelector('#ecdis-panel [data-alert="xtd"].is-rectified', { timeout: T(5000) }));
    await page.waitForFunction(() => {
      const li = document.querySelector('#ecdis-panel [data-out="alerts"] li');
      const sb = document.querySelector('#ecdis-panel [data-out="sbAlert"]');
      const cleared = li.classList.contains('is-rectified');
      return (sb.dataset.cleared === 'true') === cleared && sb.textContent.endsWith('(cleared)') === cleared;
    }, null, { timeout: T(5000) });
    await page.click('#c-alerts [data-alert="xtd"]');
    await seen(page.waitForFunction(() => !document.querySelector('#ecdis-panel [data-alert="xtd"]'), null, { timeout: T(5000) }));
    // K acknowledges from inside an ECDIS panel too; the arrows there do not steer.
    await page.click('#ecdis-panel .ec-mode[data-act="plan"]');
    await offTrack();
    await seen(page.waitForSelector('#ecdis-panel [data-alert="xtd"].is-unack', { timeout: T(5000) }));
    await page.focus('#ecdis-panel [data-out="plan"]');
    const helm0 = await page.evaluate(() => bridge3d.session.own.helm);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => bridge3d.session.own.helm), helm0);
    // One K acknowledges one alert, the most important unacknowledged one (traffic may outrank XTD).
    const unack = () => page.evaluate(() => document.querySelectorAll('#ecdis-panel [data-alert].is-unack').length);
    const before = await unack();
    await page.keyboard.press('k');
    await page.waitForFunction((n) => document.querySelectorAll('#ecdis-panel [data-alert].is-unack').length === n - 1, before, { timeout: T(5000) });
    await onTrack();
    await page.keyboard.press('Escape');
    await page.keyboard.press('1');
  });

  await step("mariner's objects: AUTO along the lane plan follows the safety contour; a no-go drawn by hand raises its alert and fails the route check; an abort point on the track", async () => {
    await page.click('#c-hdg');
    await page.keyboard.press('2');
    await page.click('#ecdis-panel [data-act="plan"]');
    await page.click('#ecdis-panel [data-act="planLane"]');
    const sum = () => page.textContent('#ecdis-panel [data-out="objSum"]');
    const contour = await page.evaluate(() => bridge3d.ecdis.state.settings.safetyContour);
    assert.match(await sum(), new RegExp(`^AUTO \\(${contour} m safety contour\\): \\d+ no-go areas?, \\d+ abort points?, \\d+ clearing bearings?(, \\d+ parallel index lines?)?\\.$`));
    // A deeper safety contour: AUTO draws them again, over more water.
    const setContour = (v) => page.evaluate((v) => {
      const f = document.querySelector('#ecdis-panel select[name="safetyContour"]');
      f.value = String(v);
      f.dispatchEvent(new Event('change', { bubbles: true }));
    }, v);
    const corners = () => page.evaluate(() => bridge3d.ecdis.state.objects.drawn.filter((o) => o.kind === 'nogo').reduce((t, g) => t + g.ring.length, 0));
    const deeper = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#ecdis-panel select[name="safetyContour"] option')].map((o) => Number(o.value)).filter((v) => v <= 30)));
    const at = await corners();
    await setContour(deeper);
    assert.match(await sum(), new RegExp(`^AUTO \\(${deeper} m safety contour\\)`));
    assert.ok(await corners() > at, `${at} → ${await corners()} corners`);
    await setContour(contour);
    // AUTO off: only what is drawn by hand, and nothing is.
    await page.click('#ecdis-panel .ec-obj-head label');
    assert.match(await sum(), /^AUTO off/);
    assert.equal(await page.locator('#ecdis-panel [data-out="objs"] li').count(), 0);
    // A no-go area by hand round own ship (stopped), the view panned to put her clear of the plan panel.
    const pts = await page.evaluate(() => {
      const st = bridge3d.ecdis.state, o = bridge3d.session.own;
      bridge3d.session.setTelegraph(0); o.speed = 0;
      st.follow = false; st.view.ce = o.e + 300 * st.view.scale; st.view.cn = o.n;
      const r = document.querySelector('#ecdis-panel .ec-chart > canvas').getBoundingClientRect();
      const [x, y] = bridge3d.ecdis.renderer.toScreen(st.view, o.e, o.n);
      return [[-40, -40], [40, -40], [40, 40], [-40, 40], [-40, -40]].map(([dx, dy]) => [r.x + x + dx, r.y + y + dy]);
    });
    for (const p of pts) assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).matches('.ec-chart > canvas'), p), true, `${p} is open chart`);
    await page.click('#ecdis-panel [data-act="objTool"][data-tool="nogo"]');
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="objTool"][data-tool="nogo"]', 'aria-pressed'), 'true');
    for (const p of pts) await page.mouse.click(...p);
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="objTool"][data-tool="nogo"]', 'aria-pressed'), 'false');
    assert.deepEqual(await page.evaluate(() => bridge3d.ecdis.state.objects.list.map((o) => [o.kind, o.id, o.ring.length])), [['nogo', 'NG-U1', 4]]);
    assert.match(await page.textContent('#ecdis-panel [data-out="objs"]'), /No-go NG-U1/);
    // She is in it: a warning.
    await page.waitForSelector('#ecdis-panel [data-alert="nogo-in-NG-U1"].is-unack', { state: 'attached', timeout: T(5000) });
    // The route from where she was planned starts in it or by it: the route check fails.
    await page.click('#ecdis-panel [data-act="planCheck"]');
    assert.match(await page.textContent('#ecdis-panel [data-out="check"]'), /Leg 1 (track|corridor) runs into no-go area NG-U1/);
    // An abort point on the track by her.
    await page.click('#ecdis-panel [data-act="objTool"][data-tool="abort"]');
    await page.mouse.click(pts[0][0] + 40, pts[0][1] + 40);
    assert.deepEqual(await page.evaluate(() => bridge3d.ecdis.state.objects.list.map((o) => o.name ?? o.id)), ['NG-U1', 'ABORT U1']);
    // Deleted: the warning is rectified (shown until acknowledged, BAM) and the check is run again.
    await page.click('#ecdis-panel [data-act="objDelete"][data-id="NG-U1"]');
    await page.click('#ecdis-panel [data-act="objDelete"][data-id="AB-U1"]');
    await page.waitForFunction(() => {
      const a = document.querySelector('#ecdis-panel [data-alert="nogo-in-NG-U1"]');
      return !a || a.classList.contains('is-rectified');
    }, null, { timeout: T(5000) });
    // Acknowledged (K takes the top one first), so the steps after it start with no alert of this one's.
    for (let i = 0; i < 8 && await page.$('#ecdis-panel [data-alert="nogo-in-NG-U1"]'); i++) {
      await page.focus('#ecdis-panel [data-out="plan"]');
      await page.keyboard.press('k');
      await page.waitForTimeout(250);
    }
    assert.doesNotMatch(await page.textContent('#ecdis-panel [data-out="check"]'), /no-go/);
    await page.click('#ecdis-panel .ec-obj-head label');
    assert.match(await sum(), /^AUTO \(/);
    await page.evaluate(() => { bridge3d.ecdis.state.follow = true; });
    await page.click('#ecdis-panel .ec-mode[data-act="plan"]');
    await page.keyboard.press('1');
  });

  await step('radar controls and the ECDIS radar overlay', async () => {
    await page.click('#radar-panel [data-radar="out"]');
    assert.equal(await page.evaluate(() => bridge3d.radar.state.range), 5);
    await page.click('#radar-panel [data-radar="pres"]');
    assert.equal(await page.textContent('#radar-panel [data-radar="pres"]'), 'N UP');
    const box = await page.locator('#radar-canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2 + 60, box.y + box.height / 2 - 60);
    const ebl = await page.evaluate(() => bridge3d.radar.state.ebl.bearing);
    assert.ok(ebl > 30 && ebl < 60, `EBL ${ebl}`);
    // Parallel index: PI shows its set row and a first line along the present leg; SET, then a click on
    // the PPI runs the selected line through that point (EBL and VRM stay); CLR clears it.
    await page.click('#radar-panel [data-radar="pi"]');
    assert.equal(await page.isVisible('#pi-set'), true);
    const first = await page.evaluate(() => ({ line: bridge3d.radar.state.pi.lines[0], leg: bridge3d.ecdis.state.plan.info?.course }));
    assert.ok(first.line.on && first.line.offset === 0 && Math.abs(((first.line.bearing - first.leg + 540) % 360) - 180) < 0.1, JSON.stringify(first));
    await page.click('#radar-panel [data-radar="pisel"]');
    assert.equal(await page.textContent('#radar-panel [data-radar="pisel"]'), 'PI 2');
    await page.fill('#radar-panel [name="piBearing"]', '90');
    await page.click('#radar-panel [data-radar="piset"]');
    // A click on a point 1 NM south and 0.4 NM east of her, found and clicked in one go (the PPI's size
    // can still be settling after the set row came up). A MouseEvent drops the fraction of a pixel, and one is
    // some 75 m on this PPI: the click goes to the nearest whole one, at most half a pixel off.
    const set = await page.evaluate(() => {
      const own = bridge3d.session.own, canvas = document.querySelector('#radar-canvas');
      const [x, y] = bridge3d.radar.screenOf(own.e + 0.4 * 1852, own.n - 1852, own), rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new MouseEvent('click', { clientX: Math.round(rect.left + x), clientY: Math.round(rect.top + y), bubbles: true }));
      return { pi: bridge3d.radar.state.pi, ebl: bridge3d.radar.state.ebl.bearing };
    });
    // On 090° a point 1 NM south of her is 1 NM to starboard (to a pixel's worth).
    assert.ok(set.pi.lines[1].on && set.pi.lines[1].bearing === 90 && Math.abs(set.pi.lines[1].offset - 1852) < 60, JSON.stringify(set));
    assert.equal(set.pi.set, false);
    assert.equal(set.ebl, ebl, 'the click set the PI line, not the EBL');
    assert.equal(await page.inputValue('#radar-panel [name="piOffset"]'), (set.pi.lines[1].offset / 1852).toFixed(2));
    await page.click('#radar-panel [data-radar="piclr"]');
    assert.equal(await page.evaluate(() => bridge3d.radar.state.pi.lines[1].on), false);
    await page.click('#radar-panel [data-radar="pi"]');
    assert.equal(await page.isVisible('#pi-set'), false);
    // Acquisition zones: AZ shows the set row (AZ 1, the starting ring); AZ 2, SET and two corners make a
    // sector relative to her head, clockwise from the first; CLR turns it off.
    await page.click('#radar-panel [data-radar="az"]');
    assert.equal(await page.isVisible('#az-set'), true);
    assert.equal(await page.textContent('#az-out'), '3.0–6.0 NM, all round');
    await page.click('#radar-panel [data-radar="azsel"]');
    assert.equal(await page.textContent('#az-out'), 'off');
    await page.click('#radar-panel [data-radar="azset"]');
    const zone = await page.evaluate(() => {
      const own = bridge3d.session.own, canvas = document.querySelector('#radar-canvas'), rect = canvas.getBoundingClientRect();
      const click = (rel, nm) => {
        const b = (own.heading + rel) * Math.PI / 180;
        const [x, y] = bridge3d.radar.screenOf(own.e + Math.sin(b) * nm * 1852, own.n + Math.cos(b) * nm * 1852, own);
        canvas.dispatchEvent(new MouseEvent('click', { clientX: Math.round(rect.left + x), clientY: Math.round(rect.top + y), bubbles: true }));
      };
      click(-30, 0.5); click(30, 1.2);
      return { z: bridge3d.session.tt.zones[1], set: bridge3d.radar.state.az.set, ebl: bridge3d.radar.state.ebl.bearing };
    });
    assert.ok(zone.z.on && Math.abs(zone.z.inner - 926) < 120 && Math.abs(zone.z.outer - 2222) < 120, JSON.stringify(zone));
    assert.ok(Math.abs(((zone.z.from - 330 + 540) % 360) - 180) < 4 && Math.abs(((zone.z.to - 30 + 540) % 360) - 180) < 4, JSON.stringify(zone));
    assert.equal(zone.set, 0);
    assert.equal(zone.ebl, ebl, 'the clicks set the zone, not the EBL');
    assert.match(await page.textContent('#az-out'), /^0\.[456]–1\.[123] NM, 3[23]\d°–0[23]\d° R$/);
    await page.click('#radar-panel [data-radar="azclr"]');
    assert.equal(await page.evaluate(() => bridge3d.session.tt.zones[1].on), false);
    await page.click('#radar-panel [data-radar="az"]');
    assert.equal(await page.isVisible('#az-set'), false);
    // Echo trails: off, 1, 3, 6 minutes; true or relative.
    await page.click('#radar-panel [data-radar="trails"]');
    await page.click('#radar-panel [data-radar="trailmode"]');
    assert.deepEqual(await page.evaluate(() => [bridge3d.radar.state.trails, bridge3d.radar.state.trailMode]), [1, 'R']);
    assert.equal(await page.textContent('#radar-panel [data-radar="trails"]'), 'TRL 1');
    assert.equal(await page.textContent('#radar-panel [data-radar="trailmode"]'), 'TRL R');
    await page.waitForTimeout(600);
    for (let i = 0; i < 3; i++) await page.click('#radar-panel [data-radar="trails"]');
    await page.click('#radar-panel [data-radar="trailmode"]');
    assert.deepEqual(await page.evaluate(() => [bridge3d.radar.state.trails, bridge3d.radar.state.trailMode]), [0, 'T']);
    // The data column: the radar's settings, own ship's sensors and position, the cursor.
    const rout = (k) => page.textContent(`#radar-panel [data-rout="${k}"]`);
    // It is painted a few times a second: wait for what the last click changed.
    await page.waitForFunction(() => ['range', 'trails'].map((k) => document.querySelector(`#radar-panel [data-rout="${k}"]`).textContent).join() === '6 NM,OFF', null, { timeout: T(5000) });
    assert.deepEqual([await rout('pulse'), await rout('mode'), await rout('trails'), await rout('tx')], ['MP', 'N UP RM', 'OFF', 'TX']);
    assert.match(await rout('hdg'), /^\d{3}\.\d°$/);
    assert.match(await rout('lat'), /^\d{2}°\d{2}\.\d{3}'[NS]$/);
    assert.match(await rout('ebl'), /^0[3-5]\d\.\d°T$/);
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 60);
    await page.waitForFunction(() => /^3[0-2]\d\.\d°T$/.test(document.querySelector('#radar-panel [data-rout="cbrg"]').textContent), null, { timeout: T(5000) });
    assert.match(await rout('clat'), /^\d{2}°\d{2}\.\d{3}'[NS]$/);
    // The crosshair stays put while the range changes under it: its range doubles from 6 to 12 NM.
    const nm = async () => parseFloat(await rout('crng'));
    const near = await nm();
    await page.evaluate(() => bridge3d.radar.setRange(bridge3d.radar.state.range + 1));
    await page.waitForFunction((d) => Math.abs(parseFloat(document.querySelector('#radar-panel [data-rout="crng"]').textContent) - 2 * d) < 0.01, near, { timeout: T(5000) });
    assert.ok(Math.abs(parseFloat((await page.textContent('#radar-cursor')).split('T')[1]) - 2 * near) < 0.02, 'the cursor line too');
    await page.evaluate(() => bridge3d.radar.setRange(bridge3d.radar.state.range - 1));
    // The alert box lists what the ECDIS's does.
    await page.waitForTimeout(T(300));
    assert.equal(await page.locator('#radar-panel [data-rout="alerts"] li').count(), await page.locator('#ecdis-panel [data-out="alerts"] li').count());
    // HL OFF: the heading line is off only while the button is held.
    const hl = page.locator('#radar-panel [data-radar="hl"]');
    await hl.dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true });
    assert.equal(await page.evaluate(() => bridge3d.radar.state.hlOff), true, 'held');
    await hl.dispatchEvent('pointerup', { pointerId: 1, isPrimary: true });
    assert.equal(await page.evaluate(() => bridge3d.radar.state.hlOff), false, 'let go');
    // Not the other buttons: a right press does not hold it.
    await hl.dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true, button: 2 });
    assert.equal(await page.evaluate(() => bridge3d.radar.state.hlOff), false, 'right button');
    await page.click('#ecdis-panel [data-act="overlay"]');
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.overlay), true);
  });

  await step('layouts switch between the full bridge and single stations', async () => {
    await page.keyboard.press('2');
    assert.equal(await page.isVisible('#radar-panel'), false);
    assert.equal(await page.isVisible('#ecdis-panel'), true);
    assert.equal(await page.isVisible('#window-panel'), false);
    await page.keyboard.press('3');
    assert.equal(await page.isVisible('#radar-panel'), true);
    await page.keyboard.press('4');
    assert.equal(await page.isVisible('#window-panel'), true);
    // The 3D window draws again after being hidden behind the single-station layouts.
    const r0 = await page.evaluate(() => bridge3d.view3d.renders);
    await page.waitForFunction((n) => bridge3d.view3d.renders > n + 5, r0, { timeout: T(10000) });
    const pose = await page.evaluate(() => bridge3d.session.traffic.ships.every((s) => Number.isFinite(s.pose0?.e) && Number.isFinite(s.pose0?.n)));
    assert.ok(pose, 'traffic render poses are finite');
    await shot(page, 'strait-window.png');
    await page.keyboard.press('1');
    for (const id of ['#window-panel', '#ecdis-panel', '#radar-panel', '#conning']) assert.ok(await page.isVisible(id), id);
    await shot(page, 'strait-bridge.png');
  });

  await step('pause and time warp', async () => {
    await page.keyboard.press(' ');
    const t0 = await page.evaluate(() => [bridge3d.session.time, bridge3d.radar.sweep]);
    await page.waitForTimeout(600);
    assert.deepEqual(await page.evaluate(() => [bridge3d.session.time, bridge3d.radar.sweep]), t0, 'time and the antenna stop on pause');
    await page.keyboard.press(' ');
    await page.click('#btn-warp');
    assert.equal(await page.textContent('#btn-warp'), '×2');
  });

  group = 1;
  await step('a lighter bridge: the setup in one screen, the Tools menu, keys big enough, alerts and sources in full, and a night without white', async () => {
    // A 1366x768 laptop: the area, her ship, the weather and Start without scrolling.
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      await open(page, srv.url);
      await page.waitForSelector('#area-chart.on-chart');
      const seenWhole = await page.evaluate(() => {
        const foot = document.querySelector('#setup .actions').getBoundingClientRect().top;
        return Object.fromEntries(['#area-chart', '#setup [name="ship"]', '[data-choice="visibility"] .choice', '[data-choice="sea"] .choice', '[data-choice="daylight"] .choice']
          .map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [q, b.height > 0 && b.top >= 0 && b.bottom <= foot]; }));
      });
      assert.deepEqual(Object.values(seenWhole), [true, true, true, true, true], JSON.stringify(seenWhole));
      await shot(page, 'setup-1366.png');

      await open(page, `${srv.url}?area=istanbul&seed=4&no3d=1&daylight=night`);
      await ready(page);
      // One row, her area and her name whole.
      const bar = await page.evaluate(() => {
        const v = document.querySelector('.voyage'), h = document.querySelector('.appbar').getBoundingClientRect().height;
        return { h, whole: v.scrollWidth <= v.clientWidth, buttons: [...document.querySelectorAll('.appbar button')].filter((b) => b.checkVisibility()).length };
      });
      assert.ok(bar.h < 48 && bar.whole && bar.buttons <= 14, JSON.stringify(bar));

      // The menu: by the keyboard, the arrows on its entries and not on her telegraph; Escape and a choice close it.
      const engine = await page.textContent('#c-engine');
      await page.focus('#btn-tools');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#tools-menu:popover-open');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-anchors');
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-tugs');
      assert.equal(await page.textContent('#c-engine'), engine, 'the telegraph left alone');
      await page.keyboard.press('Escape');
      await page.waitForSelector('#tools-menu:popover-open', { state: 'detached' });
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-tools', 'the focus back on the button');
      await tool(page, '#btn-sounder');
      await page.waitForSelector('#sounder:not([hidden])');
      assert.equal(await page.isVisible('#tools-menu'), false, 'closed by the choice');
      assert.ok(await page.evaluate(() => document.querySelector('#btn-tools').hasAttribute('data-on')), 'the button tells that a panel is open');
      await page.keyboard.press('u');
      await page.waitForSelector('#sounder', { state: 'hidden' });
      await page.waitForFunction(() => !document.querySelector('#btn-tools').hasAttribute('data-on'));

      // The keys wanted fastest: 24 px each way at least (WCAG 2.5.8).
      const small = await page.evaluate(() => [...document.querySelectorAll('.ec-ack, .steer-mode button, .screens button')].filter((b) => b.checkVisibility())
        .map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 24 || r.height < 24).map(([t, r]) => `${t} ${r.width}x${r.height}`));
      assert.deepEqual(small, []);

      // The chart's sources: a line cut at the panel's edge, in full with the keyboard on it.
      await page.focus('#ecdis-panel .ec-permanent');
      assert.ok(await page.evaluate(() => { const s = document.querySelector('#ecdis-panel .ec-permanent > span'); return s.scrollWidth <= s.clientWidth + 1 && s.clientHeight > 20; }), 'the sources in full');
      // The top alert: cut in the bar, in full on a press, gone with a second.
      await page.evaluate(() => { const own = bridge3d.session.own, t = bridge3d.session.traffic.ships[0]; t.e = own.e + 300; t.n = own.n + 900; });
      await page.waitForSelector('#ecdis-panel [data-out="sbAlert"]:not([data-level="none"])', { timeout: T(15000) });
      await page.evaluate(() => { bridge3d.session.paused = true; });
      await page.click('#ecdis-panel [data-out="sbAlert"]');
      const full = await page.evaluate(() => { const p = document.querySelector('#ec-alert-full'), a = document.querySelector('#ecdis-panel [data-out="sbAlert"]'); return { same: p.textContent === a.textContent, whole: !p.hidden && p.scrollWidth <= p.clientWidth + 1, tip: a.title === a.textContent }; });
      assert.deepEqual(full, { same: true, whole: true, tip: true });
      await page.click('#ecdis-panel [data-out="sbAlert"]');
      assert.equal(await page.isVisible('#ec-alert-full'), false);

      // Every panel has its heading; none skips a level.
      const levels = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4,[role="heading"]')].filter((h) => h.checkVisibility()).map((h) => Number(h.ariaLevel ?? h.tagName[1])));
      assert.ok(levels.every((l, k) => !k || l <= levels[k - 1] + 1), levels.join(' '));

      // Night: nothing near white on the app bar or the conning (its alerts apart), and less still as BRILL goes down.
      const brightest = () => page.evaluate(() => {
        const lum = (c) => { const m = c.match(/[\d.]+/g)?.map(Number); if (!m || (m[3] ?? 1) < 0.3) return 0; const f = (x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4); return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
        let top = { l: 0 };
        for (const el of document.querySelectorAll('.appbar *, .conning > :not(.alerts-block) *')) {
          if (!el.checkVisibility()) continue;
          const cs = getComputedStyle(el), text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
          let l = Math.max(lum(cs.backgroundColor), ...(cs.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []).map(lum), text ? lum(cs.color) : 0);
          for (let p = el; p; p = p.parentElement) l *= Number(getComputedStyle(p).opacity);
          if (l > top.l) top = { l, el: `${el.tagName}#${el.id}.${el.className}` };
        }
        return top;
      });
      const night = await brightest();
      assert.ok(night.l < 0.6, `${night.el} ${night.l.toFixed(2)}`);
      while (!/ 1$/.test(await page.textContent('#ecdis-panel [data-act="brill"]'))) await page.click('#ecdis-panel [data-act="brill"]');
      const dim = await brightest();
      assert.ok(dim.l < night.l * 0.7, `${dim.l.toFixed(2)} after ${night.l.toFixed(2)}`);
      await shot(page, 'night-panels.png');
    } finally { await page.setViewportSize({ width: 1600, height: 1000 }); }
  });

  await step('own ships: the set-up\'s list in three groups; a Moss LNG carrier seen from her own bridge over her spheres', async () => {
    // On the main page: a second tab's first 3D frames starve on a CI runner while this one renders.
    const own = page;
    await open(own, `${srv.url}?area=istanbul&layout=window&ship=lng&seed=3&density=light`);
    await ready(own);
    const groups = await own.$$eval('select[name="ship"] optgroup', (gs) => gs.map((g) => [g.label, g.children.length]));
    assert.deepEqual(groups, [['Cargo ships', 5], ['Passenger ships', 2], ['Tugs and small craft', 4]]);
    await own.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
    const seen = await own.evaluate(() => {
      const s = bridge3d.session, { scene } = bridge3d.view3d.scene;
      return { type: s.own.spec.type, L: s.own.spec.L, near: scene.getObjectByName('ownship-near')?.visible ?? false, cabin: scene.getObjectByName('wheelhouse')?.visible };
    });
    assert.deepEqual(seen, { type: 'lng', L: 290, near: true, cabin: true });
  });

  // VHF voice between two tabs, in its own context.
  await step('multiplayer: VHF voice: hold V to talk on the set\'s channel; heard by the ship on it, not by one on another', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['microphone'] });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) });

      // Her VHF window: the talk key, the set's power and its reach for her ship.
      await guest.click('#btn-vhf');
      await guest.waitForSelector('#vhf-voice:not([hidden])');
      assert.match(await guest.textContent('#vhf-air'), /^Ch 16 · 25 W · reach ~\d+ NM$/);
      const reach25 = Number((await guest.textContent('#vhf-air')).match(/~(\d+)/)[1]);
      await guest.click('#vhf-power');
      await guest.waitForFunction(() => /1 W/.test(document.querySelector('#vhf-air').textContent));
      const reach1 = Number((await guest.textContent('#vhf-air')).match(/~(\d+)/)[1]);
      assert.ok(reach1 < reach25 * 0.5, `1 W ${reach1} NM, 25 W ${reach25} NM`);
      await guest.click('#vhf-power');

      // Hold V for a second: her voice goes out on 16 and the instructor's set, on 16, hears it.
      await guest.evaluate(() => document.activeElement?.blur());
      await guest.keyboard.down('v');
      await guest.waitForFunction(() => document.querySelector('#vhf-ptt').getAttribute('aria-pressed') === 'true' && /^TX · Ch 16/.test(document.querySelector('#vhf-air').textContent));
      await guest.waitForFunction(() => bridge3d.net.talk.state.blocks >= 6, null, { timeout: T(15000) });
      // The fake microphone's beep, not silence, after the low-pass and the 8 kHz.
      assert.ok(await guest.evaluate(() => bridge3d.net.talk.state.level) > 0.02, 'her voice is in the blocks');
      await guest.keyboard.up('v');
      await guest.waitForFunction(() => !bridge3d.net.talk.keyed && document.querySelector('#vhf-ptt').getAttribute('aria-pressed') === 'false');
      await host.waitForFunction(() => bridge3d.net.talk.state.heard >= 6, null, { timeout: T(15000) }).catch(async (e) => {
        const sent = await guest.evaluate(() => ({ blocks: bridge3d.net.talk.state.blocks, ch: bridge3d.session.dsc?.channel, e: Math.round(bridge3d.session.own.e), n: Math.round(bridge3d.session.own.n) }));
        const heard = await host.evaluate(() => ({ ...bridge3d.net.talk.state, ch: bridge3d.session.dsc?.channel, e: Math.round(bridge3d.session.own.e), n: Math.round(bridge3d.session.own.n) }));
        throw new Error(`${e.message}; sent ${JSON.stringify(sent)}, heard ${JSON.stringify(heard)}`);
      });
      await host.waitForFunction(() => /SEA CAT\s+Ch 16: voice/.test(document.querySelector('#vhf-log').textContent), null, { timeout: T(5000) });

      // The instructor's set on 12: her next call on 16 is not heard there.
      const heard = await host.evaluate(() => { bridge3d.session.dsc.setChannel(12); return bridge3d.net.talk.state.heard; });
      const sent = await guest.evaluate(() => bridge3d.net.talk.state.blocks);
      await guest.dispatchEvent('#vhf-ptt', 'pointerdown', { button: 0, pointerId: 1, isPrimary: true });
      await guest.waitForFunction((n) => bridge3d.net.talk.state.blocks >= n + 4, sent, { timeout: T(15000) }).catch(async (e) => {
        const saw = await guest.evaluate(() => { const { blocks, tx, error } = bridge3d.net.talk.state; return { keyed: bridge3d.net.talk.keyed, blocks, tx, error }; });
        throw new Error(`${e.message}; sent ${sent}, saw ${JSON.stringify(saw)}`);
      });
      await guest.dispatchEvent('#vhf-ptt', 'pointerup', { button: 0, pointerId: 1, isPrimary: true });
      await guest.waitForFunction(() => !bridge3d.net.talk.keyed);
      await host.waitForTimeout(600);
      assert.equal(await host.evaluate(() => bridge3d.net.talk.state.heard), heard, 'not on 12');

      // Her V typed in a field is a letter, not the key.
      await guest.fill('#vhf-text', '');
      await guest.focus('#vhf-text');
      await guest.keyboard.press('v');
      assert.equal(await guest.inputValue('#vhf-text'), 'v');
      assert.equal(await guest.evaluate(() => bridge3d.net.talk.keyed), false);
      await shot(guest, 'multiplayer-vhf-voice.png');
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: the instructor as the VTS: no ship, the instructor station, and calls with a message marker', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/GLTFLoader/.test(m.text())) errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&as=vts&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      assert.equal(await host.inputValue('select[name="hostas"]'), 'vts');
      assert.ok(await host.isVisible('select[name="vtslevel"]'), 'the VTS service is chosen with it');
      assert.equal(await host.inputValue('select[name="vtslevel"]'), 'nas');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      assert.match(await host.textContent('#muster-roster'), /ISTANBUL VTS[\s\S]*VTS/);
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) });
      // The instructor station, no conning, no bridge to go to; a card for her ship only.
      assert.equal(await host.evaluate(() => bridge3d.layout), 'instructor');
      assert.match(await host.textContent('#ship-name'), /VTS/);
      assert.match(await host.textContent('#net-chip'), /· 1 ship$/);
      assert.equal(await host.isVisible('#conning'), false);
      assert.equal(await host.isVisible('[data-layout-btn="bridge"]'), false);
      assert.ok(await host.isVisible('[data-layout-btn="radar"]'));
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press('1');
      assert.equal(await host.evaluate(() => bridge3d.layout), 'instructor', 'no bridge for the VTS');
      await host.waitForFunction(() => document.querySelectorAll('#ov-cards .ov-card').length === 1, null, { timeout: T(20000) });
      assert.match(await host.textContent('#ov-cards'), /SEA CAT/);
      // Her traffic has no ship of his.
      assert.equal(await guest.evaluate(() => bridge3d.session.traffic.ships.some((t) => /VTS/.test(t.name ?? ''))), false);
      // The VHF: the markers his service allows; a call goes out with its marker first.
      await host.click('#btn-vhf');
      assert.ok(await host.isVisible('#vhf-marker'));
      const markers = await host.$$eval('#vhf-marker option', (o) => o.map((x) => x.value).filter(Boolean));
      assert.ok(markers.includes('ADVICE') && !markers.includes('INSTRUCTION'), markers.join());
      await host.selectOption('#vhf-marker', 'ADVICE');
      await host.fill('#vhf-text', 'Advise you to reduce speed in the area.');
      await host.click('#vhf-send');
      await guest.waitForFunction(() => [...document.querySelectorAll('#vhf-log li')].some((li) => /ISTANBUL VTS[\s\S]*ADVICE\. Advise you to reduce speed/.test(li.textContent)), null, { timeout: T(20000) });
      await host.screenshot({ path: 'test-results/vts-seat.png' });
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });


  await step('telegraph handle: held and pulled it goes one detent at a time; let go, the order is set; a short pull stays', async () => {
    await open(page, `${srv.url}?area=imazu&drill=1&seed=3&mode=assessment`);
    await ready(page);
    await page.evaluate(() => bridge3d.session.setTelegraph(0));
    const lever = page.locator('#tg-lever');
    await lever.scrollIntoViewIfNeeded();
    const r = await lever.boundingBox();
    const x = (i) => r.x + 9 + (r.width - 18) * i / 7, y = r.y + r.height / 2;
    await page.evaluate(() => {
      const el = document.querySelector('#tg-lever');
      window.tgSeen = [];
      new MutationObserver(() => { if (window.tgSeen.at(-1) !== el.dataset.order) window.tgSeen.push(el.dataset.order); })
        .observe(el, { attributes: true, attributeFilter: ['data-order'] });
    });
    // From STOP, pulled at once to the far right: it goes through every ahead order, one at a time.
    await page.mouse.move(x(3), y);
    await page.mouse.down();
    await page.mouse.move(x(7) + 30, y, { steps: 2 });
    await page.waitForFunction(() => window.tgSeen.at(-1) === '4', null, { timeout: T(5000) })
      .catch(async (e) => { throw new Error(`${e.message}; seen ${await page.evaluate(() => window.tgSeen.join(','))}`); });
    assert.deepEqual(await page.evaluate(() => window.tgSeen), ['0', '1', '2', '3', '4']);
    assert.equal(await page.textContent('#c-engine'), 'Full ahead?');
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), 0, 'not set while held');
    await page.mouse.up();
    await page.waitForFunction(() => bridge3d.session.own.telegraph === 4 && document.querySelector('#c-engine').textContent === 'Full ahead', null, { timeout: T(5000) });
    // A short pull (under the detent's hold) and let go: still full ahead.
    await page.waitForFunction(() => !document.querySelector('#tg-lever').classList.contains('tg-held'), null, { timeout: T(2000) });
    await page.mouse.move(x(7), y);
    await page.mouse.down();
    await page.mouse.move(x(6.6), y, { steps: 3 });
    await page.waitForTimeout(400);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), 4);
    // The buttons still set it, and the handle follows.
    await page.click('#telegraph [data-order="-2"]');
    await page.waitForFunction(() => {
      const h = document.querySelector('#tg-lever .tg-handle').getBoundingClientRect(), l = document.querySelector('#tg-lever').getBoundingClientRect();
      return Math.abs(h.left + h.width / 2 - (l.left + 9 + (l.width - 18) * 1 / 7)) < 2;
    }, null, { timeout: T(5000) });
  });
  await step('multiplayer: a host and a station in two tabs muster, run one exercise and share the clock', async () => {
    await letGo(page);
    // Two tabs of one browser (netplay's local transport); /games/netplay.js is the tests' pinned copy.
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      assert.equal(await host.inputValue('select[name="play"]'), 'host');
      assert.equal(await host.isVisible('input[name="room"]'), false, 'no code to type when hosting');
      assert.equal(await host.isVisible('[data-choice="mob"]'), false, 'no drills in a multiplayer exercise');
      // A code typed for a join, then hidden, does not block Open the exercise.
      await host.selectOption('select[name="play"]', 'join');
      await host.fill('input[name="room"]', 'AB');
      await host.selectOption('select[name="play"]', 'host');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      assert.match(code, /^[A-Z0-9]{4,5}$/);
      assert.match(await host.textContent('#net-chip'), new RegExp(`^${code} · 1 ship$`));
      assert.match(await host.textContent('#muster-status'), /in this browser/);

      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      assert.equal(await guest.inputValue('input[name="room"]'), code);
      assert.equal(await guest.isVisible('.area-card'), false, 'a station takes the host\'s area');
      await guest.selectOption('select[name="ship"]', 'ferry');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await guest.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2 && /Istanbul/.test(document.querySelector('#muster-brief').textContent), null, { timeout: T(20000) });
      assert.match(await guest.textContent('#muster-roster tr[data-mine]'), /SEA CAT \(you\)/);
      assert.equal(await guest.isVisible('#muster-start'), false, 'only the instructor starts it');

      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run' && !bridge3d.session.paused, null, { timeout: T(30000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session, null, { timeout: T(30000) });
      const seats = await host.evaluate(() => bridge3d.net.seats.map((x) => ({ seat: x.seat, id: x.id, mmsi: x.mmsi })));
      assert.equal(seats.length, 2);
      assert.match(await guest.textContent('#ship-name'), /ferry/i);
      // Each sees the other on AIS (class A reports every few seconds), and has her in the traffic the
      // radar and the chart draw: the station under the seat's id, the host as the ship her world steps.
      const ais = (page, mmsi) => page.waitForFunction((m) => bridge3d.sensorTargets.some((t) => t.id === `ais${m}`), mmsi, { timeout: T(40000) });
      await ais(guest, seats[0].mmsi);
      await ais(host, seats[1].mmsi);
      assert.ok(await guest.evaluate((id) => bridge3d.session.traffic.ships.some((t) => t.id === id), seats[0].id));
      assert.ok(await host.evaluate((seat) => bridge3d.session.traffic.ships.includes(bridge3d.net.host.world.shipOf(seat)), seats[1].seat));
      // The GMDSS sets are on the air: her distress alert, under her AIS MMSI, sounds the instructor's set and
      // lights its pip; her self-cancel silences it.
      const mmsi = String(seats[1].mmsi).padStart(9, '0');
      assert.equal(await guest.evaluate(() => bridge3d.session.dsc.id.mmsi), mmsi);
      await guest.evaluate(() => bridge3d.session.dsc.sendDistress('fire'));
      await host.waitForFunction((m) => bridge3d.session.dsc.alarm && bridge3d.session.dsc.rx.some((x) => x.kind === 'distress' && x.mmsi === m), mmsi, { timeout: T(15000) });
      await host.waitForSelector('#gmdss-pip.alarm:not([hidden])', { timeout: T(5000) });
      assert.match(await host.textContent('#vhf-log'), /DSC DISTRESS FIRE/);
      await guest.evaluate(() => bridge3d.session.dsc.selfCancel());
      await host.waitForFunction(() => !bridge3d.session.dsc.alarm, null, { timeout: T(15000) });
      // Her ship is where the host has her.
      const gap = async () => {
        const g = await guest.evaluate(() => ({ e: bridge3d.session.own.e, n: bridge3d.session.own.n }));
        const h = await host.evaluate((seat) => { const t = bridge3d.net.host.world.shipOf(seat); return { e: t.e, n: t.n }; }, seats[1].seat);
        return Math.hypot(g.e - h.e, g.n - h.n);
      };
      assert.ok(await gap() < 60, `the host has her ship near where she is (${(await gap()).toFixed(1)} m)`);
      // On-scene coordination (#121 step 5): her ECDIS's search, assigned as OSC to both ships; each has
      // her sub-area, she sweeps hers, and her SITREP is drafted on the VHF.
      await guest.click('[data-layout-btn="ecdis"]');
      await guest.click('#ecdis-panel .ec-mode[data-act="sar"]');
      await guest.waitForSelector('#ecdis-panel [data-out="sarOsc"]:not([hidden])');
      await guest.click('#ecdis-panel [data-act="sarOwn"]');
      await guest.click('#ecdis-panel [data-act="sarAssign"]');
      const subs = (page) => page.evaluate(() => bridge3d.ecdis.state.sar.assigned?.subs.map((s) => [s.id, s.mine]) ?? null);
      await host.waitForFunction(() => bridge3d.ecdis.state.sar.assigned?.subs.length === 2, null, { timeout: T(15000) });
      await guest.waitForFunction(() => bridge3d.ecdis.state.sar.assigned?.subs.length === 2, null, { timeout: T(15000) });
      assert.deepEqual((await subs(host)).map(([id]) => id).sort(), [seats[0].id, seats[1].id].sort());
      assert.deepEqual((await subs(host)).filter(([, m]) => m).map(([id]) => id), [seats[0].id], 'the instructor\'s own');
      assert.deepEqual((await subs(guest)).filter(([, m]) => m).map(([id]) => id), [seats[1].id], 'hers');
      assert.equal(await host.evaluate(() => bridge3d.ecdis.state.sar.assigned.osc), seats[1].id, 'she is the OSC');
      assert.match(await guest.textContent('#ecdis-panel [data-sar="osc"]'), /^\S.* · No\. 1$/);
      await guest.click('#ecdis-panel [data-act="sarMine"]');
      assert.equal(await guest.evaluate(() => bridge3d.ecdis.state.plan.route?.name), 'SAR area 1');
      await shot(guest, 'sar-osc.png');
      await guest.click('#ecdis-panel [data-act="sarSitrep"]');
      await guest.waitForSelector('#vhf:not([hidden])');
      assert.match(await guest.inputValue('#vhf-text'), /^SITREP 1\. Search for .+ Area .+ 2 ships, parallel sweep/);
      await guest.fill('#vhf-text', '');
      await guest.press('#vhf-text', 'Escape');
      await guest.click('[data-layout-btn="bridge"]');
      // Pause and time warp are the host's.
      assert.equal(await guest.isDisabled('#btn-pause'), true);
      await host.click('#btn-pause');
      await guest.waitForFunction(() => bridge3d.session.paused, null, { timeout: T(15000) });
      const t0 = await guest.evaluate(() => bridge3d.session.time);
      await guest.waitForTimeout(800);
      assert.equal(await guest.evaluate(() => bridge3d.session.time), t0, 'her clock stops with the host\'s');
      await host.click('#btn-pause');
      await host.click('#btn-warp');
      await guest.waitForFunction(() => !bridge3d.session.paused && document.querySelector('#btn-warp').textContent === '×2', null, { timeout: T(15000) });
      await shot(guest, 'multiplayer-station.png');
      // Her page reloads: back with the rejoin key kept in the tab, she has her own ship again, as the
      // host has her, and no second one.
      await guest.reload();
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) })
        .catch(async (err) => {
          // What each side had when she did not come back: for a failure seen only on CI.
          const g = await guest.evaluate(() => ({ session: !!bridge3d.session, same: bridge3d.net?.session === bridge3d.session, seat: bridge3d.net?.station?.seat ?? null, synced: bridge3d.net?.station?.clock?.synced ?? null, status: document.querySelector('#status')?.textContent, muster: document.querySelector('#muster')?.open, setup: document.querySelector('#setup')?.open, wait: document.querySelector('#muster-wait')?.textContent })).catch((e) => String(e));
          const h = await host.evaluate(() => ({ seats: bridge3d.net?.seats?.map((x) => [x.seat, x.state, x.peer ?? x.lastPeer]), players: bridge3d.net?.link?.players?.map((p) => p.id) ?? null, status: document.querySelector('#status')?.textContent })).catch((e) => String(e));
          console.log('rejoin: guest', JSON.stringify(g), 'host', JSON.stringify(h));
          throw err;
        });
      assert.equal(await guest.evaluate(() => bridge3d.net.station.seat.seat), seats[1].seat, 'her own seat');
      await host.waitForFunction((seat) => bridge3d.net.seats.find((x) => x.seat === seat)?.state === 'human', seats[1].seat, { timeout: T(20000) });
      assert.equal(await host.evaluate(() => bridge3d.net.seats.length), 2, 'no second ship for her');
      assert.match(await guest.textContent('#ship-name'), /ferry/i);
      assert.ok(await gap() < 60, `back where the host has her (${(await gap()).toFixed(1)} m)`);
      // The chip opens the roster during the run.
      await guest.click('#net-chip');
      await guest.waitForSelector('#muster[open]');
      assert.equal(await guest.isVisible('#muster-wait'), false);
      await guest.click('#muster-close');
      // The station leaves: the host keeps her ship going.
      await guest.click('#net-chip');
      await guest.click('#muster-leave');
      await guest.waitForSelector('#setup[open]');
      assert.equal(await guest.evaluate(() => bridge3d.session.result?.kind), 'ended', 'her run is over, not resumable alone');
      await host.waitForFunction((seat) => bridge3d.net.seats.find((x) => x.seat === seat)?.state === 'bot', seats[1].seat, { timeout: T(20000) });
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  group = 2;
  await step('3D window: a module of it that did not come is asked for again by one reload', async () => {
    await letGo(page);
    // A context of its own with no service worker: the worker would serve sar3d.js from its cache, past the server.
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(T(30000));
    let asked = 0;
    // A dependency of view3d.js, not one the page starts with: its first request fails (503), as on a busy server.
    srv.override('/js/sar3d.js', (body) => (asked++ === 0 ? false : body));
    try {
      const p = await ctx.newPage();
      const said = [];
      p.on('console', (m) => { if (/\[3d\]/.test(m.text())) said.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
      await open(p, `${srv.url}?area=imazu&seed=3&layout=window&fx=lite&mode=training&sound=off&voice=off`);
      await p.waitForFunction(() => globalThis.bridge3d?.view3d?.renders > 0, null, { timeout: T(60000) })
        .catch((e) => { throw new Error(`${e.message}; sar3d.js asked ${asked} times; said: ${said.join(' | ')}`); });
      assert.equal(asked, 2, 'asked once more, by the reload');
      assert.ok(said.some((s) => /^warning: \[3d\] a module of the 3D window did not come: reloading\..*sar3d\.js 503/.test(s)), said.join(' | '));
      assert.ok(!said.some((s) => s.startsWith('error')), said.join(' | '));
    } finally {
      srv.override('/js/sar3d.js', null);
      await ctx.close();
    }
  });

  await step('multiplayer: an Internet exercise in the site\'s open lobbies while it musters, off them once it starts', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    // The site's open lobby list (mrhakan.github.io games/lobbies.js, which netplay loads from
    // /games/) stands in as a stub that logs what it is asked: the real one is on public relays.
    await ctx.route('**/games/lobbies.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `(() => {
      const NP = window.Netplay, log = window.listingLog = [];
      NP.Lobbies = { announce(s, opts) {
        if (s.listing) return s.listing;
        const a = { stop(why) { if (s.listing !== a) return; s.listing = null; log.push(['stop', why]); s.emit('listing', null); } };
        log.push(['announce', s.code, s.state, s.gameOptions && s.gameOptions.area, opts && opts.name]);
        s.listing = a;
        s.on('closed', () => a.stop('left'));
        s.emit('listing', a);
        return a;
      } };
    })();` }));
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Capt%20Demo&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="canakkale"])');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      assert.equal(await host.isVisible('#muster-list'), false, 'not offered in this browser: no stranger can join that');
      // Netplay's local transport stands in for the Internet's (the tests make no third-party
      // requests): the muster offers the list for an Internet exercise.
      await host.evaluate(() => { bridge3d.net.mode = 'auto'; document.querySelector('#muster-close').click(); });
      await host.click('#net-chip');
      await host.waitForSelector('#muster[open] #muster-list');
      assert.equal(await host.isChecked('#muster-list'), false, 'listed only when the instructor says so');
      await host.check('#muster-list');
      await host.waitForFunction(() => globalThis.listingLog?.length === 1 && bridge3d.net.link.listing && !document.querySelector('#muster-list').disabled);
      assert.deepEqual(await host.evaluate(() => listingLog), [['announce', code, 'lobby', 'canakkale', 'Capt Demo']]);
      assert.match(await host.textContent('#status'), /open lobbies until it starts/);
      // Off the list and back on it.
      await host.uncheck('#muster-list');
      await host.waitForFunction(() => !bridge3d.net.link.listing);
      await host.check('#muster-list');
      await host.waitForFunction(() => listingLog.length === 3 && bridge3d.net.link.listing);
      assert.deepEqual((await host.evaluate(() => listingLog)).slice(1), [['stop', 'hidden'], ['announce', code, 'lobby', 'canakkale', 'Capt Demo']]);

      // A trainee comes in the way a listing's join does on the site: its games window on the room.
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?embed=1&room=${code}&play=join&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      assert.equal(await guest.inputValue('select[name="play"]'), 'join');
      assert.equal(await guest.inputValue('input[name="room"]'), code);
      await guest.click('#setup-submit');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      assert.equal(await guest.isVisible('#muster-list'), false, 'a trainee has no listing to give');

      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      assert.deepEqual((await host.evaluate(() => listingLog)).slice(3), [['stop', 'started']], 'off the list once the exercise starts');
      assert.equal(await host.evaluate(() => bridge3d.net.link.listing), null);
      await host.click('#net-chip');
      await host.waitForSelector('#muster[open]');
      assert.equal(await host.isVisible('#muster-list'), false, 'and not offered again under way');
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: a bridge team: a helmsman and an OOW aboard her ship; the master\'s orders, the wheel and the reports go round', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    // A wait that says what it saw when it gives up.
    const until = async (p, fn, arg, what) => {
      try { await p.waitForFunction(fn, arg, { timeout: T(20000) }); }
      catch (err) { throw new Error(`${what}: ${await p.evaluate(() => JSON.stringify({ log: document.querySelector('#bridge-log')?.textContent, standing: document.querySelector('#bridge-standing')?.textContent, status: document.querySelector('#status')?.textContent, helm: bridge3d.session?.own.helm, mode: bridge3d.session?.steering.mode }))}\n${err.message}`); }
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const pages = {};
      for (const [role, q] of [['master', ''], ['helm', '&crew=helm'], ['oow', '&crew=oow']]) {
        const p = pages[role] = watch(await ctx.newPage());
        await open(p, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat${q}&no3d=1&fx=lite`);
        await p.waitForSelector('#setup[open]');
        if (q) assert.equal(await p.inputValue('select[name="crew"]'), role);
        await p.click('#setup-submit');
        await p.waitForSelector('#muster[open]');
        if (role === 'master') await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      }
      const { master, helm, oow } = pages;
      await host.waitForFunction(() => /Helmsman, Officer of the watch/.test(document.querySelector('#muster-roster').textContent), null, { timeout: T(20000) });
      assert.equal(await host.evaluate(() => document.querySelectorAll('#muster-roster tr').length), 2, 'a crew takes no seat');
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      for (const p of [master, helm, oow]) await p.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) });
      // Each role's displays: the master and the helmsman at the windows, the OOW at the radar and the ECDIS too.
      await master.waitForSelector('#bridge-team:not([hidden])');
      assert.equal(await helm.evaluate(() => bridge3d.layout), 'window');
      assert.equal(await helm.isDisabled('[data-layout-btn="radar"]'), true);
      assert.equal(await master.evaluate(() => bridge3d.layout), 'window');
      assert.equal(await master.isDisabled('[data-layout-btn="ecdis"]'), true);
      assert.equal(await oow.isDisabled('[data-layout-btn="radar"]'), false);
      assert.equal(await oow.isVisible('[data-bridge-report]'), true);
      assert.equal(await master.isVisible('[data-bridge-report]'), false);

      // The master orders hand steering, then port 5: words to the helmsman, his own wheel untouched.
      for (const p of [master, helm]) await p.evaluate(() => document.activeElement?.blur());
      // Her wheel is unset (read as 0, `own.helm ?? 0` in js/sim.js) until a crew report sets it: on a slow
      // runner none had come yet, and undefined - 5 asked the helmsman for a wheel of NaN.
      const helmBefore = await master.evaluate(() => bridge3d.session.own.helm ?? 0);
      await master.keyboard.press('h');
      await until(helm, () => /Order: Hand steering/.test(document.querySelector('#bridge-standing').textContent), null, 'the helmsman has the order');
      await helm.keyboard.press('h');
      await until(master, () => /Hand steering on/.test(document.querySelector('#bridge-log').textContent) && bridge3d.session.steering.mode === 'hand', null, 'the master hears it done');
      await master.keyboard.press('a');
      await until(helm, () => /Order: Port 5/.test(document.querySelector('#bridge-standing').textContent), null, 'the helmsman has port 5');
      // (+ 0: a wheel put back amidships from port is at −0.)
      assert.equal(await master.evaluate(() => (bridge3d.session.own.helm ?? 0) + 0), helmBefore + 0, 'the master\'s key moves no wheel');
      // The helmsman puts the wheel over: her ship, run on the master's station, answers; he reports it.
      const want = Math.max(-35, Math.round(helmBefore) - 5);
      // As her wheel does (js/main.js crewGate): her order stands over the master's reports until he has it;
      // without that a report landing before her next frame put his wheel back on hers and the order was lost.
      // His page then draws no frame for 2.5 s, as on a slow runner: the master's reports that come in the
      // meantime must not take his wheel back before his frame sends it (js/net/session.js wheelMoved).
      await helm.evaluate((v) => new Promise((res) => {
        const raf = window.requestAnimationFrame.bind(window), until = performance.now() + 2500;
        window.requestAnimationFrame = (f) => (performance.now() < until ? setTimeout(() => raf(f), until - performance.now()) : raf(f));
        setTimeout(() => { bridge3d.net.station.holdWheel(); bridge3d.session.setHelm(v); res(); }, 100);
      }), want);
      await until(master, (v) => bridge3d.session.own.helm === v, want, 'her wheel on the master\'s station');
      if (want === -5) await until(master, () => /Wheel port 5/.test(document.querySelector('#bridge-log').textContent), null, 'his report');
      // The engines are the master's: the helmsman's key is refused.
      const tg = await master.evaluate(() => bridge3d.session.own.telegraph);
      await helm.keyboard.press('w');
      assert.match(await helm.textContent('#status'), /engines are the master's/);
      await master.waitForTimeout(500);
      assert.equal(await master.evaluate(() => bridge3d.session.own.telegraph), tg);
      // The OOW reports; the master hears it, and so does the helmsman.
      await oow.fill('#bridge-say input[name="say"]', 'Vessel fine on the port bow, closing');
      await oow.click('#bridge-say button[type="submit"]');
      await until(master, () => /Officer of the watch Vessel fine on the port bow/.test(document.querySelector('#bridge-log').textContent), null, 'the OOW\'s report');
      await until(helm, () => /Vessel fine on the port bow/.test(document.querySelector('#bridge-log').textContent), null, 'heard by the helmsman');
      // The crew's bridges are where her master's is.
      const at = await master.evaluate(() => [bridge3d.session.own.e, bridge3d.session.own.n]);
      const gap = await oow.evaluate(([e, n]) => Math.hypot(bridge3d.session.own.e - e, bridge3d.session.own.n - n), at);
      assert.ok(gap < 60, `the OOW's bridge is aboard her (${gap.toFixed(1)} m)`);
      await shot(helm, 'crew-helm.png');
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: in the muster a trainee changes her ship, then goes aboard another as her helmsman; the instructor changes the conditions', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    const roster = (p, re) => p.waitForFunction((src) => new RegExp(src).test(document.querySelector('#muster-roster').textContent), re.source, { timeout: T(20000) });
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const pages = [];
      for (const name of ['Sea%20Cat', 'Gull']) {
        const p = watch(await ctx.newPage());
        pages.push(p);
        await open(p, `${srv.url}?play=join&room=${code}&net=local&name=${name}&no3d=1&fx=lite`);
        await p.waitForSelector('#setup[open]');
        await p.click('#setup-submit');
        await p.waitForSelector('#muster[open]');
        await p.waitForSelector('#muster-place-box:not([hidden])');
      }
      const [cat, gull] = pages;
      await roster(host, /GULL/);
      // Her own ship, another type and name: the instructor's roster has it.
      await gull.selectOption('#muster-ship', 'tanker');
      await gull.fill('#muster-name', 'Gull Two');
      await gull.click('#muster-apply');
      await roster(host, /GULL TWO.*Suezmax tanker/);
      await gull.waitForFunction(() => /Your ship: GULL TWO/.test(document.querySelector('#status').textContent), null, { timeout: T(20000) });
      // Aboard Sea Cat as her helmsman: her own seat goes, Sea Cat has a helmsman.
      const helmAt = await gull.evaluate(() => [...document.querySelectorAll('#muster-place option')].find((o) => /Helmsman aboard SEA CAT/.test(o.textContent))?.value);
      assert.ok(helmAt, 'a helmsman\'s place aboard Sea Cat is offered');
      await gull.selectOption('#muster-place', helmAt);
      assert.equal(await gull.isVisible('#muster-ship'), false, 'no ship of her own to choose as crew');
      await gull.click('#muster-apply');
      await roster(host, /SEA CAT[^]*Helmsman/);
      await host.waitForFunction(() => !/GULL TWO/.test(document.querySelector('#muster-roster').textContent), null, { timeout: T(20000) });
      await gull.waitForFunction(() => /You are the helmsman aboard SEA CAT/.test(document.querySelector('#status').textContent), null, { timeout: T(20000) });
      // The instructor's conditions: every station has them in its brief.
      await host.selectOption('#muster-conds [data-cond="density"]', 'heavy');
      await host.selectOption('#muster-conds [data-cond="daylight"]', 'night');
      for (const p of [cat, gull]) await p.waitForFunction(() => /heavy traffic.*night/.test(document.querySelector('#muster-brief').textContent), null, { timeout: T(20000) });
      await shot(gull, 'muster-place.png');
      // Started: the places and the conditions as the muster left them.
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      for (const p of [cat, gull]) await p.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session, null, { timeout: T(30000) });
      assert.equal(await gull.evaluate(() => bridge3d.net.station.crew), 'helm');
      assert.equal(await cat.evaluate(() => document.documentElement.dataset.daylight), 'night');
      assert.equal(await gull.isVisible('#muster-place-box'), false);
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: the muster arranged live: ready marks, a word in the muster, the instructor moves a trainee, locks the places and sends one out', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    const has = (p, sel, re) => p.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(s).textContent), [sel, re.source], { timeout: T(20000) });
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const pages = [];
      for (const name of ['Sea%20Cat', 'Gull']) {
        const p = watch(await ctx.newPage());
        pages.push(p);
        await open(p, `${srv.url}?play=join&room=${code}&net=local&name=${name}&no3d=1&fx=lite`);
        await p.waitForSelector('#setup[open]');
        await p.click('#setup-submit');
        await p.waitForSelector('#muster[open]');
        await p.waitForSelector('#muster-ready:not([hidden])');
      }
      const [cat, gull] = pages;
      await has(host, '#muster-roster', /GULL/);
      // Ready: Sea Cat marks herself; the instructor's Start says how many are not.
      await has(host, '#muster-start', /^Start exercise \(2 not ready\)$/);
      await cat.click('#muster-ready');
      await has(host, '#muster-start', /^Start exercise \(1 not ready\)$/);
      assert.match(await host.textContent('#muster-roster'), /SEA CAT[^]*ready[^]*GULL[^]*not yet/);
      await has(cat, '#muster-ready', /take it back/);
      assert.equal(await cat.getAttribute('#muster-ready', 'aria-pressed'), 'true');
      // A word in the muster: shown as text everywhere, under the station's name; never as markup.
      await gull.fill('#muster-say', 'Gull aboard. <b>Ready</b> in two minutes.');
      await gull.press('#muster-say', 'Enter');
      await host.fill('#muster-say', 'Start at ten past.');
      await host.click('#muster-say-send');
      for (const p of [host, cat, gull]) await has(p, '#muster-lines', /GULL: Gull aboard\. <b>Ready<\/b> in two minutes\.[^]*Instructor: Start at ten past\./);
      assert.equal(await cat.$$eval('#muster-lines b', (els) => els.length), 0, 'a line is text, not markup');
      assert.equal(await gull.inputValue('#muster-say'), '');
      // Locked: a trainee's place stays; her muster says so.
      await host.check('#muster-lock');
      await gull.waitForSelector('#muster-locked:not([hidden])');
      assert.equal(await gull.isDisabled('#muster-apply'), true);
      await cat.waitForSelector('#muster-locked:not([hidden])');
      await cat.evaluate(() => { document.querySelector('#muster-lines').scrollTop = 1e6; document.querySelector('#muster .muster-body').scrollTop = 1e6; });
      await shot(cat, 'muster-live-trainee.png');
      // The instructor's hand on Gull's row: the screenshots, by day and by night.
      const gullSeat = await host.evaluate(() => bridge3d.net.seats.find((s) => s.name === 'GULL').seat);
      await host.click(`#muster-roster [data-arrange="${gullSeat}"]`);
      await host.waitForSelector('#muster-hand:not([hidden])');
      await host.evaluate(() => { document.querySelector('#muster-lines').scrollTop = 1e6; document.querySelector('#muster .roster-wrap').scrollIntoView({ block: 'start' }); });
      await shot(host, 'muster-live-day.png');
      await host.evaluate(() => { document.documentElement.dataset.daylight = 'night'; });
      await shot(host, 'muster-live-night.png');
      await host.evaluate(() => { document.documentElement.dataset.daylight = 'day'; });
      await host.click('#muster-hand-done');
      // Moved for her (her ship renamed, though the places are locked): she is told, and loses her mark.
      const catSeat = await host.evaluate(() => bridge3d.net.seats.find((s) => s.name === 'SEA CAT').seat);
      await host.click(`#muster-roster [data-arrange="${catSeat}"]`);
      await host.fill('#muster-hand-name', 'Cat Two');
      await host.click('#muster-hand-move');
      await has(host, '#muster-roster', /CAT TWO/);
      await has(cat, '#status', /The instructor has made you master of CAT TWO/);
      await has(host, '#muster-start', /^Start exercise \(2 not ready\)$/);
      await has(cat, '#muster-ready', /^I am ready$/);
      // Sent out: told why, back to her set-up; on the instructor's list until he lets her back.
      await host.click(`#muster-roster [data-arrange="${gullSeat}"]`);
      await host.click('#muster-hand-out');
      await gull.waitForSelector('#setup[open]');
      await has(gull, '#status', /The instructor has taken you out of this exercise/);
      await host.waitForFunction(() => !/GULL/.test(document.querySelector('#muster-roster').textContent), null, { timeout: T(20000) });
      await has(host, '#muster-sent-out', /Sent out: GULL/);
      await has(host, '#muster-start', /^Start exercise \(1 not ready\)$/);
      await host.click('#muster-sent-out [data-let-back]');
      await host.waitForSelector('#muster-sent-out[hidden]', { state: 'attached' });
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: the instructor station: each ship\'s card, a weather inject, a man overboard, VHF both ways, End exercise and each ship\'s debrief', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      assert.equal(await guest.isVisible('[data-layout-btn="instructor"]'), false, 'the instructor station is the host\'s');
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) });
      const seat = await guest.evaluate(() => bridge3d.net.station.seat.seat);
      const card = `#ov-cards [data-seat="${seat}"]`;
      // She lies stopped for the card's checks: left to sail on with a jammed rudder, a man overboard and a wandering
      // gyro, her run could end (aground) just as the instructor clears her faults, and Clear rightly goes dead
      // (seen twice on CI, 12-19, with GYRO on her card).
      await guest.evaluate(() => { bridge3d.session.setTelegraph(0); bridge3d.session.own.speed = 0; });
      // Her card's Clear, once it can be pressed. If it never can (seen once on CI, 12-19, with GYRO on her card),
      // say what the instructor's station had for her: the run, her state and her faults.
      const clearable = (what) => host.waitForFunction((c) => !document.querySelector(`${c} [data-fault-clear]`)?.disabled, card, { timeout: T(15000) })
        .catch(async (err) => {
          const seen = await host.evaluate((n) => {
            const h = bridge3d.net?.host, c = h?.cards().find((x) => x.seat === n);
            return JSON.stringify({ phase: h?.phase, ended: h?.ended, state: c?.state, over: c?.over, faults: c?.faults });
          }, seat).catch((e) => e.message);
          throw new Error(`${err.message.split('\n')[0]}; Clear stayed disabled after ${what}: ${seen}`);
        });
      // Clear pressed; should it go dead before the press lands, say why (her run's result on her own bridge). On a slow
      // runner Playwright may not have its own press confirmed, try again and wait for a button that has done its work and
      // gone dead (#197, and once on #193): her faults gone and her run going on, the press landed.
      const clear = async (what) => {
        await clearable(what);
        await host.click(`${card} [data-fault-clear]`, { timeout: T(15000) }).catch(async (err) => {
          const why = await guest.evaluate(() => ({ result: bridge3d.session.result, faults: bridge3d.session.faults.active })).catch((e) => e.message);
          if (why.result === null && why.faults?.length === 0) return;
          throw new Error(`${err.message.split('\n')[0]}; Clear went dead after ${what}: ${JSON.stringify(why)}`);
        });
      };

      // Key 5: the overview and every ship's card.
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press('5');
      await host.waitForSelector('#instructor-panel:not([hidden])');
      assert.equal(await host.evaluate(() => bridge3d.layout), 'instructor');
      await host.waitForFunction(() => document.querySelectorAll('#ov-cards .ov-card').length === 2 && bridge3d.overview?.drawn > 3, null, { timeout: T(20000) });
      assert.match(await host.textContent(card), /SEA CAT/);
      await host.waitForFunction((sel) => /\d{3}°/.test(document.querySelector(`${sel} [data-k="hdg"]`).textContent), card, { timeout: T(20000) });
      // No voyage here: no line for her passage made.
      assert.equal(await host.$$eval(`${card} [data-k="made"]`, (e) => e.length), 0);
      assert.doesNotMatch(await host.textContent(card), /Passage/);
      const map = await canvasStats(host, '#overview');
      assert.ok(map.colours > 4, `overview colours ${map.colours}`);

      // The weather changes for every ship.
      await host.selectOption('#ov-weather select[name="visibility"]', 'fog');
      await host.click('#ov-weather button[type="submit"]');
      await guest.waitForFunction(() => bridge3d.session.options.visibility === 'fog', null, { timeout: T(15000) });
      assert.equal(await host.evaluate(() => bridge3d.session.options.visibility), 'fog');

      // A short blast on her whistle: heard on the instructor's bridge, from her ship, and in his debrief.
      await guest.click('#btn-short');
      await host.waitForFunction(() => bridge3d.session.fog.heard.some((h) => h.pattern === 'S' && h.whistle), null, { timeout: T(15000) });
      assert.ok(await host.evaluate(() => bridge3d.session.record.events.some((e) => /^Whistle heard from SEA CAT: one short blast/.test(e.text))));

      // A man overboard from her ship: her bridge has the alarm.
      await host.click(`${card} [data-mob][data-side="1"]`);
      await guest.waitForFunction(() => bridge3d.session.mob.state !== 'idle', null, { timeout: T(15000) });

      // A fault on her: her steering gear, on her card once her report says so; then cleared.
      await host.selectOption(`${card} [data-fault-pick]`, 'jam');
      await host.click(`${card} [data-fault]`);
      await guest.waitForFunction(() => bridge3d.session.faults.active.includes('jam'), null, { timeout: T(15000) });
      await host.waitForFunction((c) => document.querySelector(`${c} [data-k="faults"]`)?.textContent === 'JAM', card, { timeout: T(15000) });
      await clear('jam');
      await guest.waitForFunction(() => bridge3d.session.faults.active.length === 0, null, { timeout: T(15000) });
      // A wandering gyro: no alarm on her bridge, but her card says so (from her report's flag).
      await host.selectOption(`${card} [data-fault-pick]`, 'gyro');
      await host.click(`${card} [data-fault]`);
      await guest.waitForFunction(() => bridge3d.session.faults.active.includes('gyro'), null, { timeout: T(15000) });
      await host.waitForFunction((c) => document.querySelector(`${c} [data-k="faults"]`)?.textContent === 'GYRO', card, { timeout: T(15000) });
      await clear('gyro');
      await guest.waitForFunction(() => bridge3d.session.faults.active.length === 0, null, { timeout: T(15000) });

      // Her pilot boat, sent by the instructor: it calls her, and her bridge's ladder panel shows what it asks.
      await host.selectOption(`${card} [data-pilot-pick]`, 'call');
      await host.click(`${card} [data-pilot]`);
      await guest.waitForFunction(() => bridge3d.session.pilot.state === 'coming' && !document.querySelector('#ladder').hidden, null, { timeout: T(15000) })
        .catch(async (e) => { throw new Error(`${e.message}; pilot: ${await guest.evaluate(() => bridge3d.session.pilot.state)}`); });
      await host.selectOption(`${card} [data-pilot-pick]`, 'recall');
      await host.click(`${card} [data-pilot]`);
      await guest.waitForFunction(() => bridge3d.session.pilot.state === 'recalled' && document.querySelector('#ladder').hidden, null, { timeout: T(15000) });

      // A target ship: where the instructor clicks on the overview (a spot in water clear of the ships),
      // on his course and speed, and then in her traffic.
      await host.selectOption('#ov-target select[name="type"]', 'coaster');
      // Restricted in her ability to manoeuvre: her signals, and 5 kn at the most.
      await host.selectOption('#ov-target select[name="status"]', 'ram');
      assert.equal(await host.getAttribute('#ov-target input[name="kn"]', 'max'), '5');
      await host.fill('#ov-target input[name="course"]', '90');
      await host.fill('#ov-target input[name="kn"]', '4');
      await host.click('#ov-target button[type="submit"]');
      assert.equal(await host.getAttribute('#overview', 'data-placing'), '1');
      const spot = await host.evaluate(() => {
        const net = bridge3d.net, ov = bridge3d.overview, c = document.querySelector('#overview');
        const ships = net.host.world.traffic.ships, cards = net.host.cards();
        for (let y = 20; y < c.clientHeight - 20; y += 15) {
          for (let x = 20; x < c.clientWidth - 20; x += 15) {
            const p = ov.toWorld(x, y);
            if (net.area.scenario.isLand(p.e, p.n) || ships.some((s) => Math.hypot(s.e - p.e, s.n - p.n) < 600)
              || cards.some((c) => Math.hypot(c.e - p.e, c.n - p.n) < 1100)) continue;
            if ((net.area.scenario.seabedAt ?? net.area.scenario.heightAt).call(net.area.scenario, p.e, p.n) < -20) return { x, y };
          }
        }
        return null;
      });
      assert.ok(spot, 'water on the overview');
      await host.click('#overview', { position: spot });
      await host.waitForFunction(() => bridge3d.net.host.targets().length === 1, null, { timeout: T(5000) });
      const target = await host.evaluate(() => bridge3d.net.host.targets()[0]);
      assert.deepEqual([target.course, target.kn, target.type, target.status], [90, 4, 'coaster', 'ram']);
      assert.match(await host.textContent('#ov-targets'), new RegExp(`${target.name}[\\s\\S]*Restricted \\(RAM\\)[\\s\\S]*090° 4\\.0 kn`));
      await guest.waitForFunction((name) => bridge3d.session.traffic.ships.some((s) => (s.spec?.name?.toUpperCase() === name || s.ais?.name === name) && s.status === 'ram'), target.name, { timeout: T(15000) });

      // A drifting life raft from the spawn list: put in the sea by a click, in her sea with the next snapshot.
      await host.selectOption('#ov-object select[name="kind"]', 'raft');
      await host.click('#ov-object button[type="submit"]');
      assert.equal(await host.getAttribute('#overview', 'data-placing'), '1');
      // Clear of every ship as the host wants it (js/flotsam.js: 150 m and half her length), with room for
      // a busy runner's minute of her run: next to the target just placed, it had sailed onto the raft's spot.
      const spot2 = await host.evaluate((s0) => {
        const net = bridge3d.net, ov = bridge3d.overview, a = ov.toWorld(s0.x, s0.y), c = document.querySelector('#overview');
        // Every ship the overview draws: the traffic, the targets and the trainees' ships.
        const ships = [...(bridge3d.session?.traffic?.ships ?? []).map((s) => ({ e: s.e, n: s.n, L: s.spec?.L })), ...net.host.targets(), ...net.host.cards().filter((c) => Number.isFinite(c.e))];
        for (let r = 60; r < 400; r += 30) {
          for (let k = 0; k < 16; k++) {
            const x = s0.x + r * Math.cos(k * Math.PI / 8), y = s0.y + r * Math.sin(k * Math.PI / 8);
            if (x < 20 || y < 20 || x > c.clientWidth - 20 || y > c.clientHeight - 20) continue;
            const p = ov.toWorld(x, y);
            if (net.area.scenario.isLand(p.e, p.n) || Math.hypot(p.e - a.e, p.n - a.n) < 600) continue;
            if (ships.some((s) => Math.hypot(s.e - p.e, s.n - p.n) < 600 + (s.L ?? 0) / 2)) continue;
            // The debris field goes in at the same spot: its pieces spread 120 m round it, all of them on water.
            if (Array.from({ length: 16 }, (_, j) => j * Math.PI / 8).some((b) => net.area.scenario.isLand(p.e + 150 * Math.sin(b), p.n + 150 * Math.cos(b)))) continue;
            return { x: Math.round(x), y: Math.round(y) };
          }
        }
        return null;
      }, spot);
      assert.ok(spot2, 'water for the raft');
      await host.click('#overview', { position: spot2 });
      await host.waitForFunction(() => bridge3d.net.host.objects().length === 1, null, { timeout: T(5000) }).catch(async (e) => {
        const saw = await host.evaluate(() => ({ status: document.querySelector('#status').textContent, placing: document.querySelector('#overview').dataset.placing, objects: bridge3d.net.host.objects().length }));
        throw new Error(`${e.message}; the raft at ${JSON.stringify(spot2)}: ${JSON.stringify(saw)}`);
      });
      assert.match(await host.textContent('#ov-objects'), /Life raft[\s\S]*NM from you/);
      // From the host's snapshots, which a busy runner can hold back a while: what she had, if it never came.
      await guest.waitForFunction(() => bridge3d.session.flotsam?.length === 1 && bridge3d.session.flotsam[0].kind === 'raft', null, { timeout: T(30000) })
        .catch(async (err) => { throw new Error(`the raft on the guest: ${await guest.evaluate(() => JSON.stringify({ flotsam: bridge3d.session?.flotsam, t: bridge3d.session?.time, synced: bridge3d.net?.station.clock?.synced }))}\n${err.message}`); });
      await host.click('#ov-objects [data-obj="remove"]');
      await guest.waitForFunction(() => bridge3d.session.flotsam?.length === 0, null, { timeout: T(15000) });
      // A debris field there: its pieces of wreckage drift on her bridge too; then out of the sea.
      await host.selectOption('#ov-object select[name="kind"]', 'debris');
      await host.click('#ov-object button[type="submit"]');
      await host.click('#overview', { position: spot2 });
      await host.waitForFunction(() => bridge3d.net.host.objects().length >= 2, null, { timeout: T(5000) })
        .catch(async (e) => { throw new Error(`${e.message}; status: ${await host.textContent('#status')}`); });
      assert.match(await host.textContent('#status'), /^\d pieces of wreckage are in the sea/);
      await guest.waitForFunction(() => bridge3d.session.flotsam?.length >= 2 && bridge3d.session.flotsam.every((o) => o.kind === 'wreckage'), null, { timeout: T(15000) });
      await host.evaluate(() => { for (const o of bridge3d.net.host.objects()) bridge3d.net.host.object('remove', o.id); });
      await guest.waitForFunction(() => bridge3d.session.flotsam?.length === 0, null, { timeout: T(15000) });
      // A life raft with its SART on: on her bridge too (its twelve dots on her radar: tests/radar.test.mjs).
      assert.ok(await host.evaluate(() => [...document.querySelectorAll('#ov-object select[name="kind"] option')].some((o) => o.value === 'sart')));
      await host.evaluate((p) => { const a = bridge3d.overview.toWorld(p.x, p.y); return bridge3d.net.host.object('add', { kind: 'sart', e: a.e, n: a.n }); }, spot2);
      await guest.waitForFunction(() => bridge3d.session.flotsam?.some((o) => o.kind === 'sart'), null, { timeout: T(15000) });
      await host.evaluate(() => { for (const o of bridge3d.net.host.objects()) bridge3d.net.host.object('remove', o.id); });
      // One with an AIS-SART: on her bridge too (on her AIS once it reports: tests/ais-sart.test.mjs).
      assert.ok(await host.evaluate(() => [...document.querySelectorAll('#ov-object select[name="kind"] option')].some((o) => o.value === 'aissart')));
      await host.evaluate((p) => { const a = bridge3d.overview.toWorld(p.x, p.y); return bridge3d.net.host.object('add', { kind: 'aissart', e: a.e, n: a.n }); }, spot2);
      await guest.waitForFunction(() => bridge3d.session.flotsam?.some((o) => o.kind === 'aissart'), null, { timeout: T(15000) });
      await host.evaluate(() => { for (const o of bridge3d.net.host.objects()) bridge3d.net.host.object('remove', o.id); });
      // A wreck with its emergency wreck marking buoy, from the list: both on her bridge, fixed.
      await host.selectOption('#ov-object select[name="kind"]', 'marked');
      await host.click('#ov-object button[type="submit"]');
      await host.click('#overview', { position: spot2 });
      await host.waitForFunction(() => bridge3d.net.host.objects().length === 2, null, { timeout: T(5000) })
        .catch(async (e) => { throw new Error(`${e.message}; status: ${await host.textContent('#status')}`); });
      assert.match(await host.textContent('#status'), /^The wreck is on the bottom, 6 m of water over it/);
      await guest.waitForFunction(() => ['wreck', 'ewmb'].every((k) => bridge3d.session.flotsam?.some((o) => o.kind === k)), null, { timeout: T(15000) });
      // An oil slick, from the same list.
      await host.selectOption('#ov-object select[name="kind"]', 'oil');
      await host.click('#ov-object button[type="submit"]');
      await host.click('#overview', { position: spot });
      await host.waitForFunction(() => bridge3d.net.host.objects().length === 3, null, { timeout: T(5000) })
        .catch(async (e) => { throw new Error(`${e.message}; status: ${await host.textContent('#status')}`); });
      await guest.waitForFunction(() => bridge3d.session.flotsam?.some((o) => o.kind === 'oil'), null, { timeout: T(15000) });
      // A squall, from the same list (its weather on a bridge in it: tests/flotsam.test.mjs).
      await host.selectOption('#ov-object select[name="kind"]', 'squall');
      await host.click('#ov-object button[type="submit"]');
      await host.click('#overview', { position: spot });
      await host.waitForFunction(() => bridge3d.net.host.objects().length === 4, null, { timeout: T(5000) })
        .catch(async (e) => { throw new Error(`${e.message}; status: ${await host.textContent('#status')}`); });
      assert.match(await host.textContent('#status'), /^The squall is out: the wind moves it/);
      await guest.waitForFunction(() => bridge3d.session.flotsam?.some((o) => o.kind === 'squall'), null, { timeout: T(15000) });
      await host.evaluate(() => { for (const o of bridge3d.net.host.objects()) bridge3d.net.host.object('remove', o.id); });
      // A fishing fleet: trawlers, trawling and fishing, in her traffic.
      const before = await host.evaluate(() => bridge3d.net.host.targets().length);
      await host.fill('#ov-target input[name="course"]', '200');
      await host.click('#ov-fleet');
      assert.equal(await host.getAttribute('#overview', 'data-placing'), '1');
      await host.click('#overview', { position: spot2 });
      await host.waitForFunction((b) => bridge3d.net.host.targets().length > b, before, { timeout: T(5000) })
        .catch(async (e) => { throw new Error(`${e.message}; status: ${await host.textContent('#status')}`); });
      assert.match(await host.textContent('#status'), /^A fishing fleet of \d is in the exercise, 200°/);
      const fleet = await host.evaluate((b) => bridge3d.net.host.targets().slice(b).map((t) => [t.type, t.status]), before);
      assert.ok(fleet.every(([t, s]) => t === 'trawler' && (s === 'trawling' || s === 'fishing')), JSON.stringify(fleet));
      await guest.waitForFunction(() => bridge3d.session.traffic.ships.some((s) => s.status === 'trawling'), null, { timeout: T(15000) });

      // VHF: her call with an SMCP phrase, heard by the instructor; his, heard by her.
      await guest.click('#btn-vhf');
      await guest.selectOption('#vhf-phrase', 'What are your intentions? Over.');
      assert.equal(await guest.inputValue('#vhf-text'), 'What are your intentions? Over.');
      await guest.click('#vhf-send');
      await host.waitForFunction(() => /SEA CAT\s+What are your intentions\? Over\./.test(document.querySelector('#vhf-log').textContent), null, { timeout: T(15000) });
      assert.equal((await host.textContent('#vhf-unread')).trim(), '1', 'unread while the instructor\'s VHF is closed');
      await host.click('#btn-vhf');
      await host.fill('#vhf-text', 'Sea Cat, keep clear of the fairway. Over.');
      await host.press('#vhf-text', 'Enter');
      await guest.waitForFunction(() => /INSTRUCTOR\s+Sea Cat, keep clear/.test(document.querySelector('#vhf-log').textContent), null, { timeout: T(15000) });

      // End exercise: her run is over and her debrief comes to the instructor's table.
      host.once('dialog', (d) => d.accept());
      await host.click('#ov-end');
      await guest.waitForFunction(() => bridge3d.session.result?.kind === 'ended', null, { timeout: T(15000) });
      await host.waitForFunction((s) => document.querySelector(`#ov-debrief tr[data-seat="${s}"]`)?.dataset.done === '1', seat, { timeout: T(20000) });
      const row = await host.textContent(`#ov-debrief tr[data-seat="${seat}"]`);
      assert.match(row, /SEA CAT/);
      assert.match(row, /Ended/);
      assert.equal(await host.isVisible('#result[open]'), false, 'the instructor\'s own debrief waits for Debrief');
      assert.ok(await guest.evaluate(() => bridge3d.session.record.events.some((e) => e.text === 'VHF, INSTRUCTOR: Sea Cat, keep clear of the fairway. Over.')), 'the call in her debrief');
      await shot(host, 'multiplayer-instructor.png');
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: the instructor moves a trainee\'s ship, and puts her back at a start after a collision', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/GLTFLoader/.test(m.text())) errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) });
      const seat = await guest.evaluate(() => bridge3d.net.station.seat.seat);
      const card = `#ov-cards [data-seat="${seat}"]`;
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press('5');
      await host.waitForFunction(() => document.querySelectorAll('#ov-cards .ov-card').length === 2 && bridge3d.overview?.drawn > 3, null, { timeout: T(20000) });

      // Move: her card's button, then a click on the overview; her station has her there, on the autopilot.
      await host.waitForFunction((c) => !document.querySelector(`${c} [data-move]`).disabled, card, { timeout: T(15000) });
      await host.click(`${card} [data-move]`);
      assert.match(await host.textContent('#status'), /Click the overview where SEA CAT should be/i);
      // (The overview follows the ships: a spot picked may be land or near a ship by the click; then she
      // is still being placed, and another is picked.)
      const pick = () => {
        const net = bridge3d.net, ov = bridge3d.overview, c = document.querySelector('#overview');
        const ships = net.host.world.traffic.ships, cards = net.host.cards();
        for (let y = 20; y < c.clientHeight - 20; y += 15) {
          for (let x = 20; x < c.clientWidth - 20; x += 15) {
            const p = ov.toWorld(x, y);
            if (net.area.scenario.isLand(p.e, p.n) || ships.some((s) => Math.hypot(s.e - p.e, s.n - p.n) < 600)
              || cards.some((c) => Math.hypot(c.e - p.e, c.n - p.n) < 1500)) continue;
            if ((net.area.scenario.seabedAt ?? net.area.scenario.heightAt).call(net.area.scenario, p.e, p.n) < -25) return { x, y, ...p };
          }
        }
        return null;
      };
      let spot = null;
      for (let i = 0; i < 4 && (await host.getAttribute('#overview', 'data-placing')) === '1'; i++) {
        spot = await host.evaluate(pick);
        assert.ok(spot, 'water on the overview');
        const before = await host.textContent('#status');
        await host.click('#overview', { position: { x: spot.x, y: spot.y } });
        // Placed, or refused (its why in the status).
        await host.waitForFunction((b) => document.querySelector('#overview').dataset.placing === '0' || document.querySelector('#status').textContent !== b, before, { timeout: T(5000) });
      }
      assert.equal(await host.getAttribute('#overview', 'data-placing'), '0', await host.textContent('#status'));
      // Within 200 m of the spot, and of what she has run since on her autopilot: on a slow runner the
      // check can come a minute after the move (CI saw her 424 m on, the move itself right).
      await guest.waitForFunction((p) => {
        const s = bridge3d.session, ev = s.record.events.findLast((e) => /Moved by the instructor/.test(e.text));
        return ev && Math.hypot(s.own.e - p.e, s.own.n - p.n) < 200 + Math.max(0, s.time - ev.t) * Math.max(s.own.speed, 0.5) * 1.3;
      }, spot, { timeout: T(15000) }).catch(async (e) => {
        const seen = await guest.evaluate(() => ({ e: bridge3d.session.own.e, n: bridge3d.session.own.n, speed: bridge3d.session.own.speed, time: bridge3d.session.time, moved: bridge3d.session.record.events.findLast((e) => /Moved by the instructor/.test(e.text))?.t ?? null, status: document.querySelector('#status')?.textContent }));
        throw new Error(`${e.message}\nspot ${JSON.stringify(spot)}\nguest ${JSON.stringify(seen)}\nhost ${await host.textContent('#status')}`);
      });
      assert.notEqual(await guest.evaluate(() => bridge3d.session.steering.mode), 'hand', 'on the autopilot');
      assert.ok(await guest.evaluate(() => bridge3d.session.record.events.some((e) => /Moved by the instructor/.test(e.text))));

      // Without the 3D window, no view from her bridge: said so.
      await host.click(`${card} [data-pov]`);
      assert.match(await host.textContent('#status'), /3D window is off/);
      assert.equal(await host.evaluate(() => bridge3d.layout), 'instructor');

      // A collision ends her run; Respawn puts her back at a start, and her run goes on.
      await guest.evaluate(() => bridge3d.session.strike(bridge3d.session.traffic.ships[0].id, 'Test: in collision.'));
      await host.waitForFunction((s) => bridge3d.net.host.seats.get(s).state === 'out' && bridge3d.net.host.cards().find((c) => c.seat === s).over, seat, { timeout: T(20000) });
      await host.waitForFunction((c) => document.querySelector(`${c} [data-move]`).disabled && !document.querySelector(`${c} [data-respawn]`).disabled, card, { timeout: T(5000) });
      await host.waitForFunction((s) => document.querySelector(`#ov-debrief tr[data-seat="${s}"]`)?.dataset.done === '1', seat, { timeout: T(20000) });
      await host.click(`${card} [data-respawn]`);
      await guest.waitForFunction(() => bridge3d.session.result === null && bridge3d.phase === 'run', null, { timeout: T(15000) });
      assert.equal(await guest.isVisible('#result[open]'), false, 'her debrief put away');
      assert.match(await guest.textContent('#status'), /back at a start/);
      await host.waitForFunction((s) => bridge3d.net.host.seats.get(s).state === 'human', seat, { timeout: T(5000) });
      await guest.click('#telegraph [data-order="3"]');
      await host.waitForFunction((s) => (bridge3d.net.host.world.shipOf(s)?.speed ?? 0) > 0.3, seat, { timeout: T(30000) });
      await shot(host, 'itools-respawn.png');
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: a trainee\'s tug passes her line to the instructor\'s ship; both see it on the tugs panel, and she lets go', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/GLTFLoader/.test(m.text())) errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Kuvvet&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.selectOption('select[name="ship"]', 'tug');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(30000) });
      await guest.evaluate(() => document.activeElement?.blur());
      await guest.keyboard.press('i');
      await guest.waitForSelector('#tow-block:not([hidden])');
      assert.equal((await guest.textContent('#tow-state')).trim(), 'Not fast');
      assert.equal(await guest.isDisabled('#tow-go'), true);
      assert.equal(await guest.isVisible('#tug-none'), false);
      // Far from her: said so.
      await guest.click('#tow-fast');
      await guest.waitForFunction(() => /No ship's fairlead within 80 m/.test(document.querySelector('#status').textContent), null, { timeout: T(15000) });
      // Off the instructor's bow, both stopped (put there on both stations, as if she had steamed there):
      // under a loaded runner a tug at speed with her engine stopped loses the match before the host hears her.
      const seat = await guest.evaluate(() => bridge3d.net.station.seat.seat);
      for (const p of [host, guest]) await p.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.own.drift = [0, 0]; });
      const place = async () => {
        const pose = await host.evaluate(() => {
          const o = bridge3d.session.own, h = o.heading * Math.PI / 180, d = 0.45 * o.spec.L + 45 + 0.1 * 32;
          return { e: o.e + Math.sin(h) * d, n: o.n + Math.cos(h) * d, heading: o.heading, speed: o.speed, drift: [...o.drift] };
        });
        await guest.evaluate((p) => Object.assign(bridge3d.session.own, p, { rot: 0 }), pose);
        await host.evaluate(([s, p]) => { const w = bridge3d.net.host.world.shipOf(s); Object.assign(w, p, { drift: [...p.drift] }); if (w.net?.fix) Object.assign(w.net.fix, { e: p.e, n: p.n }); }, [seat, pose]);
      };
      await place();
      await guest.waitForTimeout(1100);
      await place();
      await guest.click('#tow-fast');
      await guest.waitForFunction(() => /^Your line is fast on .+'s bow\.$/.test(document.querySelector('#status').textContent) || (bridge3d.session.tow ?? []).length === 1, null, { timeout: T(15000) }).catch(async (e) => {
        throw new Error(`${e.message}; the tug's status: ${await guest.textContent('#status')}`);
      });
      await guest.waitForFunction(() => /^1 fast$/.test(document.querySelector('#tow-state').textContent) && /^On .+'s bow · \d+ t$/.test(document.querySelector('#tow-lines').textContent), null, { timeout: T(15000) });
      // The instructor's tugs panel has her line on his bow, and his record the word.
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press('i');
      await host.waitForFunction(() => /^KUVVET on your bow · \d+ t$/i.test(document.querySelector('#tow-lines')?.textContent ?? ''), null, { timeout: T(15000) });
      assert.ok(await host.evaluate(() => bridge3d.session.record.events.some((e) => e.id === 'tow' && /line is fast on your bow/.test(e.text))));
      await shot(guest, 'tow-fast.png');
      // She lets go: gone on both.
      await guest.click('#tow-go');
      await guest.waitForFunction(() => (bridge3d.session.tow ?? []).length === 0 && document.querySelector('#tow-state').textContent === 'Not fast', null, { timeout: T(15000) });
      await host.waitForFunction(() => bridge3d.session.tow.length === 0 && document.querySelector('#tow-block').hidden, null, { timeout: T(15000) });
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('multiplayer: on the Mediterranean, time warp by every ship\'s leave, and the weather round one ship', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&no3d=1&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="med"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(60000) });
      await guest.waitForFunction(() => bridge3d.session && bridge3d.net?.session === bridge3d.session && bridge3d.net.station.clock?.synced, null, { timeout: T(60000) });
      assert.deepEqual(await host.evaluate(() => [bridge3d.net.host.sharedClock, bridge3d.net.host.world.bubbles !== null]), [true, true]);
      assert.equal(await guest.evaluate(() => bridge3d.net.station.sharedClock), true);
      // What the instructor's bridge is told (a risk of collision with the traffic may take the clock back soon after).
      await host.evaluate(() => { window.notes = []; bridge3d.net.host.on('note', (t) => window.notes.push(t)); });
      const told = (text) => host.waitForFunction((t) => window.notes.some((n) => n.endsWith(t)), text, { timeout: T(15000) });

      // Her station asks; the instructor's bridge sees her ask and agrees: on, for every ship.
      assert.equal(await guest.isDisabled('#btn-warp'), false, 'a station may ask for time warp here');
      await guest.click('#btn-warp');
      assert.match(await guest.textContent('#status'), /Time warp ×2 asked for/);
      assert.equal(await guest.isVisible('#warp-ask'), false, 'not her own ask to answer');
      await host.waitForSelector('#warp-ask:not([hidden])');
      assert.equal(await host.textContent('#warp-ask-text'), 'SEA CAT asks for time warp ×2.');
      await shot(host, 'multiplayer-warp-ask.png');
      await host.click('#warp-ask [data-warp-answer="yes"]');
      await told('Time warp ×2: every ship has agreed.');
      assert.equal(await host.isVisible('#warp-ask'), false);

      // The instructor asks for more (], time warp up); her station refuses. Then she has real time at once
      // (her time warp button, or [, time warp down: real time from any warp, no ask). The traffic taken
      // out of their way first, and none made in its place: a risk of collision with it takes the clock
      // back, and its ask with it (tests/net-warp.test.mjs has that; not this flow).
      await host.evaluate(() => {
        const sc = bridge3d.area.scenario, t = bridge3d.net.host.world.traffic;
        sc.maintain = () => {};
        sc.populate = () => {};
        for (const s of [...t.ships]) if (s.seat === undefined && s !== bridge3d.session.own) t.remove(s.id);
      });
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press(']');
      // Should it not come, why: what each bridge had (a stop of the clock, an ask gone).
      await guest.waitForSelector('#warp-ask:not([hidden])', { timeout: T(30000) }).catch(async (e) => {
        const [h, g] = await Promise.all([
          host.evaluate(() => ({ warp: bridge3d.session.warpIndex, notes: window.notes, status: document.querySelector('#status').textContent })),
          guest.evaluate(() => ({ warp: bridge3d.session.warpIndex, status: document.querySelector('#status').textContent, seat: bridge3d.net.station.seat?.state }))
        ]);
        throw new Error(`no ask at her bridge: host ${JSON.stringify(h)}, guest ${JSON.stringify(g)}: ${e.message}`);
      });
      assert.match(await guest.textContent('#warp-ask-text'), /^INSTRUCTOR asks for time warp ×\d\.$/i);
      await guest.click('#warp-ask [data-warp-answer="no"]');
      await told('A ship has refused the time warp.');
      assert.equal(await guest.isVisible('#warp-ask'), false);
      // At ×4, her button and her key each ask the host for real time, and have it at once.
      await guest.evaluate(() => { const st = bridge3d.net.station, ask = st.askWarp; window.asked = []; st.askWarp = (w) => (window.asked.push(w), ask(w)); });
      for (const escape of [() => guest.click('#btn-warp'), () => guest.evaluate(() => document.activeElement?.blur()).then(() => guest.keyboard.press('['))]) {
        await host.evaluate(() => bridge3d.session.setWarp(2));
        await guest.waitForFunction(() => bridge3d.session.warpIndex === 2, null, { timeout: T(15000) });
        await guest.evaluate(() => { window.asked = []; });
        await escape();
        assert.deepEqual(await guest.evaluate(() => window.asked), [1], 'real time from ×4');
        await host.waitForFunction(() => bridge3d.session.warpIndex === 0, null, { timeout: T(15000) });
        await guest.waitForFunction(() => bridge3d.session.warpIndex === 0, null, { timeout: T(15000) });
      }
      // At ×1 her button asks for ×2 of every ship (the instructor's bridge asked); her key withdraws it.
      await guest.click('#btn-warp');
      assert.deepEqual(await guest.evaluate(() => window.asked), [1, 2]);
      await host.waitForSelector('#warp-ask:not([hidden])');
      await guest.evaluate(() => document.activeElement?.blur());
      await guest.keyboard.press('[');
      assert.match(await guest.textContent('#status'), /^Real time already/);
      await host.waitForSelector('#warp-ask', { state: 'hidden', timeout: T(15000) });
      assert.equal(await host.evaluate(() => bridge3d.session.warpIndex), 0);

      // Fog round her ship (30 nm: the instructor's too, should she be within it).
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press('5');
      await host.waitForSelector('#instructor-panel:not([hidden])');
      const seat = await guest.evaluate(() => bridge3d.net.station.seat.seat);
      assert.equal(await host.isVisible('#ov-weather select[name="at"]'), true);
      await host.selectOption('#ov-weather select[name="at"]', String(seat));
      await host.selectOption('#ov-weather select[name="visibility"]', 'fog');
      await host.click('#ov-weather button[type="submit"]');
      assert.match(await host.textContent('#status'), /Weather changed round SEA CAT \(30 nm\)/);
      await guest.waitForFunction(() => bridge3d.session.options.visibility === 'fog', null, { timeout: T(15000) });
      const far = await host.evaluate((s) => { const o = bridge3d.session.own, t = bridge3d.net.host.world.shipOf(s); return Math.hypot(o.e - t.e, o.n - t.n) / 1852; }, seat);
      assert.equal(await host.evaluate(() => bridge3d.session.options.visibility) === 'fog', far <= 30, `the instructor's ship ${far.toFixed(1)} nm off`);
      // A ship far off on the Mediterranean (~160 NM east in open water) appears as an edge marker on the overview; clicking brings her into view.
      const targetLL = await host.evaluate(() => {
        const [lat, lon] = bridge3d.area.projection.toLatLon(bridge3d.session.own.e, bridge3d.session.own.n);
        return lon < 5 ? [36.55, -2.0] : [35.6, 18.0];
      });
      await Promise.all([
        host.evaluate(([s, [lat, lon]]) => {
          const t = bridge3d.net.host.world.shipOf(s);
          const [e, n] = bridge3d.area.projection.toEN(lat, lon);
          t.e = e; t.n = n;
          if (t.net) t.net.fix = { e, n };
        }, [seat, targetLL]),
        guest.evaluate(([lat, lon]) => {
          const [e, n] = bridge3d.session.projection.toEN(lat, lon);
          bridge3d.session.own.e = e; bridge3d.session.own.n = n;
        }, targetLL)
      ]);
      await host.waitForFunction(() => bridge3d.overview?.markerCount === 1, null, { timeout: T(10000) });
      const marker = await host.evaluate(() => bridge3d.overview.markerAt(0));
      assert.equal(marker.seat, seat);
      assert.equal(marker.edge, 'right');
      assert.ok(marker.distNm > 100 && marker.distNm < 300, `distant ship ${marker.distNm} NM`);
      await host.click('#overview', { position: { x: (marker.hitX0 + marker.hitX1) / 2, y: (marker.hitY0 + marker.hitY1) / 2 } });
      await host.waitForFunction((s) => {
        const ov = bridge3d.overview;
        if (!ov || ov.markerCount !== 1) return false;
        const m = ov.markerAt(0);
        return m && m.seat !== s && m.edge === 'left';
      }, seat, { timeout: T(10000) });
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('updates: a new version loads behind the loading screen as the site opens, before the app starts; a page in use waits for the next open', async () => {
    await page.goto('about:blank');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'allow' });
    ctx.setDefaultTimeout(T(30000));
    // What each page had when it went: had the app started, and what did the loading screen say.
    await ctx.addInitScript(() => addEventListener('pagehide', () => {
      if (location.protocol !== 'http:') return;
      sessionStorage.setItem('b3d.gone', JSON.stringify({ app: !!globalThis.bridge3d?.ready, boot: document.getElementById('boot-text')?.textContent ?? null }));
    }));
    const gone = (p = tab) => p.evaluate(() => JSON.parse(sessionStorage.getItem('b3d.gone') ?? 'null'));
    const tab = await ctx.newPage();
    const errs = [];
    tab.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
    let loads = 0;
    tab.on('load', () => { loads++; });
    const until = async (fn, ms, what) => {
      for (const t0 = Date.now(); !(await tab.evaluate(fn).catch(() => false));) {
        if (Date.now() - t0 > ms) assert.fail(what);
        await tab.waitForTimeout(250);
      }
    };
    const waiting = () => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting);
    // The open itself, then the page's own reload once the new worker has taken over.
    const reloaded = async (n, what) => {
      for (const t0 = Date.now(); loads < n + 2;) {
        if (Date.now() - t0 > T(20000)) {
          const state = await tab.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { waiting: r?.waiting?.state, active: r?.active?.state }; });
          assert.fail(`${what} (${loads - n} loads, ${JSON.stringify(state)})`);
        }
        await tab.waitForTimeout(250);
      }
      await ready(tab);
      assert.equal(await tab.evaluate(waiting), false, 'nothing left waiting');
      // The old version never started: the loading screen loaded the new one and reloaded into it.
      const g = await gone();
      assert.equal(g?.app, false, `the old version started: ${JSON.stringify(g)}`);
      assert.match(g?.boot ?? '', /new version/, JSON.stringify(g));
      await tab.waitForSelector('#boot', { state: 'detached', timeout: T(5000) });
    };
    try {
      await open(tab, `${srv.url}?area=istanbul&seed=4&no3d=1`);
      await ready(tab);
      await tab.waitForSelector('#boot', { state: 'detached', timeout: T(5000) });
      await until(async () => !!(await navigator.serviceWorker.getRegistration())?.active && !!navigator.serviceWorker.controller,
        60000, 'the service worker controls the page');
      assert.equal(await tab.$('#update'), null, 'no Reload notice');
      // A new build on the server: the next open finds it and reloads into it by itself.
      srv.override('/sw.js', (text) => `${text}\n// test build 2\n`);
      let n = loads;
      await tab.reload();
      await reloaded(n, 'the open reloaded into the new version by itself');
      // Someone at the controls: a build found now waits instead of reloading under them ...
      await tab.dispatchEvent('#stations', 'pointerdown');
      srv.override('/sw.js', (text) => `${text}\n// test build 3\n`);
      n = loads;
      await tab.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
      await until(waiting, T(20000), 'the new build is installed and waiting');
      await tab.waitForTimeout(T(1500));
      assert.equal(loads, n, 'no reload while the page is in use');
      assert.equal(await tab.evaluate(waiting), true);
      // ... and the next open applies it.
      await tab.reload();
      await reloaded(n, 'the next open reloaded into the waiting build');
      // Two tabs opening at once on a waiting build: whichever starts it, both reload into it (neither runs
      // the old version under the new worker).
      await tab.dispatchEvent('#stations', 'pointerdown');
      srv.override('/sw.js', (text) => `${text}\n// test build 4\n`);
      await tab.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
      await until(waiting, T(20000), 'build 4 is installed and waiting');
      const other = await ctx.newPage();
      other.on('pageerror', (e) => errs.push(`pageerror (2nd tab): ${e.message}`));
      let otherLoads = 0;
      other.on('load', () => { otherLoads++; });
      n = loads;
      await Promise.all([tab.reload(), other.goto(`${srv.url}?area=istanbul&seed=4&no3d=1`)]);
      for (const t0 = Date.now(); loads < n + 2 || otherLoads < 2;) {
        if (Date.now() - t0 > T(20000)) assert.fail(`both tabs reload into build 4 (${loads - n} and ${otherLoads} loads)`);
        await tab.waitForTimeout(250);
      }
      for (const p of [tab, other]) {
        await ready(p);
        assert.equal(await p.evaluate(waiting), false);
        assert.equal((await gone(p))?.app, false, 'neither tab started the old version');
      }
      await other.close();
      // A hard reload (past the worker, active already): a newer worker that claims the page as it loads
      // (another tab's update) marks it taken over, as it does a page the worker serves; a claim that comes
      // before the page knows a worker was active too (its registration slow to answer).
      await tab.addInitScript(() => {
        if (!sessionStorage.getItem('test-slow-registration')) return;
        sessionStorage.removeItem('test-slow-registration');
        const get = ServiceWorkerContainer.prototype.getRegistration;
        ServiceWorkerContainer.prototype.getRegistration = function (...a) { return new Promise((r) => setTimeout(r, 500)).then(() => get.apply(this, a)); };
        document.addEventListener('DOMContentLoaded', () => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
      });
      // The app waits for that mark before it starts: it reloads into the new version once (main.js oneVersion).
      await tab.evaluate(() => { for (const k of Object.keys(sessionStorage)) if (k.startsWith('bridge3d.versions.')) sessionStorage.removeItem(k); });
      await tab.evaluate(() => sessionStorage.setItem('test-slow-registration', '1'));
      const cdp = await ctx.newCDPSession(tab);
      await cdp.send('Page.reload', { ignoreCache: true });
      await ready(tab);
      const seen = await tab.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('bridge3d.versions.')));
      assert.equal(seen.length, 1, seen.join(' '));
      assert.match(seen[0], /^bridge3d\.versions\.(\d+\.\d+\.\d+)\.\1\.taken-over$/);
      // So too when its scripts would not load meanwhile: the page waits for that answer, then reloads into
      // the new version once, and starts.
      const retriedKey = () => Object.keys(sessionStorage).some((k) => k.startsWith('bridge3d.boot.retried.'));
      await tab.evaluate(() => { for (const k of Object.keys(sessionStorage)) if (k.startsWith('bridge3d.boot.retried.')) sessionStorage.removeItem(k); });
      await tab.evaluate(() => sessionStorage.setItem('test-slow-registration', '1'));
      let broke = 0;
      srv.override('/js/main.js', (text) => (broke++ ? text : "throw new SyntaxError(\"The requested module './session.js' does not provide an export named 'gone'\");"));
      await cdp.send('Page.reload', { ignoreCache: true });
      await ready(tab);
      srv.override('/js/main.js', null);
      assert.ok(broke >= 1);
      assert.equal(await tab.evaluate(retriedKey), true, 'reloaded into the new version');
      await cdp.detach();
      // A page whose scripts are of another version than it (a new version taken over by another tab
      // while it loaded) reloads into the one serving it, once; then it starts as it is.
      srv.override('/index.html', (text) => text.replace(/(<span class="version">)v[\d.]+</, '$1v0.0.1<'));
      // (No worker there: the page and its scripts come from the server as they are.)
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx2.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
      const mixed = await ctx2.newPage();
      mixed.on('pageerror', (e) => errs.push(`pageerror (mixed): ${e.message}`));
      try {
        await mixed.goto(`${srv.url}?area=istanbul&seed=4&no3d=1`);
        await ready(mixed);
        assert.equal(await mixed.evaluate(() => performance.getEntriesByType('navigation')[0]?.type), 'reload', 'reloaded once, then started');
        assert.equal(await mixed.evaluate(() => Object.keys(sessionStorage).some((k) => k.startsWith('bridge3d.versions.0.0.1.'))), true);
        // The app's scripts would not load as a new version took over (the loading screen saw it): the
        // page reloads into it, once, instead of saying it could not start.
        let pages = 0, apps = 0;
        srv.override('/index.html', (text) => (pages++ ? text : text.replace('<html lang="en"', '<html lang="en" data-taken-over="1"')));
        srv.override('/js/main.js', (text) => (apps++ ? text : "throw new SyntaxError(\"The requested module './session.js' does not provide an export named 'gone'\");"));
        const torn = await ctx2.newPage();
        torn.on('pageerror', (e) => errs.push(`pageerror (torn): ${e.message}`));
        await torn.goto(`${srv.url}?area=istanbul&seed=4&no3d=1`);
        await ready(torn);
        assert.equal(await torn.evaluate(() => performance.getEntriesByType('navigation')[0]?.type), 'reload', 'reloaded into the new version');
        assert.deepEqual([pages, apps], [2, 2]);
        // Its scripts that never load: one reload when a new version took over, none when none did; then
        // the screen says it could not start.
        for (const [marked, reloads] of [[true, 1], [false, 0]]) {
          pages = 0; apps = 0;
          srv.override('/index.html', (text) => { pages++; return marked ? text.replace('<html lang="en"', '<html lang="en" data-taken-over="1"') : text; });
          srv.override('/js/main.js', () => { apps++; return "throw new SyntaxError(\"The requested module './session.js' does not provide an export named 'gone'\");"; });
          const broken = await ctx2.newPage();
          await broken.goto(`${srv.url}?area=istanbul&seed=4&no3d=1`);
          await broken.waitForSelector('#boot[data-failed="1"]', { timeout: T(20000) });
          await broken.waitForTimeout(1000);
          assert.deepEqual([pages, apps], [1 + reloads, 1 + reloads], `marked ${marked}`);
          assert.match(await broken.textContent('#boot'), /could not start/);
          await broken.close();
        }
        // One of its scripts does not come once (the network, not the code): the page reloads and starts.
        // Twice within a minute: no second reload; the screen says it could not start.
        srv.override('/index.html', null);
        srv.override('/js/main.js', null);
        let asked = 0;
        srv.override('/js/route.js', (text) => (asked++ ? text : false));
        const dropped = await ctx2.newPage();
        dropped.on('pageerror', (e) => errs.push(`pageerror (dropped): ${e.message}`));
        await dropped.goto(`${srv.url}?area=istanbul&seed=4&no3d=1`);
        await ready(dropped);
        assert.equal(await dropped.evaluate(() => performance.getEntriesByType('navigation')[0]?.type), 'reload', 'reloaded for the script');
        assert.equal(asked, 2);
        srv.override('/js/route.js', () => false);
        await dropped.reload();
        await dropped.waitForSelector('#boot[data-failed="1"]', { timeout: T(20000) });
        assert.match(await dropped.textContent('#boot'), /could not start/);
        srv.override('/js/route.js', null);
        await dropped.close();
      } finally {
        srv.override('/index.html', null);
        srv.override('/js/main.js', null);
        srv.override('/js/route.js', null);
        await ctx2.close();
      }
      assert.deepEqual(errs, []);
    } finally {
      srv.override('/sw.js', null);
      await ctx.close();
    }
  });

  await step('Çanakkale Strait: opens from the link; chart, radar and 3D render; the notice names the exercise\'s scheme', async () => {
    await open(page, `${srv.url}?area=canakkale&seed=2`);
    await ready(page);
    const s = await page.evaluate(() => ({ area: bridge3d.area.id, name: document.querySelector('#area-name').textContent, tss: bridge3d.area.chart.tss.source, lanes: bridge3d.area.chart.tss.lanes.length }));
    assert.deepEqual(s, { area: 'canakkale', name: 'Çanakkale Strait', tss: 'exercise', lanes: 2 });
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*exercise's.*not the charted one.*OpenStreetMap.*EMODnet/i);
    await page.waitForFunction(() => bridge3d.radar.sweep > 200 || bridge3d.frames > 400, null, { timeout: T(60000) });
    const chart = await canvasStats(page, '#ecdis-panel canvas');
    assert.ok(chart.colours > 12, `chart colours ${chart.colours}`);
    const radar = await canvasStats(page, '#radar-canvas', true);
    assert.ok(radar.lit > 40, `radar echo pixels ${radar.lit}`);
    const v = await page.evaluate(() => ({ failed: bridge3d.view3d?.failed, ships: bridge3d.view3d?.ships, traffic: bridge3d.session.traffic.ships.filter((t) => t.alive !== false).length }));
    assert.equal(v.failed, false);
    assert.ok(v.ships > 0 && Math.abs(v.ships - v.traffic) <= 1, `3D ships ${v.ships} vs traffic ${v.traffic}`);
    await shot(page, 'canakkale-bridge.png');
  });

  await step('open ocean: the frame moves with her and nothing on the Earth moves, on the ECDIS, the radar or the plan', async () => {
    await open(page, `${srv.url}?area=ocean&seed=4&density=heavy`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.session.traffic.ships.length > 3 && bridge3d.radar.sweep > 50, null, { timeout: T(60000) });
    await page.evaluate(() => { bridge3d.session.paused = true; });
    // Everything by latitude and longitude, and what the two displays print.
    const picture = () => page.evaluate(() => {
      const s = bridge3d.session, ll = (e, n) => s.projection.toLatLon(e, n);
      return {
        rev: s.frameRev, own: ll(s.own.e, s.own.n), ships: s.traffic.ships.map((t) => [t.id, ...ll(t.e, t.n)]),
        ecdis: document.querySelector('#ecdis-panel [data-out="pos"]')?.textContent,
        plan: bridge3d.ecdis.state.plan.route?.waypoints.map((w) => ll(w.e, w.n)), leg: bridge3d.ecdis.state.plan.monitor?.index,
        radar: [...document.querySelectorAll('#radar-panel [data-rout="lat"], #radar-panel [data-rout="lon"]')].map((x) => x.textContent).join(' ')
      };
    });
    // No lane here, so no plan to start with: EDIT ON CHART starts one from own ship at the first click.
    assert.equal(await page.evaluate(() => bridge3d.ecdis.state.plan.route), null);
    await page.click('#ecdis-panel [data-act="plan"]');
    await page.click('#ecdis-panel [data-act="planEdit"]');
    const box = await page.locator('#ecdis-panel .ec-chart > canvas').boundingBox();
    const at = [box.x + 30, box.y + box.height - 30];
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).matches('.ec-chart > canvas'), at), true, 'the click is on open chart');
    await page.mouse.click(...at);
    const first = await page.evaluate(() => { const r = bridge3d.ecdis.state.plan.route, o = bridge3d.session.own; return r && { n: r.waypoints.length, names: r.waypoints.map((w) => w.name).join(), start: Math.hypot(r.waypoints[0].e - o.e, r.waypoints[0].n - o.n) }; });
    assert.deepEqual(first && [first.n, first.names], [2, 'START,WP1']);
    assert.ok(first.start < 1);
    await page.click('#ecdis-panel [data-act="planEdit"]');
    await page.click('#ecdis-panel [data-act="plan"]');
    // A plan ahead of her, on its second leg.
    await page.evaluate(async () => {
      const { buildRoute } = await import('./js/route.js');
      const { e, n } = bridge3d.session.own;
      bridge3d.ecdis.setRoute(buildRoute([{ e: e - 2000, n, name: 'A' }, { e: e + 3000, n: n + 50, name: 'B' }, { e: e + 9000, n: n + 2000, name: 'C' }, { e: e + 20000, n: n - 1000, name: 'D' }], { name: 'Ocean test' }));
      bridge3d.ecdis.state.plan.monitor.selectWaypoint(2);
    });
    // The graticule on the chart, and true trails on the radar.
    await page.evaluate(() => { bridge3d.ecdis.state.settings.graticule = true; Object.assign(bridge3d.radar.state, { trails: 3, trailMode: 'T' }); });
    await page.waitForTimeout(T(300));
    const before = await picture();
    assert.match(before.ecdis, /^3[56]°\d\d\.\d{3}'N02[45]°\d\d\.\d{3}'W$/);
    assert.match(before.radar, /^3[56]°.*N 02[45]°.*W$/, `the radar's position: ${before.radar}`);
    // Three moves of the frame, each a long way from her (as a test can ask), each drawn before the next.
    const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 111320;
    for (const [dlat, dlon] of [[0.25, -0.3], [-0.4, 0.5], [0, 0.1]]) {
      await page.evaluate(([dlat, dlon]) => {
        const s = bridge3d.session, [la, lo] = s.projection.toLatLon(s.own.e, s.own.n);
        s.rebase(la + dlat, lo + dlon);
      }, [dlat, dlon]);
      await page.waitForTimeout(T(300));
      const now = await picture();
      assert.ok(now.ecdis === before.ecdis && now.radar === before.radar && apart(now.own, before.own) < 1e-3, `after the move by ${dlat}°, ${dlon}°`);
      const chart = await canvasStats(page, '#ecdis-panel canvas');
      assert.ok(chart.colours > 4, `chart colours ${chart.colours} after the move by ${dlat}°, ${dlon}°`);
    }
    const after = await picture();
    assert.equal(after.rev, before.rev + 3);
    assert.ok(apart(before.own, after.own) < 1e-3, 'own ship stays where she is');
    assert.equal(after.ships.length, before.ships.length);
    for (const [i, t] of before.ships.entries()) assert.ok(t[0] === after.ships[i][0] && apart(t.slice(1), after.ships[i].slice(1)) < 1e-3);
    assert.equal(after.ecdis, before.ecdis);
    assert.equal(after.plan.length, 4);
    for (const [i, w] of before.plan.entries()) assert.ok(apart(w, after.plan[i]) < 1e-3, `waypoint ${i} stays where it was`);
    assert.ok(before.leg > 0 && after.leg === before.leg, `the monitor stays on its leg: ${before.leg} → ${after.leg}`);
    const v = await page.evaluate(() => ({ failed: bridge3d.view3d?.failed }));
    assert.equal(v.failed, false);
    // Familiarising with the plan: a session from the area's own frame, the waypoints where they were.
    await page.evaluate(() => document.getElementById('briefing').showModal());
    await page.click('#brief-familiarise');
    await page.waitForFunction((rev) => bridge3d.session.familiarise && bridge3d.session.frameRev === 0 && bridge3d.ecdis.state.plan.route, after.rev, { timeout: T(30000) });
    const fam = await picture();
    assert.equal(fam.plan.length, 4);
    for (const [i, w] of before.plan.entries()) assert.ok(apart(w, fam.plan[i]) < 1e-3, `waypoint ${i} where it was when familiarising`);
  });

  await step('offline: the service worker caches the shell and the app starts offline', async () => {
    // A first visit, in a context of its own: the page loads the terrain atlases before the service worker
    // takes it over, and they must still be cached for the offline start (CI's software renderer showed
    // them answered 504 offline when the suite's earlier pages had not cached them).
    // Only this page runs the bridge: with the previous step's 3D still running in the other context, the
    // new context's service worker sat 'installing' past a minute.
    await page.goto('about:blank');
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, serviceWorkers: 'allow' });
    ctx.setDefaultTimeout(T(30000));
    // The worst first visit on any machine: the worker registers only once the page has its atlases.
    await ctx.addInitScript(() => {
      if (typeof ServiceWorkerContainer === 'undefined') return; // about:blank on the way in
      const register = ServiceWorkerContainer.prototype.register;
      ServiceWorkerContainer.prototype.register = function (...args) {
        const t0 = Date.now();
        const used = () => performance.getEntriesByType('resource').filter((e) => e.name.includes('/assets/environment/')).length >= 2;
        return new Promise((resolve) => {
          const poll = () => (used() || Date.now() - t0 > 30000 ? resolve(register.apply(this, args)) : setTimeout(poll, 100));
          poll();
        });
      };
    });
    const first = await ctx.newPage();
    const errs = [];
    first.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
    first.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
    try {
      await open(first, `${srv.url}?area=istanbul&seed=2&fx=full`);
      await ready(first);
      // Polled from here: each check is async (the registration, the caches).
      const until = async (fn, ms, what) => {
        for (const t0 = Date.now(); !(await first.evaluate(fn));) {
          if (Date.now() - t0 > ms) assert.fail(what);
          await first.waitForTimeout(250);
        }
      };
      const shellEntries = async () => {
        const name = (await caches.keys()).find((n) => n.includes('shell-v'));
        return name ? (await (await caches.open(name)).keys()).map((r) => r.url) : [];
      };
      await until(async () => !!(await navigator.serviceWorker.getRegistration())?.active, 60000, 'the service worker is active');
      const counts = (await first.evaluate(shellEntries)).length;
      assert.ok(counts >= 27, `shell entries ${counts}`);
      await until(async () => !!navigator.serviceWorker.controller, T(15000), 'the service worker controls the first visit');
      await until(async () => {
        const name = (await caches.keys()).find((n) => n.includes('shell-v'));
        return (await (await caches.open(name)).keys()).filter((r) => r.url.includes('/assets/environment/')).length === 2;
      }, T(15000), 'the terrain atlases this first visit used are cached once the service worker controls it');
      // The textured models (full FX) this first visit loaded before the worker controlled it: the
      // worker caches the set, so the offline start has them and asks for nothing it has not.
      await until(async () => {
        const m = bridge3d.view3d?.models;
        if (!m) return true;
        const name = (await caches.keys()).find((n) => n.includes('models-'));
        return m.loaded > 0 && !!name && (await (await caches.open(name)).keys()).filter((r) => r.url.endsWith('.glb')).length === m.loaded - m.built;
      }, T(30000), 'the worker has cached the models this first visit loaded');
      await ctx.setOffline(true);
      await first.reload();
      await ready(first);
      assert.equal(await first.evaluate(() => bridge3d.area.id), 'istanbul');
      // The area this visit used is in the areas cache, the others are not (cached on first use).
      const areaFiles = await first.evaluate(async () => {
        const name = (await caches.keys()).find((n) => n.includes('-areas-'));
        return name ? (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname.split('/').pop()).sort() : [];
      });
      assert.deepEqual(areaFiles, ['istanbul-cover.json', 'istanbul-grid.bin', 'istanbul.json']);
      // (From the worker's cache, but fitted all the same: 15 to 30 s on a software renderer.)
      const offlineModels = await first.evaluate(async (time) => {
        const name = (await caches.keys()).find((n) => n.includes('models-'));
        const cached = name ? (await (await caches.open(name)).keys()).filter((r) => r.url.endsWith('.glb')).length : 0;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (const end = performance.now() + time; !bridge3d.view3d && performance.now() < end;) await wait(100);
        for (const end = performance.now() + time; bridge3d.view3d?.models && !bridge3d.view3d.models.loaded && cached && performance.now() < end;) await wait(100);
        return { online: navigator.onLine, cached, built: bridge3d.view3d?.models?.built ?? 0, view: !!bridge3d.view3d, lite: bridge3d.view3d?.scene?.lite, loaded: bridge3d.view3d?.models?.loaded ?? null };
      }, T(40000));
      if (offlineModels.loaded !== null) assert.ok(offlineModels.loaded > 0 && offlineModels.loaded === offlineModels.cached + offlineModels.built, JSON.stringify(offlineModels));
      // The notices are cached too, and are served as themselves rather than as the app page.
      const notices = await first.evaluate(() => fetch('./THIRD_PARTY_NOTICES').then((r) => r.text()));
      assert.match(notices, /EMODnet Digital Bathymetry/);
      await first.waitForTimeout(T(1000));
      await ctx.setOffline(false);
      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('a result is shown once; closing it does not bring it back', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=6`);
    await ready(page);
    await page.evaluate(() => { bridge3d.session.result = { kind: 'grounding', text: 'Test result.', time: 12 }; });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    await page.click('#result button[type="submit"]');
    await page.waitForTimeout(500);
    assert.equal(await page.isVisible('#result'), false, 'result stays closed');
    await page.evaluate(() => { bridge3d.session.result = null; });
    await page.evaluate(() => { bridge3d.session.result = { kind: 'grounding', text: 'Again.', time: 13 }; });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    await page.click('#btn-restart');
    await page.waitForTimeout(500);
    assert.equal(await page.isVisible('#setup'), true);
    assert.equal(await page.isVisible('#result'), false, 'setup is not covered by the old result');
  });

  group = 3;
  await step('helicopter setup selects the bulk carrier and opens the MEDEVAC watch', async () => {
    await open(page, `${srv.url}?no3d=1`);
    const row = page.locator('[data-choice="heli"]');
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await drillTab(page, 'heli');
    await row.waitFor({ timeout: T(10000) });
    assert.equal(await row.locator('select').inputValue(), 'off');
    await page.selectOption('select[name="play"]', 'host');
    assert.ok(await row.isHidden());
    await page.selectOption('select[name="play"]', 'solo');
    await page.click('.area-card:has(input[value="imazu"])');
    await row.locator('[data-value="drill"]').click();
    assert.equal(await page.inputValue('select[name="ship"]'), 'bulk');
    // The Suezmax tanker has a landing area: she keeps the drill. A container ship does not.
    await page.selectOption('select[name="ship"]', 'tanker');
    assert.equal(await row.locator('select').inputValue(), 'drill');
    await page.selectOption('select[name="ship"]', 'container');
    assert.equal(await row.locator('select').inputValue(), 'off');
    await row.locator('[data-value="drill"]').click();
    assert.equal(await page.inputValue('select[name="ship"]'), 'bulk');
    await page.click('#setup-submit');
    await ready(page);
    await startBriefed(page);
    await page.evaluate(() => { const s = bridge3d.session; while (s.time < 11 && !s.result) s.step(); });
    await page.waitForSelector('#heli input', { timeout: T(10000) });
    assert.match(await page.textContent('#vhf-log'), /MRCC.*MEDEVAC.*ETA/s);
    for (const box of await page.locator('#heli input').all()) await box.check();
    await page.click('#heli button');
    assert.match(await page.textContent('#vhf-log'), /COURSE.*SPEED.*WIND/);
  });

  await step('targets: an Imazu case on AIS and radar, target data, acquisition and the dangerous-target alarm', async () => {
    await open(page, `${srv.url}?area=imazu&drill=5&seed=3&daylight=night&no3d=1`);
    await ready(page);
    assert.equal(await page.evaluate(() => bridge3d.session.traffic.ships.length), 2);
    assert.match(await page.textContent('#area-name'), /Imazu/);
    // AIS reports arrive and the radar scans while the session runs.
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; while (s.time < 45) s.step(); s.paused = false; });
    await page.waitForFunction(() => bridge3d.sensorTargets.filter((t) => t.kind === 'ais').length === 2, null, { timeout: T(10000) });
    // ECDIS at 24 NM: a click on an AIS target fills the target data box.
    await page.evaluate(() => { while (bridge3d.ecdis.state.rangeIndex < 7) document.querySelector('#ecdis-panel [data-act="zoomOut"]').click(); });
    // Two frames drawn at the new range (a slow or throttled renderer can take a while).
    const f0 = await page.evaluate(() => bridge3d.frames);
    await page.waitForFunction((f) => bridge3d.frames >= f + 2, f0, { timeout: T(10000) });
    const at = await page.evaluate(() => {
      const t = bridge3d.sensorTargets.find((x) => x.kind === 'ais');
      const c = document.querySelector('#ecdis-panel canvas').getBoundingClientRect();
      const [x, y] = bridge3d.ecdis.renderer.toScreen(bridge3d.ecdis.state.view, t.e, t.n);
      return { x: c.left + x, y: c.top + y, mmsi: t.mmsi };
    });
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction((m) => document.querySelector('#ecdis-panel [data-out="tgt"]').textContent.includes(String(m)), at.mmsi, { timeout: T(5000) });
    assert.match(await page.textContent('#ecdis-panel [data-out="tgt"]'), /CPA.*TCPA/s);
    // Radar at 12 NM: ACQ, then a click on the other ship's echo starts a track.
    await page.evaluate(() => bridge3d.radar.setRange(6));
    await page.click('#radar-panel [data-radar="acq"]');
    assert.equal(await page.getAttribute('#radar-panel [data-radar="acq"]', 'aria-pressed'), 'true');
    const echo = await page.evaluate(() => {
      const s = bridge3d.session;
      const ship = s.traffic.ships[1];
      const c = document.querySelector('#radar-canvas').getBoundingClientRect();
      const [x, y] = bridge3d.radar.screenOf(ship.e, ship.n, s.own);
      return { x: c.left + x, y: c.top + y };
    });
    await page.mouse.click(echo.x, echo.y);
    await page.waitForFunction(() => bridge3d.session.tt.tracks.length === 1, null, { timeout: T(5000) });
    assert.match(await page.textContent('#status'), /Acquired TT 1/);
    assert.equal(await page.getAttribute('#radar-panel [data-radar="acq"]', 'aria-pressed'), 'false');
    await page.waitForFunction(() => /TT\s*No\. 1/.test(document.querySelector('#radar-tgt').textContent), null, { timeout: T(5000) });
    // Vector mode and automatic acquisition toggle.
    await page.click('#radar-panel [data-radar="vector"]');
    assert.equal(await page.textContent('#radar-panel [data-radar="vector"]'), 'VECT R');
    await page.click('#radar-panel [data-radar="auto"]');
    assert.equal(await page.evaluate(() => bridge3d.session.tt.auto), true);
    // Run on until the meeting is inside the 12-minute guide: the dangerous target is an alarm.
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; while (s.time < 20 * 60 && !s.sensorTargets().some((t) => t.dangerous)) s.step(); s.paused = false; });
    await page.waitForSelector('#c-alerts li.al-alarm', { timeout: T(10000) });
    assert.match(await page.textContent('#c-alerts li.al-alarm'), /Dangerous target/);
    // K acknowledges the top unacknowledged alert (both ships of the case may turn dangerous within a step).
    const before = await page.evaluate(() => [...document.querySelectorAll('#c-alerts .is-unack')].map((li) => li.dataset.alert));
    assert.ok(before.length >= 1);
    await page.keyboard.press('k');
    await page.waitForFunction((ids) => ids.some((id) => !document.querySelector(`#c-alerts [data-alert="${id}"].is-unack`)), before, { timeout: T(5000) });
    await shot(page, 'imazu-targets.png');
    // Delete cancels the selected track only; with Shift, every track.
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true;
      const free = s.plots.find((p) => !s.tt.tracks.some((t) => Math.hypot(t.e - p.e, t.n - p.n) < 300));
      if (free) s.tt.acquire(free.e, free.n, s.time);
      bridge3d.selected = 'tt1';
    });
    const others = await page.evaluate(() => bridge3d.session.tt.tracks.filter((t) => t.id !== 1).length);
    assert.ok(others >= 1, 'a second track to keep');
    await page.keyboard.press('Delete');
    assert.equal(await page.evaluate(() => bridge3d.session.tt.tracks.some((t) => t.id === 1)), false);
    assert.equal(await page.evaluate(() => bridge3d.session.tt.tracks.length), others, 'the other tracks stay');
    await page.keyboard.press('Shift+Delete');
    assert.equal(await page.evaluate(() => bridge3d.session.tt.tracks.length), 0);
  });

  await step('setup offers the Imazu case only for the open sea', async () => {
    await page.click('#btn-new');
    await page.waitForSelector('#setup[open]');
    await page.click('.area-card:has(input[value="istanbul"])');
    assert.equal(await page.isVisible('[data-imazu-only]'), false);
    await page.click('.area-card:has(input[value="imazu"])');
    assert.equal(await page.isVisible('[data-imazu-only]'), true);
    await page.selectOption('select[name="drill"]', '22');
    await page.click('[data-choice="ais"] .choice[data-value="none"]');
    await page.click('#setup button[type="submit"]');
    await startBriefed(page);
    await page.waitForFunction(() => bridge3d.session?.options.drill === 22 || bridge3d.session?.options.drill === '22', null, { timeout: T(10000) });
    assert.equal(await page.evaluate(() => bridge3d.session.traffic.ships.length), 3);
    await page.evaluate(() => { const s = bridge3d.session; while (s.time < 60) s.step(); });
    assert.equal(await page.evaluate(() => bridge3d.session.aisTargets().length), 0, 'no AIS fitted');
  });

  await step('rain: from the setup dialog and a link, the rain control on the radar', async () => {
    await page.click('#btn-new');
    await page.waitForSelector('#setup[open]');
    await page.click('.area-card:has(input[value="istanbul"])');
    assert.deepEqual(await page.$$eval('#setup select[name="precip"] option', (o) => o.map((x) => x.value)), ['none', 'rain', 'heavy']);
    await page.click('[data-choice="precip"] .choice[data-value="heavy"]');
    await page.click('#setup button[type="submit"]');
    await startBriefed(page);
    await page.waitForFunction(() => bridge3d.session?.weather.rain === 1, null, { timeout: T(10000) });
    assert.equal(await page.evaluate(() => bridge3d.session.vis.restricted), true, 'heavy rain restricts visibility');
    await page.$eval('#radar-panel input[name="rain"], [name="rain"][type="range"]', (el) => { el.value = '70'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.evaluate(() => bridge3d.radar.state.rain), 0.7);
    await open(page, `${srv.url}?area=istanbul&precip=rain&seed=4&no3d=1`);
    await ready(page);
    assert.equal(await page.evaluate(() => bridge3d.session.weather.rain), 0.5, 'precip=rain in a link');
  });

  await step('loading condition, keel readouts and the ship\'s condition dialog', async () => {
    await page.click('#btn-new');
    await page.waitForSelector('#setup[open]');
    await page.click('.area-card:has(input[value="istanbul"])');
    await page.selectOption('select[name="ship"]', 'container');
    await page.click('[data-choice="loading"] .choice[data-value="ballast"]');
    await page.click('#setup button[type="submit"]');
    await startBriefed(page);
    await page.waitForFunction(() => bridge3d.session?.options.loading === 'ballast' && bridge3d.session.area.id === 'istanbul', null, { timeout: 60000 });
    const keel = await page.evaluate(() => { const c = bridge3d.session.keel; return { fwd: c.fwd, aft: c.aft, rho: c.rho, dwa: c.dwa }; });
    assert.equal(keel.rho, 1.014);
    assert.ok(keel.dwa > 0 && keel.aft > keel.fwd);
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(99); for (let i = 0; i < 300 && !s.result; i++) s.step(); });
    await page.waitForFunction(() => document.querySelector('#c-squat').textContent.endsWith(' m'), null, { timeout: T(10000) });
    assert.match(await page.textContent('#c-draft'), /^\d+\.\d\/\d+\.\d m$/);
    // Every row of the readouts runs the panel's full width (a readout added on a span that does not add up
    // to 24 columns pushes the rest off their rows), at the panel's own width and a narrow and a wide one.
    for (const width of ['', '260px', '935px']) {
      const ragged = await page.evaluate((width) => {
        const dl = document.querySelector('.readouts');
        dl.style.width = width;
        const right = dl.getBoundingClientRect().right - parseFloat(getComputedStyle(dl).paddingRight);
        const rows = new Map();
        for (const ro of dl.querySelectorAll('.ro')) {
          const r = ro.getBoundingClientRect();
          const top = Math.round(r.top);
          rows.set(top, [...(rows.get(top) ?? []), { dt: ro.querySelector('dt').textContent.trim(), right: r.right }]);
        }
        dl.style.width = '';
        return [...rows.values()].filter((row) => right - Math.max(...row.map((x) => x.right)) > 2).map((row) => row.map((x) => x.dt).join(' + '));
      }, width);
      assert.deepEqual(ragged, [], `readout rows short of the panel's width ${width || 'as laid out'}`);
    }
    // On a laptop's window the fog programme keeps its labels (ANCH and LAMP were clipped at 1280 px), and the radar
    // station shows both its columns whole (RAIN and the alert box scrolled out of sight at 1366 x 768).
    const size = page.viewportSize();
    try {
      for (const [width, height] of [[1101, 700], [1280, 720], [1366, 768]]) {
        await page.setViewportSize({ width, height });
        const clipped = await page.evaluate(() => [...document.querySelectorAll('#fog-prog > button')].filter((b) => b.checkVisibility() && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()));
        assert.deepEqual(clipped, [], `fog programme labels clipped at ${width} x ${height}`);
        if (width < 1280) continue;
        await page.click('[data-layout-btn="radar"]');
        const hidden = await page.evaluate(() => ['.radar-ctl', '.radar-side'].filter((c) => { const e = document.querySelector(`#radar-panel ${c}`); return e.scrollHeight > e.clientHeight + 1; }));
        await page.click('[data-layout-btn="bridge"]');
        assert.deepEqual(hidden, [], `radar columns scroll at ${width} x ${height}`);
      }
    } finally { await page.setViewportSize(size); }
    await page.click('#btn-condition');
    await page.waitForSelector('#condition[open]');
    const stats = await page.textContent('#condition-stats');
    assert.match(stats, /GM fluid/);
    assert.match(stats, /Dock water allowance\s*\d+ cm/);
    assert.match(await page.textContent('#squat-caption'), /Barrass/);
    const inked = await page.evaluate(() => { const c = document.querySelector('#squat-curve'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
    assert.ok(inked > 500, `squat curve drawn (${inked} px)`);
    await page.screenshot({ path: 'test-results/condition.png' });
    await page.click('#condition button[type="submit"]');
    assert.equal(await page.isVisible('#condition'), false);
    // The wheelhouse poster: her particulars, speeds, turning circles and stops from her ship model.
    await page.click('#btn-poster');
    await page.waitForSelector('#poster[open]');
    assert.match(await page.textContent('#poster-ship'), /MMSI \/ IMO\s*\d{9} \/ \d{7}/);
    assert.match(await page.textContent('#poster-speeds'), /Full ahead\s*\d+\.\d kn/);
    assert.match(await page.textContent('#poster-turns'), /Tactical diameter\s*\d+ m/);
    assert.match(await page.textContent('#poster-stops'), /Head reach\s*\d+ m/);
    assert.equal(await page.locator('#poster svg.poster-plot').count(), 2);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#poster .poster-track')].every((p) => p.getAttribute('points').split(' ').length > 5)));
    assert.equal(await page.evaluate(() => document.querySelector('#poster').scrollWidth <= document.querySelector('#poster').clientWidth), true, 'no sideways scroll');
    await page.screenshot({ path: 'test-results/poster.png' });
    await page.click('#poster button[type="submit"]');
    assert.equal(await page.isVisible('#poster'), false);
  });

  await step('exercise flow: briefing, familiarisation, then the scored run with the same seed', async () => {
    await page.click('#btn-new');
    await page.waitForSelector('#setup[open]');
    await page.click('.area-card:has(input[value="istanbul"])');
    await page.click('[data-choice="mode"] .choice[data-value="assessment"]');
    await page.fill('input[name="seed"]', '21');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.equal(await page.evaluate(() => bridge3d.session.paused), true, 'paused while briefed');
    assert.match(await page.textContent('#briefing-title'), /Istanbul Strait — assessment run/);
    assert.match(await page.textContent('#briefing-objective'), /northbound/i);
    assert.equal(await page.locator('#briefing-criteria li').count(), 6);
    assert.match(await page.textContent('#briefing-ship'), /Draught fwd \/ aft/);
    await page.click('#brief-familiarise');
    await page.waitForFunction(() => bridge3d.session?.familiarise === true && !bridge3d.session.paused, null, { timeout: T(10000) });
    assert.equal(await page.evaluate(() => bridge3d.session.traffic.ships.length), 0);
    assert.match(await page.textContent('#phase'), /Familiarisation/);
    assert.equal(await page.isVisible('#btn-begin'), true);
    await page.click('#btn-begin');
    await page.waitForFunction(() => bridge3d.session && !bridge3d.session.familiarise && bridge3d.phase === 'run', null, { timeout: T(10000) });
    const run = await page.evaluate(() => ({ seed: bridge3d.session.seed, ships: bridge3d.session.traffic.ships.length, paused: bridge3d.session.paused, mode: bridge3d.mode }));
    assert.deepEqual([run.seed, run.paused, run.mode], [21, false, 'assessment']);
    assert.ok(run.ships > 0);
    assert.equal(await page.isVisible('#phase'), false);
  });

  await step('training hint: clear of the controls on every station; the app bar keeps its row as the run starts', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    await open(page, `${srv.url}?area=istanbul&seed=4&no3d=1&mode=training&brief=1`);
    await ready(page);
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    const bar = () => page.evaluate(() => document.querySelector('.appbar').offsetHeight);
    const planning = await bar();
    assert.equal(await page.evaluate(() => bridge3d.phase), 'planning');
    assert.equal(await page.isVisible('#btn-begin'), true);
    assert.equal(await page.isVisible('#btn-pause'), false, 'nothing to pause before the start');
    await page.click('#brief-start');
    await page.waitForFunction(() => bridge3d.phase === 'run', null, { timeout: T(10000) });
    assert.equal(await page.isVisible('#btn-pause'), true);
    assert.equal(await bar(), planning, 'the bridge does not jump');
    await page.waitForSelector('#coach:not([hidden])', { timeout: T(20000) });
    for (const [width, height] of [[1024, 768], [1366, 768], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      for (const layout of ['bridge', 'ecdis', 'radar', 'gmdss']) {
        await page.click(`[data-layout-btn="${layout}"]`);
        // The hint of the moment may have gone by now: its card is what is measured, with its longest text.
        const covered = await page.evaluate(async () => {
          const card = document.querySelector('#coach');
          await new Promise((r) => setTimeout(r, 200));
          card.hidden = false;
          document.querySelector('#coach-text').textContent = 'A target will pass inside the CPA guide. Decide early which rule applies, then make an alteration large enough for her to see it (Rule 8(b)): a series of small ones is hard to read. TRIAL on the radar tries a course and speed against every target first.';
          const c = card.getBoundingClientRect(), hits = (q) => q.width && q.right > c.left + 1 && q.left < c.right - 1 && q.bottom > c.top + 1 && q.top < c.bottom - 1;
          return [...document.querySelectorAll('button, select, input, .radar-alerts')]
            .filter((el) => !card.contains(el) && !el.matches('.navtex-msg') && el.checkVisibility() && hits(el.getBoundingClientRect()))
            .map((el) => el.id || el.className || el.textContent.trim());
        });
        assert.deepEqual(covered, [], `${layout} at ${width} px`);
      }
    }
    await page.click('[data-layout-btn="bridge"]');
    await page.setViewportSize(size);
  });

  await step('training mode: a coaching hint and spoken alarms', async () => {
    await page.addInitScript(() => {
      const spoken = (globalThis.__spoken = []);
      Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, value: { speak: (u) => spoken.push(u.text), cancel() {} } });
    });
    await open(page, `${srv.url}?area=imazu&drill=1&seed=3&no3d=1&mode=training`);
    await ready(page);
    await page.waitForSelector('#coach:not([hidden])', { timeout: T(20000) });
    // The hint names the keys as set (here the defaults, ↑ and W ahead).
    assert.match(await page.textContent('#coach-text'), /Engine orders with ↑ \(or W\) and ↓ \(or S\)/, 'the Imazu case starts under way');
    assert.equal(await page.getAttribute('#coach', 'data-hint'), 'start');
    await page.click('#coach-ok');
    // The head-on Imazu case becomes a dangerous target once AIS and the radar picture settle.
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; while (s.time < 20 * 60 && !s.sensorTargets().some((t) => t.dangerous)) s.step(); s.paused = false; });
    await page.waitForFunction(() => globalThis.__spoken.some((t) => /^Alarm\. Dangerous target/.test(t)), null, { timeout: T(20000) });
    assert.ok(await page.evaluate(() => bridge3d.session.record.events.some((e) => e.kind === 'alert' && e.level === 'alarm')));
  });

  await step('debrief: criteria, encounters and the replay of the run', async () => {
    await page.evaluate(() => {
      const s = bridge3d.session;
      const end = s.time + 60;
      while (s.time < end && !s.result) s.step();
      if (!s.result) { const t = s.traffic.ships[0]; t.e = s.own.e; t.n = s.own.n + 40; s.step(); }
    });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.textContent('#result-title'), 'Collision');
    assert.equal(await page.locator('#criteria tr[data-crit]').count(), 7);
    assert.equal(await page.getAttribute('#criteria tr[data-crit="safe"]', 'data-pass'), 'false');
    assert.ok(await page.locator('#encounters li[data-outcome]').count() >= 1);
    const max = Number(await page.getAttribute('#replay-time', 'max'));
    assert.ok(max >= 400, `replay covers the run (${max} s)`);
    const st = await canvasStats(page, '#replay-canvas');
    assert.ok(st.colours > 4, `the replay draws (${st.colours} colours)`);
    await page.click('#replay-events li[data-kind="alert"] .jump');
    const at = await page.textContent('#replay-clock');
    assert.notEqual(at, await page.evaluate((m) => { const s = Math.round(m); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':'); }, max));
    // The VDR record and the bell book download.
    const [vdr] = await Promise.all([page.waitForEvent('download'), page.click('[data-vdr-export="json"]')]);
    assert.match(vdr.suggestedFilename(), /-vdr\.json$/);
    const rec = JSON.parse(readFileSync(await vdr.path(), 'utf8'));
    assert.equal(rec.format, 'bridge3d-vdr');
    assert.ok(rec.samples.length > 50 && rec.events.some((e) => e.kind === 'alert'), `${rec.samples.length} samples`);
    const [bell] = await Promise.all([page.waitForEvent('download'), page.click('[data-vdr-export="bell"]')]);
    assert.match(bell.suggestedFilename(), /-bell-book\.txt$/);
    assert.match(readFileSync(await bell.path(), 'utf8'), /^BELL BOOK {2}[\s\S]*\(run start\)/);
    // The blind replay: no ship's name and no score in it, and it opens in the viewer (New session's
    // "Open a blind replay…" puts the file in #blind-file), over the debrief here.
    const [blind] = await Promise.all([page.waitForEvent('download'), page.click('[data-vdr-export="blind"]')]);
    assert.match(blind.suggestedFilename(), /^blind-imazu-\d{6}\.json$/);
    const blindPath = await blind.path(), blindText = readFileSync(blindPath, 'utf8');
    const names = await page.evaluate(() => { const s = bridge3d.session; return [s.own.spec.name, s.shipLabel, ...[...s.record.ships.values()].map((v) => v.name)].filter((v) => v && v.length > 1); });
    assert.ok(names.length >= 2, names.join());
    // In any case: AIS gives the names in capitals.
    for (const name of names) assert.ok(!blindText.toLowerCase().includes(name.toLowerCase()), `the blind file names ${name}`);
    assert.ok(!/criteria|"score"|"seed"/.test(blindText));
    await page.setInputFiles('#blind-file', blindPath);
    await page.waitForSelector('#blind[open]', { timeout: T(10000) });
    assert.match(await page.textContent('#blind-mode'), /^Open sea: Imazu cases · \d\d:\d\d:\d\d of track · bridge3d \d/);
    const alertRow = page.locator('#blind-events li[data-kind="alert"]').first();
    assert.equal(await alertRow.getAttribute('data-later'), '');
    const bst = await canvasStats(page, '#blind-canvas');
    assert.ok(bst.colours > 4, `the blind replay draws (${bst.colours} colours)`);
    await alertRow.locator('.jump').click();
    assert.equal(await alertRow.getAttribute('data-later'), null);
    assert.match(await page.textContent('#blind-readout'), /^HDG \d{3}° · STW \d+\.\d kn · SOG \d+\.\d kn · Rudder .+ · \S/);
    await page.click('#blind .debrief-foot button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('#blind').open, null, { timeout: T(5000) });
    // Another file is not opened, and New session says why.
    await page.setInputFiles('#blind-file', { name: 'run-vdr.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'bridge3d-vdr', samples: [] })) });
    await page.waitForFunction(() => !document.querySelector('#blind-msg').hidden, null, { timeout: T(5000) });
    assert.match(await page.textContent('#blind-msg'), /^This is not a blind replay file/);
    assert.equal(await page.evaluate(() => document.querySelector('#blind').open), false);
    assert.ok(await page.evaluate(() => document.querySelector('#result').open));
    await page.click('#replay-play');
    assert.equal(await page.getAttribute('#replay-play', 'aria-pressed'), 'true');
    await page.waitForFunction((a) => document.querySelector('#replay-clock').textContent !== a, at, { timeout: T(5000) })
      .catch(async (e) => { throw new Error(`playing moves the replay on: ${await page.evaluate(() => JSON.stringify({ ...bridge3d.replay, view: null, d: bridge3d.session.record.duration, open: document.querySelector('#result').open }))} ${e.message}`); });
    await page.click('#btn-again');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.equal(await page.evaluate(() => bridge3d.session.seed), 3, 'run again keeps the seed');
    await page.click('#brief-start');
  });

  await step('Singapore Strait: from its inset on the start chart; the charted scheme, HSC to Batam, anchorages, chart and 3D; STRAITREP to VTIS West on 73', async () => {
    await open(page, `${srv.url}`);
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await page.waitForSelector('#area-chart.on-chart');
    assert.equal(await page.getAttribute('.area-card:has(input[value="singapore"])', 'class'), 'area-card far');
    await page.click('.area-card:has(input[value="singapore"])');
    assert.match(await page.textContent('#area-caption'), /Phillip Channel/);
    await drillTab(page, 'vts');
    await page.click('[data-choice="vts"] .choice[data-value="reports"]');
    await page.fill('input[name="seed"]', '3');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.match(await page.textContent('#briefing-tasks'), /STRAITREP.*Sector 7 to VTIS WEST on channel 73/);
    await startBriefed(page);
    await ready(page);
    const { hsc, anchored, ...s } = await page.evaluate(() => ({
      area: bridge3d.area.id, name: document.querySelector('#area-name').textContent, tss: bridge3d.area.chart.tss.source ?? 'charted',
      lanes: bridge3d.area.chart.tss.lanes.filter((l) => l.direction !== 'local').length,
      hsc: bridge3d.session.traffic.ships.filter((t) => t.hsc).length, anchored: bridge3d.session.traffic.ships.filter((t) => t.status === 'anchored').length
    }));
    assert.deepEqual(s, { area: 'singapore', name: 'Singapore Strait', tss: 'charted', lanes: 2 });
    assert.ok(hsc >= 1 && anchored >= 5, `${hsc} high-speed craft, ${anchored} anchored`);
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*OpenStreetMap.*GEBCO/i);
    await page.waitForFunction(() => bridge3d.radar.sweep > 200 || bridge3d.frames > 400, null, { timeout: T(60000) });
    const chart = await canvasStats(page, '#ecdis-panel canvas');
    assert.ok(chart.colours > 12, `chart colours ${chart.colours}`);
    const radar = await canvasStats(page, '#radar-canvas', true);
    assert.ok(radar.lit > 40, `radar echo pixels ${radar.lit}`);
    assert.equal(await page.evaluate(() => bridge3d.view3d?.failed), false);
    await shot(page, 'singapore-bridge.png');
    // In sector 7 from the start: the report to VTIS West on 73.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    await page.click('#dsc [data-page="rt"]');
    await page.click('#dsc [data-dsc="ch:73"]');
    await page.click('#dsc [data-dsc="tpl:vts"]');
    assert.match(await page.inputValue('#dsc .dsc-text'), /^VTIS WEST VTIS WEST, THIS IS .* STRAITREP REPORT, POSITION 01°0\d'N 103°3\d'E\. OVER\.$/);
    await page.click('#dsc [data-dsc="tx"]');
    await page.evaluate(() => { const s = bridge3d.session; const end = s.time + 20; while (s.time < end && !s.result) s.step(); });
    await page.waitForFunction(() => /VTIS WEST\. ROGER, REPORT RECEIVED/.test(document.querySelector('#dsc .dsc-log')?.textContent ?? ''), null, { timeout: T(5000) });
    await page.keyboard.press('Escape');
  });

  await step('Zhoushan fishing grounds: from its inset on the start chart; the fishing fleet in the briefing, the collision warning zones on the chart, pairs, trawlers and drift-netters', async () => {
    await open(page, `${srv.url}`);
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await page.waitForSelector('#area-chart.on-chart');
    assert.equal(await page.getAttribute('.area-card:has(input[value="zhoushan"])', 'class'), 'area-card far');
    await page.click('.area-card:has(input[value="zhoushan"])');
    assert.match(await page.textContent('#area-caption'), /fishing fleets.*pair trawlers/);
    await page.fill('input[name="seed"]', '3');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.match(await page.textContent('#briefing-tasks'), /through the fishing fleet.*Rule 18.*never pass between them/);
    assert.match(await page.textContent('#briefing-criteria'), /Through the fishing fleet: never between the two vessels of a pair trawler.*China MSA's guide/);
    await startBriefed(page);
    await ready(page);
    const s = await page.evaluate(() => {
      // The fleet's nearest vessels in the traffic, the rest on their tracks (js/fleet-agents.js).
      const ships = bridge3d.session.traffic.ships, fleet = [...ships.filter((t) => t.fleet), ...bridge3d.session.agents.visible];
      return {
        area: bridge3d.area.id, name: document.querySelector('#area-name').textContent,
        cautions: bridge3d.area.chart.cautions.length,
        fleet: fleet.length >= 50, pairs: fleet.some((t) => t.pair), nets: fleet.some((t) => t.gear?.kind === 'nets'),
        chinese: bridge3d.session.aisTargets().filter((x) => /^ZHE/.test(x.static.name)).every((x) => String(x.mmsi).startsWith('412'))
      };
    });
    assert.deepEqual(s, { area: 'zhoushan', name: 'Zhoushan Fishing Grounds', cautions: 3, fleet: true, pairs: true, nets: true, chinese: true });
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*OpenStreetMap.*GEBCO/i);
    assert.equal(await page.evaluate(() => bridge3d.view3d?.failed), false);
    // Her way through the fleet is watched (js/fleet-rules.js): the craft in the 10 NM square round her counted.
    await page.waitForFunction(() => bridge3d.session.fleetRules?.density > 0, null, { timeout: T(5000) });
    await shot(page, 'zhoushan-bridge.png');
    // The target filter (js/target-filter.js): off as it starts; on, sleeping targets beyond 3 NM are
    // hidden and counted, none dangerous or activated among them; the choice kept.
    assert.equal(await page.evaluate(() => bridge3d.hiddenTargets), 0);
    await page.click('.ec-instant [data-act="filter"]');
    await page.click('#ec-filter [data-filter="rangeNm"][value="3"]');
    await page.getByRole('switch', { name: 'Target filter' }).press('Space');
    await page.waitForFunction(() => bridge3d.hiddenTargets > 0, null, { timeout: T(5000) });
    assert.equal(await page.evaluate(() => {
      const chips = document.querySelectorAll('.filter-chip');
      return chips.length === 2 && [...chips].every((el) => el.offsetWidth && el.textContent === `FLT · ${bridge3d.hiddenTargets} HID`);
    }), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#ec-filter').hidden && document.activeElement.dataset.act === 'filter'), true);
    const flt = await page.evaluate(() => {
      const shown = new Set(bridge3d.shownTargets.map((t) => t.id));
      const gone = bridge3d.sensorTargets.filter((t) => !shown.has(t.id));
      return { kept: gone.every((t) => t.state === 'sleeping' && !t.dangerous && t.range > 3 * 1852), stored: JSON.parse(localStorage.getItem('bridge3d.targetFilter')).on };
    });
    assert.deepEqual(flt, { kept: true, stored: true });
    await page.evaluate(() => { bridge3d.setTargetFilter({ on: false }); localStorage.removeItem('bridge3d.targetFilter'); });
    await page.waitForSelector('.filter-chip:not([hidden])', { state: 'detached', timeout: T(5000) });
    // Stow nets in 3D: move within 1 NM of a stow-net group and check boat, stakes and marker flags.
    const hasStow = await page.evaluate(() => {
      const ss = bridge3d.session, g = ss.agents.groups.find((x) => x.gear?.kind === 'stow');
      if (!g) return false;
      const b = g.gear.bearing * Math.PI / 180;
      ss.own.e = g.ce - Math.sin(b) * 320;
      ss.own.n = g.cn - Math.cos(b) * 320;
      ss.own.heading = g.gear.bearing;
      ss.own.pose0 = null;
      ss.step(1.2);
      return true;
    });
    assert.ok(hasStow, 'a stow-net group in Zhoushan, seed 3');
    {
      await page.waitForFunction(() => bridge3d.view3d.gear.stowStakes > 0 && bridge3d.view3d.gear.stowFlags > 0, null, { timeout: T(5000) });
      const stow3d = await page.evaluate(() => ({
        boat: !!bridge3d.view3d.scene.scene.getObjectByName('stow_net'),
        stakes: bridge3d.view3d.gear.stowStakes > 0,
        flags: bridge3d.view3d.gear.stowFlags > 0
      }));
      assert.deepEqual(stow3d, { boat: true, stakes: true, flags: true });
    }
  });

  group = 4;
  await step('Mediterranean: from its inset on the start chart; a voyage, the chart drawn round her from the tiles, the frame moved, and the 3D', async () => {
    await open(page, `${srv.url}`);
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await page.waitForSelector('#area-chart.on-chart');
    // The first of the open waters, in their column beside the overview.
    await page.click('.area-card:has(input[value="med"])', { position: { x: 6, y: 6 } });
    assert.equal(await page.getAttribute('.area-card:has(input[value="med"])', 'class'), 'area-card');
    assert.equal(await page.evaluate(() => document.querySelector('#setup-form').elements.area.value), 'med');
    const [medBox, istBox] = [await page.locator('.area-card:has(input[value="med"])').boundingBox(), await page.locator('.area-card:has(input[value="istanbul"])').boundingBox()];
    assert.ok(medBox.x > istBox.x + istBox.width, 'the Mediterranean right of the overview');
    // A shared sea too: a multiplayer exercise's host picks its voyage; a station joining takes the host's.
    await page.selectOption('select[name="play"]', 'host');
    assert.equal(await page.isDisabled('input[name="area"][value="med"]'), false);
    assert.equal(await page.evaluate(() => document.querySelector('#setup-form').elements.area.value), 'med');
    assert.equal(await page.isVisible('select[name="voyage"]'), true);
    await page.selectOption('select[name="play"]', 'join');
    assert.equal(await page.isVisible('select[name="voyage"]'), false);
    await page.selectOption('select[name="play"]', 'solo');
    await page.click('.area-card:has(input[value="istanbul"])');
    assert.equal(await page.isVisible('select[name="voyage"]'), false);
    // Picking a voyage start on the Mediterranean basin selects both the Mediterranean and that voyage.
    const medPick = async (voyageId) => page.evaluate(async (id) => {
      const [{ startChartLayout, medVoyageGeometry, START_CHART, START_CHART_WIDE }, previews] = await Promise.all([
        import('./js/start-chart.js'),
        fetch('./data/areas/previews.json').then((r) => r.json())
      ]);
      // The long, low chart in a wide dialog, else the compact one: told by the canvas's shape.
      const rect = document.querySelector('#area-canvas').getBoundingClientRect();
      const S = Math.abs(rect.width / rect.height - START_CHART_WIDE.width / START_CHART_WIDE.height) < 0.05 ? START_CHART_WIDE : START_CHART;
      const L = startChartLayout(previews, S.width, S.height, S.overview);
      const g = medVoyageGeometry(previews, L).find((v) => v.id === id);
      return { x: rect.left + g.x * (rect.width / L.width), y: rect.top + g.y * (rect.height / L.height), label: g.label };
    }, voyageId);
    const heraklion = await medPick('free-heraklion');
    await page.mouse.move(heraklion.x, heraklion.y);
    assert.equal(await page.getAttribute('#area-chart', 'title'), heraklion.label);
    await page.mouse.click(heraklion.x, heraklion.y);
    assert.equal(await page.evaluate(() => document.querySelector('#setup-form').elements.area.value), 'med');
    assert.equal(await page.inputValue('select[name="voyage"]'), 'free-heraklion');
    assert.match(await page.textContent('#area-caption'), /whole Mediterranean.*not for navigation/);
    assert.equal(await page.isVisible('select[name="voyage"]'), true);
    // Clicking another start on the basin updates the select and hover cursor.
    const marseille = await medPick('free-marseille');
    await page.mouse.move(marseille.x, marseille.y);
    assert.equal(await page.getAttribute('#area-chart', 'title'), marseille.label);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.area-card[data-area="med"]')).cursor), 'pointer');
    await page.mouse.click(marseille.x, marseille.y);
    assert.equal(await page.inputValue('select[name="voyage"]'), 'free-marseille');
    // Clicking Gibraltar picks the first Gibraltar passage and repeated clicks cycle Gibraltar voyages.
    const gibraltar = await medPick('gibraltar-portsaid');
    await page.mouse.click(gibraltar.x, gibraltar.y);
    assert.equal(await page.inputValue('select[name="voyage"]'), 'gibraltar-portsaid');
    await page.mouse.click(gibraltar.x, gibraltar.y);
    assert.equal(await page.inputValue('select[name="voyage"]'), 'gibraltar-canakkale');
    await page.selectOption('select[name="voyage"]', 'gibraltar-portsaid');
    await page.fill('input[name="seed"]', '5');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.match(await page.textContent('#briefing-objective'), /Make the passage: Gibraltar to Port Said, some [\d,]+ nm/);
    await startBriefed(page);
    await ready(page);
    await page.waitForFunction(() => bridge3d.radar.sweep > 100 || bridge3d.frames > 300, null, { timeout: T(60000) });
    const s = await page.evaluate(() => {
      const a = bridge3d.area, r = bridge3d.ecdis.state.plan.route;
      return {
        area: a.id, name: document.querySelector('#area-name').textContent, tiles: a.basin.tiles.size > 0,
        land: a.chart.land.length > 0, lights: a.chart.lights.some((l) => l.name), plan: r?.waypoints.length >= a.voyage.route.length - 1,
        failed: bridge3d.view3d?.failed
      };
    });
    assert.deepEqual(s, { area: 'med', name: 'Mediterranean Sea', tiles: true, land: true, lights: true, plan: true, failed: false });
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*GEBCO.*OpenStreetMap/i);
    const chart = await canvasStats(page, '#ecdis-panel canvas');
    assert.ok(chart.colours > 8, `chart colours ${chart.colours}`);
    await shot(page, 'med-bridge.png');
    // The overview ranges: out to 768 NM the whole basin, its coarse chart round the window; then back.
    const [r0, rev0] = await page.evaluate(() => [bridge3d.ecdis.state.rangeIndex, bridge3d.area.chart.rev]);
    await page.evaluate(() => { for (let k = 0; k < 20 && bridge3d.ecdis.state.rangeIndex < 12; k++) document.querySelector('#ecdis-panel [data-act="zoomOut"]').click(); });
    const g0 = await page.evaluate(() => bridge3d.frames);
    await page.waitForFunction((f) => bridge3d.frames >= f + 2, g0, { timeout: T(10000) });
    await page.waitForFunction(() => /768 NM/.test(document.querySelector('#ecdis-panel [data-out="range"]').textContent), null, { timeout: T(10000) });
    const basin = await page.evaluate(() => { const w = bridge3d.area.wideChart(1500 * 1852); return { land: w.land.length > 100, lights: w.lights.every((l) => l.major) }; });
    assert.deepEqual(basin, { land: true, lights: true });
    assert.ok((await canvasStats(page, '#ecdis-panel canvas')).colours > 4);
    await page.evaluate((r) => { for (let k = 0; k < 20 && bridge3d.ecdis.state.rangeIndex > r; k++) document.querySelector('#ecdis-panel [data-act="zoomIn"]').click(); }, r0);
    // The range is the chart's own: neither it nor the 3D world built from it drawn again.
    assert.deepEqual(await page.evaluate(() => [bridge3d.ecdis.state.rangeIndex, bridge3d.area.chart.rev]), [r0, rev0]);
    // Off Cap Bon: the frame moves there, the tiles come and the chart is drawn again; the 3D follows.
    const rev = await page.evaluate(() => bridge3d.area.chart.rev);
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; s.rebase(37.2, 11.2); });
    await page.waitForFunction((rev) => {
      // The tile of 37°N 011°E (js/areas/med.js MED_BOX: from 30°N 006°30′W, 43 one-degree columns).
      const a = bridge3d.area, [r, c] = [Math.floor(37.2 - 30), Math.floor(11.2 + 6.5)];
      return a.chart.rev > rev + 1 && a.basin.tiles.has(r * 43 + c);
    }, rev, { timeout: T(20000) });
    await page.waitForTimeout(T(500));
    const moved = await page.evaluate(() => ({ origin: bridge3d.area.chart.origin, lights: bridge3d.area.chart.lights.length, failed: bridge3d.view3d?.failed }));
    // The frame's origin is put on the rebase grid (js/rebase.js), within a tenth of a degree of where asked.
    assert.ok(Math.abs(moved.origin.lat - 37.2) < 0.1 && Math.abs(moved.origin.lon - 11.2) < 0.1 && moved.lights > 5 && moved.failed === false, JSON.stringify(moved));
    assert.ok((await canvasStats(page, '#ecdis-panel canvas')).colours > 8);
    // Her voyage log (js/voyage.js), kept in latitude and longitude through the move; in the debrief, and exported.
    const vlog = await page.evaluate(() => { const v = bridge3d.voyage; return { on: v?.session === bridge3d.session, fixes: v?.fixes, nm: v?.distanceNm, voyage: v?.voyage.id }; });
    assert.ok(vlog.on && vlog.fixes >= 1 && vlog.nm < 5 && vlog.voyage === 'gibraltar-portsaid', JSON.stringify(vlog));
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]');
    assert.equal(await page.isVisible('#voyage-sec'), true);
    assert.match(await page.textContent('#voyage-summary'), /^Passage: Gibraltar to Port Said: \d+\.\d NM in \d+ h \d\d min, average [\d.]+ kn, \d+% of the passage made good\./);
    const [gpx] = await Promise.all([page.waitForEvent('download'), page.click('[data-voyage-export="gpx"]')]);
    assert.match(gpx.suggestedFilename(), /\.gpx$/);
    const gpxText = readFileSync(await gpx.path(), 'utf8');
    assert.match(gpxText, /<gpx version="1\.1"[^>]*>[\s\S]*<trkpt lat="3\d(\.\d+)?" lon="-?\d+(\.\d+)?"><time>\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ<\/time>/);
    const [txt] = await Promise.all([page.waitForEvent('download'), page.click('[data-voyage-export="txt"]')]);
    assert.match(readFileSync(await txt.path(), 'utf8'), /^Voyage log — .+\nPassage: Gibraltar to Port Said\nBegan Day 1 \d{4} UTC/);
    // An export the storage will not give back whole: said beside the buttons, nothing downloaded.
    let more = 0;
    const count = () => { more++; };
    page.on('download', count);
    await page.evaluate(() => { const v = bridge3d.voyage; v.realTrack = v.track; v.track = async () => { throw new Error('read refused'); }; });
    await page.click('[data-voyage-export="gpx"]');
    await page.waitForSelector('#voyage-export-msg:not([hidden])', { timeout: T(5000) });
    assert.match(await page.textContent('#voyage-export-msg'), /could not be read back/);
    assert.equal(await page.evaluate(() => { const r = document.querySelector('#voyage-export-msg').getBoundingClientRect(); return document.querySelector('#voyage-sec').contains(document.elementFromPoint(r.left + 2, r.top + r.height / 2)); }), true);
    // Part of it lost from the storage (a newer page took it): not 'try again'.
    await page.evaluate(() => { bridge3d.voyage.track = async () => { throw Object.assign(new Error('lost'), { lost: true }); }; });
    await page.click('[data-voyage-export="gpx"]');
    await page.waitForFunction(() => /cannot be exported whole/.test(document.querySelector('#voyage-export-msg').textContent), null, { timeout: T(5000) });
    assert.doesNotMatch(await page.textContent('#voyage-export-msg'), /Try the export again/);
    page.off('download', count);
    assert.equal(more, 0);
    // Her chunk stored, then the database wanted by a newer version: the voyage read into memory, the export whole.
    const kept = await page.evaluate(async () => {
      const v = bridge3d.voyage;
      v.track = v.realTrack;
      await v.end();
      const fixes = v.fixes;
      await new Promise((res, rej) => {
        const r = indexedDB.open('bridge3d-voyage', 2);
        r.onsuccess = () => { r.result.close(); res(); };
        r.onerror = () => rej(r.error);
      });
      const again = await v.track();
      await new Promise((res) => { const d = indexedDB.deleteDatabase('bridge3d-voyage'); d.onsuccess = d.onerror = d.onblocked = res; });
      return { fixes, again: again.length };
    });
    assert.ok(kept.fixes >= 1 && kept.again === kept.fixes, JSON.stringify(kept));
    const [gpx2] = await Promise.all([page.waitForEvent('download'), page.click('[data-voyage-export="gpx"]')]);
    assert.equal((readFileSync(await gpx2.path(), 'utf8').match(/<trkpt /g) ?? []).length, kept.fixes);
    assert.equal(await page.isHidden('#voyage-export-msg'), true);
    await page.click('#result form[method="dialog"] button');
  });

  group = 2;
  await step('Dover Strait: from its inset on the start chart; the tide in the briefing, the stream turning with it, CALDOVREP to Dover Coastguard on 11', async () => {
    await open(page, `${srv.url}`);
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await page.waitForSelector('#area-chart.on-chart');
    assert.equal(await page.getAttribute('.area-card:has(input[value="dover"])', 'class'), 'area-card far');
    await page.click('.area-card:has(input[value="dover"])');
    assert.match(await page.textContent('#area-caption'), /CALDOVREP.*tide/);
    await drillTab(page, 'vts');
    await page.click('[data-choice="vts"] .choice[data-value="reports"]');
    await page.fill('input[name="seed"]', '3');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.match(await page.textContent('#briefing-conditions'), /Tide(Springs|Neaps): HW Dover \d{4} UTC/);
    assert.match(await page.textContent('#briefing-tasks'), /Work the tide.*Varne/);
    assert.match(await page.textContent('#briefing-tasks'), /CALDOVREP.*DOVER COASTGUARD on channel 11/);
    await startBriefed(page);
    await ready(page);
    const s = await page.evaluate(() => {
      const ss = bridge3d.session, o = ss.own, hw = ss.tide.hwS, at = (t) => { ss.tideClock.t = t; return ss.own.env.current(o.e, o.n); };
      const flood = at(hw + 7200), ebb = at(hw - 4 * 3600), t0 = ss.time;
      ss.tideClock.t = t0;
      return {
        area: bridge3d.area.id, name: document.querySelector('#area-name').textContent,
        lanes: bridge3d.area.chart.tss.lanes.filter((l) => l.direction !== 'local').length,
        ferries: ss.traffic.ships.filter((t) => t.spec.type === 'ferry').length,
        turns: flood[1] > 0 && ebb[1] < 0
      };
    });
    assert.deepEqual(s, { area: 'dover', name: 'Dover Strait', lanes: 2, ferries: 2, turns: true });
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*OpenStreetMap.*EMODnet/i);
    assert.equal(await page.evaluate(() => bridge3d.view3d?.failed), false);
    await shot(page, 'dover-bridge.png');
  });

  group = 4;
  await step('man overboard: the drill from a link, the MOB mark, the rescue boat and the debrief', async () => {
    await open(page, `${srv.url}?area=imazu&drill=1&seed=7&no3d=1&mode=assessment&mob=drill`);
    await ready(page);
    assert.equal(await page.isHidden('#mob-block'), true, 'the panel waits for the fall');
    await page.evaluate(() => { const s = bridge3d.session; s.traffic.ships.length = 0; while (s.mob.state === 'idle' && s.time < 400) s.step(); });
    await page.waitForSelector('#mob-block:not([hidden])', { timeout: T(10000) });
    assert.match(await page.textContent('#mob-status'), /Person in the water/);
    await page.waitForFunction(() => [...document.querySelectorAll('[data-alert="mob"]')].length > 0, null, { timeout: T(10000) });
    // Too fast for the boat: refused, with the reason.
    await page.click('#btn-boat');
    await page.waitForFunction(() => /Too fast to launch/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: T(5000) });
    await page.keyboard.press('o');
    await page.waitForSelector('#btn-mob[data-set]', { timeout: T(5000) });
    await page.waitForFunction(() => /^\d{3}\.\d° \d+\.\d\d NM$/.test(document.querySelector('[data-out="mob"]')?.textContent ?? ''), null, { timeout: T(5000) });
    // A Williamson turn, then stop and launch.
    await page.evaluate(() => {
      const s = bridge3d.session, side = s.mob.side, h0 = s.mob.h0;
      const d = (b) => ((b - h0) % 360 + 540) % 360 - 180;
      const until = (c) => { const end = s.time + 1500; while (!c() && s.time < end && !s.result) s.step(); };
      s.setHelm(side * 35); until(() => side * d(s.own.heading) >= 60);
      s.setHelm(-side * 35); until(() => Math.abs(d(s.own.heading - 180)) <= 20);
      s.setHelm(0); s.setTelegraph(0); until(() => s.sensors().stw <= 5);
    });
    await page.click('#btn-boat');
    await page.waitForFunction(() => bridge3d.session.mob.boat.state !== 'stowed', null, { timeout: T(5000) });
    await page.waitForSelector('#btn-boat:disabled', { timeout: T(5000) });
    await page.evaluate(() => { const s = bridge3d.session; const end = s.time + 3600; while (!s.result && s.time < end) s.step(); });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.textContent('#result-title'), 'Person recovered');
    for (const id of ['mob-mark', 'mob-rudder', 'mob-turn', 'mob-recovered']) assert.ok(await page.locator(`#criteria tr[data-crit="${id}"]`).count(), id);
    assert.equal(await page.getAttribute('#criteria tr[data-crit="mob-turn"]', 'data-pass'), 'true');
    assert.equal(await page.locator('#criteria tr[data-crit="done"]').count(), 0);
    await page.keyboard.press('Escape');
  });

  await step('anchors: the drill from a link, the forecastle panel, let go, brought up and the debrief', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&anchor=drill`);
    await ready(page);
    await page.waitForSelector('#anchor-block:not([hidden])', { timeout: T(10000) });
    assert.match(await page.textContent('#anchor-berth'), /^\d{3}° \d+\.\d\d NM · \d+ m · guide \d+ sh$/);
    // Up to the berth from down-wind, slowly.
    await page.evaluate(() => {
      const s = bridge3d.session, b = s.anchorBerth;
      s.traffic.ships.length = 0;
      const to = (s.own.env.windFrom + 180) * Math.PI / 180;
      s.own.e = b.e + Math.sin(to) * 300; s.own.n = b.n + Math.cos(to) * 300;
      s.own.heading = s.own.env.windFrom; s.own.speed = 1.5 * 0.514444; s.setTelegraph(0);
    });
    await page.click('#anchor-block [data-anchor="standBy"]');
    await page.evaluate(() => { const s = bridge3d.session; const end = s.time + 120; while (s.time < end) s.step(); s.setTelegraph(-1); while (s.sensors().stw > 0.1 && s.time < end + 600) s.step(); s.setTelegraph(0); });
    await page.waitForFunction(() => /Ready to let go/.test(document.querySelector('#anchor-port')?.textContent ?? ''), null, { timeout: T(5000) });
    await page.click('#anchor-block [data-anchor="letGo"]');
    await page.waitForFunction(() => bridge3d.session.anchors.anchors.port.state !== 'ready', null, { timeout: T(5000) });
    // Lay the cable out astern, then wait for the drill to end.
    await page.evaluate(() => {
      const s = bridge3d.session, a = s.anchors.anchors.port, end = s.time + 3 * 3600;
      s.setTelegraph(-1); while (a.out < a.target - 0.5 && s.time < end) s.step(); s.setTelegraph(0);
      while (!s.result && s.time < end) s.step();
    });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.textContent('#result-title'), 'Brought up at anchor');
    for (const id of ['anchor-sog-port', 'anchor-scope', 'anchor-berth', 'anchor-held']) assert.ok(await page.locator(`#criteria tr[data-crit="${id}"]`).count(), id);
    assert.equal(await page.getAttribute('#criteria tr[data-crit="anchor-held"]', 'data-pass'), 'true');
    assert.equal(await page.locator('#criteria tr[data-crit="done"]').count(), 0);
    await page.keyboard.press('Escape');
  });

  await step('berthing: the drill from a link, the tugs panel and the thruster keys, a tug made fast, alongside and the debrief', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&berth=drill`);
    await ready(page);
    assert.match(await page.evaluate(() => bridge3d.session.record.events.find((e) => /^Berth her/.test(e.text))?.text ?? ''), /^Berth her port side to at Haydarpaşa/);
    await page.keyboard.press('i');
    await page.waitForSelector('#tug-block:not([hidden])', { timeout: T(5000) });
    assert.equal(await page.locator('#tug-rows [data-tug]').count(), 2);
    assert.equal(await page.locator('#tug-rows [data-tug="fore"] [data-tug-order="push"]:disabled').count(), 2, 'no push before she is fast');
    await page.click('#tug-rows [data-tug="fore"] [data-tug-order="fast"]');
    await page.waitForFunction(() => /make fast on the starboard bow/.test(document.querySelector('#tug-report')?.textContent ?? ''), null, { timeout: T(10000) });
    await page.keyboard.press('z');
    await page.keyboard.press('z');
    await page.waitForFunction(() => document.querySelector('#tug-thruster-out')?.textContent === '50% port', null, { timeout: T(5000) });
    assert.equal(await page.evaluate(() => bridge3d.session.own.thruster), -0.5);
    await page.keyboard.press('c');
    await page.keyboard.press('c');
    await page.waitForFunction(() => document.querySelector('#tug-thruster-out')?.textContent === 'Stop', null, { timeout: T(5000) });
    // Laid alongside, port side to and stopped: the drill is over after the guide's minute.
    await page.evaluate(() => {
      const s = bridge3d.session, [ae, an, be, bn] = s.area.chart.berths[0].quay, L = Math.hypot(be - ae, bn - an);
      const ue = (be - ae) / L, un = (bn - an) / L, off = 1.7 + s.own.spec.B / 2;
      s.traffic.ships.length = 0;
      Object.assign(s.own, { heading: (Math.atan2(ue, un) * 180 / Math.PI + 360) % 360, e: ae + ue * L / 2 + un * off, n: an + un * L / 2 - ue * off, speed: 0, rot: 0, drift: [0, 0] });
      s.setTelegraph(0); s.own.engine = 0; s.own.env.windKn = 0;
      const end = s.time + 300;
      while (!s.result && s.time < end) s.step();
    });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.textContent('#result-title'), 'Alongside');
    for (const id of ['berth-fast', 'berth-time', 'berth-tugs', 'berth-thruster']) assert.ok(await page.locator(`#criteria tr[data-crit="${id}"]`).count(), id);
    assert.equal(await page.getAttribute('#criteria tr[data-crit="berth-fast"]', 'data-pass'), 'true');
    assert.equal(await page.locator('#criteria tr[data-crit="done"]').count(), 0);
    await page.keyboard.press('Escape');
  });

  await step('echo sounder: the setup drill from a link, the drawer, the controls, the echogram and the debrief', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&sounder=drill`);
    await ready(page);
    await page.waitForSelector('#sounder:not([hidden])', { timeout: T(10000) });
    assert.equal(await page.getAttribute('#btn-sounder', 'aria-pressed'), 'true');
    await page.evaluate(() => { const s = bridge3d.session; s.traffic.ships.length = 0; const end = s.time + 30; while (s.time < end) s.step(); });
    // As the last watch left it: feet, the surface and the alarm off.
    await page.waitForFunction(() => document.querySelector('#snd-unit')?.textContent === 'ft', null, { timeout: T(5000) });
    assert.equal(await page.textContent('#snd-ref'), 'DBS');
    // Set it up from the briefing's figures, by the drawer's keys and fields.
    const x = await page.evaluate(() => { const S = bridge3d.session.sounder; return { keel: S.xdcr.keel, draft: S.static.fwd }; });
    await page.click('#sounder [data-snd="unit:m"]');
    await page.click('#sounder [data-snd="ref:DBK"]');
    await page.fill('#sounder [data-snd-input="keel"]', String(x.keel));
    await page.press('#sounder [data-snd-input="keel"]', 'Enter');
    await page.fill('#sounder [data-snd-input="draft"]', x.draft.toFixed(2));
    await page.press('#sounder [data-snd-input="draft"]', 'Enter');
    await page.click('#sounder [data-snd="range:auto"]');
    for (let i = 0; i < 9; i++) await page.click('#sounder [data-snd="gain:5"]');
    await page.click('#sounder [data-snd="alarmOn"]');
    await page.fill('#sounder [data-snd-input="alarmAt"]', '2');
    await page.press('#sounder [data-snd-input="alarmAt"]', 'Enter');
    await page.evaluate(() => { const s = bridge3d.session; const end = s.time + 30; while (s.time < end) s.step(); });
    const tasks = await page.evaluate(() => bridge3d.session.sounder.tasks.filter((t) => !t.ok).map((t) => t.id));
    assert.deepEqual(tasks, []);
    await page.waitForFunction(() => /^\d+\.\d$/.test(document.querySelector('#snd-depth')?.textContent ?? ''), null, { timeout: T(5000) });
    assert.equal(await page.textContent('#snd-ref'), 'DBK');
    const gram = await canvasStats(page, '#sounder .snd-gram', true);
    assert.ok(gram.colours > 4 && gram.lit > 0, JSON.stringify(gram));
    await shot(page, 'sounder.png');
    // U closes it and opens it again; the conning panel's DEPTH opens it too.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('u');
    await page.waitForSelector('#sounder[hidden]', { state: 'attached', timeout: T(5000) });
    await page.click('#ro-depth');
    await page.waitForSelector('#sounder:not([hidden])', { timeout: T(5000) });
    // A shallow alarm set deeper than the water sounds, and the drawer's ACK acknowledges it.
    await page.evaluate(() => { bridge3d.session.sounder.set('alarmAt', 400); const s = bridge3d.session; const end = s.time + 3; while (s.time < end) s.step(); });
    await page.waitForSelector('#sounder[data-alarm]', { timeout: T(5000) });
    await page.waitForFunction(() => bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'depth-alarm' && a.state === 'unack'), null, { timeout: T(5000) });
    assert.equal(await page.getAttribute('#sounder', 'data-alarm'), 'unack');
    await page.click('#snd-ack');
    await page.waitForFunction(() => !bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'depth-alarm' && a.state === 'unack'), null, { timeout: T(5000) });
    // Acknowledged, steady while the depth is still short of it.
    await page.waitForSelector('#sounder[data-alarm="ack"]', { timeout: T(5000) });
    await page.evaluate(() => { bridge3d.session.sounder.set('alarmAt', 2); const s = bridge3d.session; const end = s.time + 5; while (s.time < end) s.step(); });
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.getAttribute('#criteria tr[data-crit="sounder-setup"]', 'data-pass'), 'true');
    await page.keyboard.press('Escape');
  });

  await step('steering gear test: the setup drill from a link, the pumps, the steering gear room and the report', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&steer=test`);
    await ready(page);
    assert.equal(await page.isVisible('#steer-gear'), true);
    // She lies stopped: the telegraph at stop and no way on her (the ship model leaves a trace of speed).
    assert.deepEqual(await page.evaluate(() => [bridge3d.session.own.telegraph, Math.abs(bridge3d.session.own.speed) < 0.05, bridge3d.session.steerTest.drill]), [0, true, true]);
    assert.match(await page.textContent('#steer-test-line'), /^Pump 1 alone — · Pump 2 alone — · Both pumps —\. Still to do:/);
    // Pump 2 stopped: the button and the gear.
    await page.click('#steer-gear [data-pump="1"]');
    await page.waitForFunction(() => document.querySelector('#steer-gear [data-pump="1"]').getAttribute('aria-pressed') === 'false');
    assert.deepEqual(await page.evaluate(() => bridge3d.session.faults.pumps), [true, false]);
    await page.click('#steer-gear [data-sg="call"]');
    assert.match(await page.evaluate(() => bridge3d.session.steerTest.report), /^Steering gear room: rudder midships by the local indicator, pump 1 running\./);
    // No report before the three runs are timed; then one, kept.
    assert.equal(await page.isDisabled('#steer-gear [data-sg="ready"]'), true);
    await page.evaluate(() => Object.assign(bridge3d.session.steerTest.runs, { p1: 54, p2: 90, both: 33 }));
    await page.waitForFunction(() => !document.querySelector('#steer-gear [data-sg="slow2"]').disabled);
    await page.click('#steer-gear [data-sg="slow2"]');
    assert.equal(await page.evaluate(() => bridge3d.session.steerTest.verdict), 'slow2');
    await page.waitForFunction(() => document.querySelector('#steer-gear [data-sg="ready"]').disabled);
    assert.match(await page.textContent('#steer-test-line'), /^Reported: Pump 2 slow\./);
  });

  await step('watch handover: the handover, the checks, a query, the takeover and the debrief rows', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&handover=on`);
    await ready(page);
    assert.equal(await page.isVisible('#handover'), true);
    assert.equal(await page.locator('#handover-said li').count(), 6);
    const wrong = await page.evaluate(() => bridge3d.session.handover.wrong);
    // Query what does not agree (or the course when nothing does): the second officer answers below.
    await page.selectOption('#handover-query', wrong ?? 'course');
    await page.click('#handover [data-handover="query"]');
    await page.waitForSelector('#handover-said li.answer');
    assert.match(await page.textContent('#handover-said li.answer'), wrong ? /^You are right/ : /agrees/);
    // Fold shows what is under it; Open brings the handover back.
    await page.click('#handover [data-handover="fold"]');
    assert.equal(await page.isVisible('#handover-checks'), false);
    assert.equal(await page.isVisible('#handover [data-handover="take"]'), true);
    await page.click('#handover [data-handover="fold"]');
    assert.equal(await page.getAttribute('#handover [data-handover="fold"]', 'aria-expanded'), 'true');
    for (const box of await page.locator('#handover-checks input').all()) await box.check();
    assert.equal(await page.locator('#handover-checks input:disabled').count(), await page.locator('#handover-checks input').count());
    await page.click('#handover [data-handover="take"]');
    await page.waitForSelector('#handover', { state: 'hidden' });
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['handover-checks', 'handover-query', 'handover-time']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await page.keyboard.press('Escape');
  });

  await step("compass error: the sun's bearing, the error in the book, the gyro corrected and the debrief rows", async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&compass=sun`);
    await ready(page);
    assert.equal(await page.isVisible('#compass'), true);
    await page.click('#compass [data-compass="obs"]');
    await page.waitForSelector('#compass-obs li');
    const line = await page.textContent('#compass-obs li');
    const m = line.match(/the sun by the gyro (\d{3}\.\d)°, its true azimuth (\d{3}\.\d)°/);
    assert.ok(m, line);
    const err = Math.round((((Number(m[1]) - Number(m[2]) + 540) % 360) - 180) * 10) / 10;
    await page.fill('#compass-err', Math.abs(err).toFixed(1));
    await page.selectOption('#compass-hl', err > 0 ? 'high' : 'low');
    await page.click('#compass [data-compass="book"]');
    await page.waitForSelector('#compass-book li');
    assert.match(await page.textContent('#compass-book li'), new RegExp(`^Book: ${Math.abs(err).toFixed(1).replace('.', '\\.')}° ${err > 0 ? 'HIGH' : 'LOW'}`));
    await page.fill('#compass-corr', Math.abs(err).toFixed(1));
    await page.selectOption('#compass-corr-hl', err > 0 ? 'high' : 'low');
    await page.click('#compass [data-compass="corr"]');
    assert.ok(Math.abs(await page.evaluate(() => bridge3d.session.own.gyroErr)) <= 0.11);
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['compass-found', 'compass-time', 'compass-corr']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await page.keyboard.press('Escape');
  });

  group = 3;
  await step('heavy weather: roll in a storm, try a course on the polar and steer clear', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      for (const light of ['day', 'night']) {
        await open(page, `${srv.url}?area=ocean&seed=7&layout=window&heavyweather=drill&daylight=${light}&voice=off`);
        await ready(page);
        await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
        const frames = await page.evaluate(() => {
          const s = bridge3d.session;
          s.paused = true;
          while (!s.result && s.time < 34.75) s.step();
          if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click();
          return bridge3d.view3d.renders;
        });
        await page.waitForFunction(n => bridge3d.view3d.renders > n + 1 && document.querySelector('#hw-course').textContent.includes('1:1'), frames, { timeout: T(15000) });
        assert.ok(await page.isVisible('#hw-level'));
        assert.match(await page.textContent('#c-periods'), /15\.2 \/ /);
        await page.locator('#hw-polar').click({ position: { x: 194, y: 77 } });
        await page.waitForFunction(() => document.querySelector('#hw-trial').textContent.includes('Outside shading'), null, { timeout: T(8000) });
        await shot(page, `heavy-weather-${light}.png`);
        if (light === 'night') continue;
        await page.click('#hw-fold');
        assert.equal(await page.isVisible('#hw-polar'), false);
        assert.ok(await page.evaluate(() => {
          const s = bridge3d.session;
          while (!s.result && s.time < 100) s.step();
          s.steering.turnBy(-55);
          while (!s.result && s.time < 450 && !s.heavyweather.clear) s.step();
          return s.heavyweather.clear;
        }));
        await tool(page, '#btn-debrief');
        await page.waitForSelector('#result[open]', { timeout: T(20000) });
        assert.equal(await page.getAttribute('#criteria tr[data-crit="heavy-action"]', 'data-pass'), 'true');
        assert.match(await page.textContent('#criteria tr[data-crit="heavy-seas"]'), /slams/);
        await page.keyboard.press('Escape');
      }
      // On a shorter ship, see the sea come in over the bow without a drill running.
      await open(page, `${srv.url}?area=ocean&ship=coaster&sea=high&seed=16&layout=window&daylight=day&voice=off`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
      const frames = await page.evaluate(() => {
        const s = bridge3d.session;
        s.paused = true;
        while (!s.result && s.time < 79.5) s.step();
        bridge3d.view3d.setLook({ yaw: 0, pitch: -8, fov: 36 });
        if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click();
        return bridge3d.view3d.renders;
      });
      await page.waitForFunction(n => bridge3d.view3d.renders > n + 4, frames, { timeout: T(20000) });
      assert.ok(await page.evaluate(() => bridge3d.session.heavyweather.wash > 0));
      await shot(page, 'heavy-weather-bow.png');
    } finally { await page.setViewportSize(size); }
  });
  group = 4;

  await step('a small craft in a storm: her eye stays in her wheelhouse, and the sea out of it', async () => {
    for (const fx of ['full', 'lite']) {
      await open(page, `${srv.url}?area=ocean&ship=motorboat&sea=high&seed=16&layout=window&daylight=day&voice=off&fx=${fx}`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(20000) });
      // Pressed 8 m down, she is on the sea as it is drawn all the time: through its troughs, under its mean level, and its crests.
      const r = await page.evaluate(async (ms) => {
        const { sampleDrawnSea } = await import('./js/mob3d.js');
        const { scene } = bridge3d.view3d, { THREE, camera } = scene, h = bridge3d.session.heavyweather;
        const cabin = scene.scene.getObjectByName('wheelhouse'), at = new THREE.Vector3(), sea = {};
        const water = scene.scene.children.find((o) => o.material?.uniforms?.uDeep && o.material.uniforms.uWaves).material.uniforms;
        const out = { looks: 0, off: 0, least: Infinity, low: Infinity, high: -Infinity };
        bridge3d.session.paused = true;
        for (const end = performance.now() + ms; performance.now() < end && !(out.low < 1 && out.high > 3);) {
          for (let i = 0; i < 3; i++) bridge3d.session.step();
          h.prev.heave = h.m.heave = -8;
          const n = bridge3d.view3d.renders;
          while (bridge3d.view3d.renders === n) await new Promise(requestAnimationFrame);
          cabin.getWorldPosition(at);
          sampleDrawnSea(at.x, at.z, water.uTime.value, bridge3d.session.sea.chop, scene.lite, at.x, at.z, true, sea);
          out.looks++;
          out.off = Math.max(out.off, camera.position.distanceTo(at));
          out.least = Math.min(out.least, at.y - sea.h);
          out.low = Math.min(out.low, at.y); out.high = Math.max(out.high, at.y);
        }
        return out;
      }, T(20000));
      assert.ok(r.low < 1 && r.high > 3, `${fx}: down in a trough and up on a crest: ${JSON.stringify(r)}`);
      assert.ok(r.off < 0.02, `${fx}: the eye with the wheelhouse: ${JSON.stringify(r)}`);
      assert.ok(r.least > 1.8, `${fx}: the sea under her floor: ${JSON.stringify(r)}`);
    }
  });

  await step('celestial navigation: the index error, three stars at twilight, the fix plotted on the ECDIS; the sextant in the 3D window', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&celestial=stars`);
    await ready(page);
    assert.equal(await page.isVisible('#celestial'), false, 'not in a strait');
    await open(page, `${srv.url}?area=med&voyage=free-heraklion&seed=7&no3d=1&celestial=stars`);
    await ready(page);
    assert.equal(await page.isVisible('#celestial'), true);
    // The sextant's drum on one line: four steps down, the reading, four steps up (+1° once wrapped alone).
    assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll('#celestial .cel-drum > button')].map((b) => Math.round(b.getBoundingClientRect().top))).size), 1, 'the drum on one line');
    assert.equal(await page.evaluate(() => bridge3d.session.faults.dr), true, 'the GNSS lost');
    // Stopped, with the strait to herself: the sights, not the passage.
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.traffic.ships.length = 0; });
    // The index error: the reflected horizon brought into line, read off the drum.
    const ie = await page.evaluate(() => bridge3d.session.celestial.ie);
    assert.match(await page.textContent('#cel-glass'), /The reflected horizon (\d+\.\d′ (above|below) the horizon|on the horizon)/);
    await page.evaluate((v) => bridge3d.session.celestial.setReading(v), ie);
    await page.click('#celestial [data-cel="ie"]');
    assert.match(await page.textContent('#cel-dr'), /index error \d\.\d′ (ON|OFF) the arc/);
    // Ten minutes on, the stars are out: three of them, spread round the sky.
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; while (s.time < 600) s.step(); s.paused = false; });
    await page.evaluate(() => { const el = document.querySelector('#cel-pick'); el.dataset.at = ''; el.blur(); });
    await page.waitForFunction(() => document.querySelectorAll('#cel-pick option').length >= 4, null, { timeout: T(5000) });
    const picks = await page.evaluate(() => {
      const opts = [...document.querySelectorAll('#cel-pick option')].slice(1).filter((o) => o.value !== 'Unknown star').map((o) => ({ v: o.value, zn: parseFloat(o.textContent.split('·')[2]) }));
      const out = [opts[0]];
      for (const o of opts) if (out.length < 3 && out.every((p) => Math.abs(((p.zn - o.zn + 540) % 360) - 180) > 45)) out.push(o);
      return out.map((o) => o.v);
    });
    assert.equal(picks.length, 3, String(picks));
    for (const body of picks) {
      await page.selectOption('#cel-pick', body);
      // Brought down to the horizon: what a perfect sextant reads, as she would by eye.
      // (Kept there until the panel shows it: the body moves on 0.2′ a second, and a slow machine paints late.)
      await page.waitForFunction(() => {
        const s = bridge3d.session, c = s.celestial, [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n);
        c.setReading(c.truth(c.body, s.time, lat, lon) * 60 + c.ie);
        return /on the horizon|0\.5′/.test(document.querySelector('#cel-glass').textContent);
      }, null, { timeout: T(10000) });
      await page.click('#celestial [data-cel="mark"]');
      await page.evaluate(() => { const s = bridge3d.session; s.paused = true; const end = s.time + 120; while (s.time < end) s.step(); s.paused = false; });
    }
    assert.equal(await page.locator('#cel-sights li').count(), 3);
    assert.match(await page.textContent('#cel-sights li'), /Hs \d+°\d\d\.\d′ → Ho .* Zn \d{3}°: \d+\.\d′ (towards|away)/);
    await page.click('#celestial [data-cel="fix"]');
    assert.match(await page.textContent('#cel-fix'), /^Fix \d\d°\d\d\.\d′N 0\d\d°\d\d\.\d′E at \d\d:\d\d:\d\d UTC: 3 lines/);
    await page.click('#celestial [data-cel="plot"]');
    const off = await page.evaluate(() => { const s = bridge3d.session; return Math.hypot(s.faults.fix[0] - s.own.e, s.faults.fix[1] - s.own.n) / 1852; });
    assert.ok(off < 1.5, `the DR ${off} nm from her after the fix`);
    await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    await shot(page, 'celestial-panel.png');
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['celestial-ie', 'celestial-sights', 'celestial-fix']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await page.keyboard.press('Escape');
    // The 3D window: the navigational stars where they are, the sextant up on one and its image in the glass;
    // by day the sun's disc; the sextant on the chart table.
    for (const mode of ['stars', 'sun']) {
      await open(page, `${srv.url}?area=med&voyage=free-malta&seed=7&layout=window&celestial=${mode}&fx=full`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
      await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.traffic.ships.length = 0; });
      if (mode === 'stars') await page.evaluate(() => { const s = bridge3d.session; s.paused = true; while (s.time < 900) s.step(); s.paused = false; });
      await page.evaluate(() => { const el = document.querySelector('#cel-pick'); el.dataset.at = ''; });
      await page.waitForFunction(() => document.querySelectorAll('#cel-pick option').length >= 2, null, { timeout: T(5000) });
      await page.selectOption('#cel-pick', { index: 1 });
      await page.click('#celestial [data-cel="up"]');
      await page.evaluate(() => {
        const s = bridge3d.session, c = s.celestial, [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n);
        c.setReading(c.truth(c.body, s.time, lat, lon) * 60 + c.ie + 3);
      });
      await page.waitForFunction(() => !document.querySelector('#sextant').hidden && /translateY\(\d/.test(document.querySelector('#sx-image').style.transform), null, { timeout: T(10000) });
      assert.equal(await page.isVisible('#bino'), false, 'the sextant, not the binoculars');
      // The sea fills the telescope up to her horizon, which is what the body is brought down to (once the camera has the scope's field).
      await page.waitForFunction(() => {
        const e = document.querySelector('#sx-sea'), y = Number(/translateY\((-?[\d.]+)px\)/.exec(e.style.transform)?.[1]);
        return Math.abs(y - bridge3d.view3d.horizonY) < 12 && e.offsetHeight > 20;
      }, null, { timeout: T(10000) });
      await page.waitForTimeout(T(1500));
      await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
      await shot(page, `celestial-sextant-${mode}.png`);
      if (mode === 'stars') {
        // Worked by hand: the arm dragged along the arc, the drum by the wheel, rocked and upright again.
        const reading = () => page.evaluate(() => bridge3d.session.celestial.reading);
        const was = await reading(), clamp = await page.locator('.sx-clamp').boundingBox();
        const cx = clamp.x + clamp.width / 2, cy = clamp.y + clamp.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx - 20, cy + 2, { steps: 4 });
        await page.mouse.up();
        const dragged = await reading();
        assert.ok(dragged - was > 120 && dragged - was < 1800, `the arm along the arc: ${was} to ${dragged}`);
        await page.mouse.wheel(0, 40);
        assert.ok(Math.abs(await reading() - (dragged - 0.2)) < 1e-6, 'the drum, 0.2′ a notch');
        await page.evaluate((v) => bridge3d.session.celestial.setReading(v), was);
        const view = await page.locator('#view3d').boundingBox(), side = () => page.evaluate(() => Number(/translateX\((-?[\d.]+)px\)/.exec(document.querySelector('#sx-image').style.transform)?.[1] ?? 0));
        await page.mouse.move(view.x + view.width / 2, view.y + view.height * 0.3);
        await page.mouse.down();
        await page.mouse.move(view.x + view.width / 2 + 60, view.y + view.height * 0.3, { steps: 4 });
        await page.waitForFunction(() => /translateX\(-?[1-9]/.test(document.querySelector('#sx-image').style.transform), null, { timeout: T(5000) });
        await page.mouse.up();
        await page.waitForFunction(() => /translateX\(-?0(\.\d)?px\)/.test(document.querySelector('#sx-image').style.transform), null, { timeout: T(5000) });
        assert.ok(Math.abs(await side()) < 1, 'upright again');
      }
      if (mode === 'stars') {
        // Twilight on the horizon in an area with its own colours: every frame alike, not one frame a second.
        const seen = await page.evaluate(async () => {
          const s = bridge3d.session, v = bridge3d.view3d, { scene, onFrame } = v.scene;
          const u = scene.children.find((o) => o.material?.uniforms?.uZenith).material.uniforms.uHorizon.value;
          const until = (n) => new Promise((r) => { const end = v.renders + n, look = () => (v.renders >= end ? r() : requestAnimationFrame(look)); look(); });
          s.paused = true;
          await until(3);
          const colours = [], t = [];
          const off = onFrame((f) => { colours.push(u.getHexString()); t.push(f.elapsed); });
          const wait = performance.now();
          while (!(t.length >= 6 && t.at(-1) - t[0] > 2.2) && performance.now() - wait < 60000) await until(1);
          off();
          s.paused = false;
          return { frames: t.length, span: t.at(-1) - t[0], colours: [...new Set(colours)] };
        });
        assert.ok(seen.frames >= 6 && seen.span > 2.2, `frames over two placings of the stars: ${JSON.stringify(seen)}`);
        assert.equal(seen.colours.length, 1, `the horizon keeps its colour: ${seen.colours}`);
      }
      await page.click('#celestial [data-cel="up"]');
      assert.equal(await page.isVisible('#sextant'), false);
    }
    await page.waitForFunction(() => !!bridge3d.view3d.scene.scene.getObjectByName('prop-sextant'), null, { timeout: T(20000) });
    await page.evaluate(() => {
      const v = bridge3d.view3d, { THREE, scene, camera } = v.scene, s = bridge3d.session;
      const p = scene.getObjectByName('prop-sextant').getWorldPosition(new THREE.Vector3()), c = camera.getWorldPosition(new THREE.Vector3());
      const d = p.sub(c), brg = Math.atan2(-d.x, d.z) * 180 / Math.PI;
      v.setLook({ yaw: ((brg - s.sensors().hdg + 540) % 360) - 180, pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) * 180 / Math.PI, fov: 30 });
    });
    await page.waitForTimeout(T(1500));
    await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    await shot(page, 'celestial-chart-table.png');
  });

  await step('coastal navigation: the GNSS lost, a running fix, cross bearings and a radar bearing and range, plotted on the ECDIS', async () => {
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
    await open(page, `${srv.url}?area=dover&seed=3&no3d=1&coastal=drill`);
    await ready(page);
    assert.equal(await page.isVisible('#coastal'), false, 'not off Dover: no charted object in sight at the start');
    await open(page, `${srv.url}?area=istanbul&seed=3&no3d=1&coastal=drill`);
    await ready(page);
    assert.equal(await page.isVisible('#coastal'), true);
    assert.equal(await page.evaluate(() => bridge3d.session.faults.dr), true, 'the GNSS lost');
    await page.evaluate(() => { const s = bridge3d.session; s.traffic.ships.length = 0; });
    const run = (sec) => page.evaluate((d) => { const s = bridge3d.session; s.paused = true; const end = s.time + d; while (s.time < end) s.step(); s.paused = false; }, sec);
    const eye = async (id) => {
      await page.evaluate(() => { const el = document.querySelector('#cst-eye'); el.blur(); });
      await page.waitForFunction((v) => [...document.querySelectorAll('#cst-eye option')].some((o) => o.value === String(v)), id, { timeout: T(5000) });
      await page.selectOption('#cst-eye', String(id));
      await page.click('#coastal [data-coastal="eye"]');
    };
    // A running fix: the object nearest her beam, twice, three minutes and more apart.
    const beam = await page.evaluate(() => {
      const s = bridge3d.session, c = s.coastal, rel = (b) => Math.abs(((b - s.own.heading + 540) % 360) - 180);
      return c.inSight(s.own.e, s.own.n, { visNm: s.vis.nm }).filter((v) => v.nm < 3).sort((a, b) => Math.abs(rel(a.brg) - 90) - Math.abs(rel(b.brg) - 90))[0].obj.id;
    });
    await eye(beam);
    await run(190);
    await eye(beam);
    assert.equal(await page.locator('#cst-list li').count(), 2);
    await page.click('#coastal [data-coastal="fix"]');
    assert.match(await page.textContent('#cst-fix'), /^Fix \d\d°\d\d\.\d′N 0\d\d°\d\d\.\d′E at \d\d:\d\d: 2 lines, a running fix, cut \d+°/);
    await page.click('#coastal [data-coastal="plot"]');
    // Cross bearings: three objects spread round her; and the radar's EBL and VRM on a fourth, named from the list.
    const picks = await page.evaluate(() => {
      const s = bridge3d.session, seen = s.coastal.inSight(s.own.e, s.own.n, { visNm: s.vis.nm }), out = [seen[0]];
      for (const v of seen) if (out.length < 3 && out.every((p) => { const d = Math.abs(((p.brg - v.brg) % 180 + 180) % 180); return Math.min(d, 180 - d) > 40; })) out.push(v);
      const radar = seen.find((v) => !out.includes(v) && v.nm > 0.4);
      return { eye: out.map((v) => v.obj.id), radar: { id: radar.obj.id, brg: radar.brg, nm: radar.nm } };
    });
    assert.equal(picks.eye.length, 3, String(picks.eye));
    for (const id of picks.eye) await eye(id);
    await page.evaluate((r) => { const st = bridge3d.radar.state; Object.assign(st.ebl, { on: true, bearing: r.brg }); Object.assign(st.vrm, { on: true, range: r.nm * 1852 }); }, picks.radar);
    await page.click('#coastal [data-coastal="both"]');
    await page.waitForSelector('#cst-ask:not([hidden])', { timeout: T(5000) });
    assert.match(await page.textContent('#cst-of'), /^\d\d:\d\d not named \d{3}\.\d° \d+\.\d\d nm EBL and VRM: which charted object\?$/);
    await page.selectOption('#cst-obj', String(picks.radar.id));
    await page.click('#coastal [data-coastal="name"]');
    assert.equal(await page.isVisible('#cst-ask'), false);
    await page.click('#coastal [data-coastal="fix"]');
    assert.match(await page.textContent('#cst-fix'), /^Fix .* at \d\d:\d\d: 5 lines, cut \d+°, cocked hat \d\.\d\d nm\./);
    await page.click('#coastal [data-coastal="plot"]');
    assert.match(await page.textContent('#cst-fix'), /^Plotted: .* Dead reckoning goes on from it\.$/);
    const off = await page.evaluate(() => { const s = bridge3d.session; return Math.hypot(s.faults.fix[0] - s.own.e, s.faults.fix[1] - s.own.n) / 1852; });
    assert.ok(off < 0.25, `the DR ${off} nm from her after the fix`);
    await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    await shot(page, 'coastal-panel.png');
    // The lines and the fix on the ECDIS's own screen.
    await page.click('[data-layout-btn="ecdis"]');
    await page.click('#coastal [data-coastal="fold"]');
    await page.click('#ecdis-panel [data-act="zoomIn"]');
    await page.waitForTimeout(T(800));
    await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    await shot(page, 'coastal-ecdis.png');
    await page.click('#ecdis-panel [data-act="zoomOut"]');
    await page.click('#coastal [data-coastal="fold"]');
    await page.click('[data-layout-btn="bridge"]');
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['coastal-interval', 'coastal-cut', 'coastal-hat', 'coastal-fix', 'coastal-objects', 'coastal-running']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await shot(page, 'coastal-debrief.png');
    await page.keyboard.press('Escape');
    // By night: the lights in their ranges, three bearings, the fix on the ECDIS.
    await open(page, `${srv.url}?area=istanbul&seed=3&no3d=1&coastal=drill&daylight=night`);
    await ready(page);
    const night = await page.evaluate(() => {
      const s = bridge3d.session, seen = s.coastal.inSight(s.own.e, s.own.n, { visNm: s.vis.nm }), out = [seen[0]];
      for (const v of seen) if (out.length < 3 && out.every((p) => { const d = Math.abs(((p.brg - v.brg) % 180 + 180) % 180); return Math.min(d, 180 - d) > 40; })) out.push(v);
      return out.map((v) => v.obj.id);
    });
    for (const id of night) await eye(id);
    await page.click('#coastal [data-coastal="fix"]');
    await page.click('#coastal [data-coastal="plot"]');
    await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    await shot(page, 'coastal-night.png');
    } finally { await page.setViewportSize({ width: 1600, height: 1000 }); }
  });

  await step('dusk: chosen in the setup; the sun over the horizon where it sets, the light going down with it into the night, the ECDIS in its dusk colours', async () => {
    await open(page, srv.url);
    await page.waitForSelector('#area-chart.on-chart');
    await page.click('[data-choice="daylight"] .choice[data-value="dusk"]');
    assert.equal(await page.inputValue('#setup-form [name="daylight"]'), 'dusk');
    await open(page, `${srv.url}?area=istanbul&seed=4&layout=window&ship=container&daylight=dusk`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
    await page.evaluate(() => { bridge3d.session.paused = true; if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    /** The light, once it has settled for the run's time `t` (s). */
    const lightAt = async (t) => {
      await page.evaluate((at) => { bridge3d.session.time = at; window.__light = { renders: bridge3d.view3d.renders + 2, mix: null, still: 0 }; }, t);
      // The light eases a step a frame, and a slow runner draws few: wait until it stands still over three of them.
      await page.waitForFunction(() => {
        const L = window.__light, { renders, scene } = bridge3d.view3d;
        if (renders <= L.renders) return false;
        L.renders = renders;
        L.still = scene.dayMix === L.mix ? L.still + 1 : 0;
        L.mix = scene.dayMix;
        return L.still >= 3;
      }, null, { timeout: T(30000), polling: 50 });
      return page.evaluate(() => {
        const { scene, dayMix, dusk } = bridge3d.view3d.scene, sky = scene.children.find((o) => o.material?.uniforms?.uZenith).material.uniforms, L = sky.uSunDir.value;
        const own = scene.children.find((o) => o.isDirectionalLight);
        // (The scene's x runs west and its z north.)
        return { mix: dayMix, dusk, alt: Math.asin(L.y) * 180 / Math.PI, az: (Math.atan2(-L.x, L.z) * 180 / Math.PI + 360) % 360, sun: own.intensity };
      });
    };
    const start = await lightAt(5);
    assert.ok(start.mix > 0.5 && start.mix < 0.65 && start.dusk > 0.5, JSON.stringify(start));
    assert.ok(start.alt > 1 && start.alt < 3 && start.az > 200 && start.az < 310, `the sun is setting: ${JSON.stringify(start)}`);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#ecdis-panel').dataset.palette, document.documentElement.dataset.daylight, bridge3d.session.utc0 === bridge3d.session.daylight.utc0]), ['dusk', 'night', true]);
    await shot(page, 'dusk-window.png');
    const later = await lightAt(35 * 60);
    assert.ok(later.mix < start.mix - 0.2 && later.alt < -2 && later.sun < 0.05 * start.sun, `gone under: ${JSON.stringify(later)}`);
    await shot(page, 'dusk-window-later.png');
    // Dark, with the moon where it stands in a run by night.
    const dark = await lightAt(4 * 3600);
    assert.ok(dark.mix === 0 && dark.dusk === 0 && dark.alt > 10 && dark.sun > 0.1, JSON.stringify(dark));
    // A run by day after it: the sun back in its place.
    await open(page, `${srv.url}?area=istanbul&seed=4&layout=window&ship=container&daylight=day`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d?.renders > 2 && bridge3d.view3d.scene.dayMix === 1, null, { timeout: T(30000) });
  });

  group = 1;
  await step("the sky's other work: the compass error by the sun's amplitude and by Polaris, the latitude by Polaris, an unknown star identified", async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    const ahead = (sec) => page.evaluate((n) => { const s = bridge3d.session; s.paused = true; const end = s.time + n; while (s.time < end) s.step(); s.paused = false; }, sec);
    const coach = () => page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    /** The errors off the bearing line: the gyro's (+ high) and the standard compass's (true less compass, + E). */
    const errors = (line) => {
      const m = line.match(/by the gyro (\d{3}\.\d)°, by the standard compass (\d{3}\.\d)° .*(?:true|its true azimuth) (\d{3}\.\d)°/);
      assert.ok(m, line);
      const d = (a, b) => Math.round((((a - b + 540) % 360) - 180) * 10) / 10;
      return { gyro: d(Number(m[1]), Number(m[3])), mag: d(Number(m[3]), Number(m[2])) };
    };
    const book = async (e) => {
      await page.fill('#compass-err', Math.abs(e.gyro).toFixed(1));
      await page.selectOption('#compass-hl', e.gyro > 0 ? 'high' : 'low');
      await page.fill('#compass-mag', Math.abs(e.mag).toFixed(1));
      await page.selectOption('#compass-ew', e.mag >= 0 ? 'east' : 'west');
      await page.click('#compass [data-compass="book"]');
      await page.waitForSelector('#compass-book li');
      assert.match(await page.textContent('#compass-book li'), /^Book: gyro \d\.\d° (HIGH|LOW), standard compass \d+\.\d° [EW]: deviation /);
      await page.fill('#compass-corr', Math.abs(e.gyro).toFixed(1));
      await page.selectOption('#compass-corr-hl', e.gyro > 0 ? 'high' : 'low');
      await page.click('#compass [data-compass="corr"]');
    };
    try {
      // The amplitude wants a sea horizon: not in a strait.
      await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&compass=amplitude`);
      await ready(page);
      assert.equal(await page.isVisible('#compass'), false, 'no amplitude in a strait');
      // On the open ocean, before sunrise or sunset: the sun brought to the celestial horizon (its lower limb about
      // two thirds of a diameter over the sea horizon), its bearing by the gyro and the standard compass.
      await open(page, `${srv.url}?area=ocean&seed=7&layout=window&compass=amplitude`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
      assert.equal(await page.isVisible('#compass-mag-row'), true);
      await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.traffic.ships.length = 0; });
      assert.match(await page.textContent('#compass-sky'), /under the horizon|upper limb is showing/);
      await page.evaluate(() => {
        const s = bridge3d.session, c = s.compass;
        s.paused = true;
        for (let i = 0; i < 12 * 900; i++) { const [la, lo] = s.projection.toLatLon(s.own.e, s.own.n); if (c.limbAbove(s.time, s.utc0, la, lo) >= 0.7) break; s.step(); }
        s.paused = false;
        const [la, lo] = s.projection.toLatLon(s.own.e, s.own.n), p = c.sunAt(s.time, s.utc0, la, lo);
        bridge3d.view3d.setLook({ yaw: ((p.az - s.own.heading + 540) % 360) - 180, pitch: 0, fov: 20 });
      });
      await page.waitForFunction(() => /lower limb 0\.[6-8] of a diameter/.test(document.querySelector('#compass-sky').textContent), null, { timeout: T(5000) });
      await page.click('#compass [data-compass="obs"]');
      await page.waitForSelector('#compass-obs li');
      const amp = await page.textContent('#compass-obs li');
      assert.match(amp, /amplitude [EW] \d+\.\d° [NS], true \d{3}\.\d°\.$/);
      await book(errors(amp));
      await page.waitForTimeout(T(1500));
      await coach();
      await shot(page, 'compass-amplitude.png');
      await tool(page, '#btn-debrief');
      await page.waitForSelector('#result[open]', { timeout: T(20000) });
      for (const id of ['compass-found', 'compass-mag', 'compass-horizon', 'compass-corr']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
      await page.keyboard.press('Escape');
      // Polaris at night, the stars where they stand, looking north.
      await open(page, `${srv.url}?area=med&voyage=free-heraklion&seed=7&layout=window&compass=polaris`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
      await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.traffic.ships.length = 0; bridge3d.view3d.setLook({ yaw: ((360 - s.own.heading + 540) % 360) - 180, pitch: 14, fov: 60 }); });
      await page.click('#compass [data-compass="obs"]');
      await page.waitForSelector('#compass-obs li');
      const pol = await page.textContent('#compass-obs li');
      assert.match(pol, /UTC: Polaris by the gyro/);
      await book(errors(pol));
      await page.waitForTimeout(T(2500));
      await coach();
      await shot(page, 'compass-polaris.png');
      await tool(page, '#btn-debrief');
      await page.waitForSelector('#result[open]', { timeout: T(20000) });
      for (const id of ['compass-found', 'compass-mag']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
      await page.keyboard.press('Escape');
      // At star time: Polaris for her latitude, and an unknown star named by its altitude and azimuth.
      await open(page, `${srv.url}?area=med&voyage=free-heraklion&seed=7&no3d=1&celestial=stars`);
      await ready(page);
      await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.traffic.ships.length = 0; s.celestial.enterIe(0, s.celestial.ie); });
      assert.equal(await page.isVisible('#celestial [data-cel="polaris"]'), true);
      await ahead(600);
      await page.evaluate(() => { const el = document.querySelector('#cel-pick'); el.dataset.at = ''; el.blur(); });
      await page.waitForFunction(() => [...document.querySelectorAll('#cel-pick option')].some((o) => o.value === 'Unknown star'), null, { timeout: T(5000) });
      for (const body of ['Polaris', 'Unknown star']) {
        await page.selectOption('#cel-pick', body);
        await page.evaluate(() => { const s = bridge3d.session, c = s.celestial, [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n); c.setReading(c.truth(c.body, s.time, lat, lon) * 60 + c.ie); });
        await page.click('#celestial [data-cel="mark"]');
        await ahead(60);
      }
      await page.click('#celestial [data-cel="polaris"]');
      assert.match(await page.textContent('#cel-fix'), /^Latitude by Polaris \d+°\d\d\.\d′ N/);
      await page.click('#celestial [data-cel="identify"]');
      const star = await page.evaluate(() => bridge3d.session.celestial.unknown);
      assert.match(await page.textContent('#cel-fix'), new RegExp(`^Unknown star at .* SHA \\d+°\\d\\d\\.\\d′: ${star}\\.$`));
      await page.waitForFunction((n) => document.querySelector('#cel-sights').textContent.includes(`Unknown star (${n})`), star, { timeout: T(5000) });
      await coach();
      await shot(page, 'celestial-identify.png');
      await tool(page, '#btn-debrief');
      await page.waitForSelector('#result[open]', { timeout: T(20000) });
      for (const id of ['celestial-polaris', 'celestial-identify']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
      await page.keyboard.press('Escape');
    } finally {
      await page.setViewportSize(size);
    }
  });
  group = 4;

  await step('sea trials: the approach, the turning circle on the real helm, the zig-zag, the plot, the figures and the debrief rows', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    // Her own time, run fast; the panel paints once a second of the page's.
    const run = (sec) => page.evaluate((n) => { const s = bridge3d.session; const end = s.time + n; while (s.time < end && !s.result) s.step(); }, sec);
    const until = (fn) => page.evaluate((f) => { const s = bridge3d.session, ok = new Function('d', `return ${f}`); for (let i = 0; i < 4 * 7200 && !ok(s.trials); i++) s.step(); return ok(s.trials); }, fn);
    const paint = () => page.waitForTimeout(1300);
    try {
      // The trials take her to the open ocean, wherever the link says.
      await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&trials=on`);
      await ready(page);
      assert.equal(await page.isVisible('#trials'), true);
      assert.equal(await page.evaluate(() => bridge3d.session.area.id), 'ocean');
      assert.equal(await page.evaluate(() => bridge3d.session.traffic.ships.length), 0);
      assert.match(await page.textContent('#trials-ship'), /^Container ship · \d+ m: test speed \d+\.\d kn \(full ahead\), L\/V \d+\.\d s\. Deep water, no wind or current\. The IMO standards apply/);
      await page.selectOption('#trials-pick', 'turnStbd');
      await page.click('#trials [data-trials="pick"]');
      await paint();
      assert.match(await page.textContent('#trials-say'), /^Approach: full ahead, steady on 090° with the least helm: \d:\d\d of 2:00\.$/);
      assert.equal(await until('d.ready'), true);
      await paint();
      assert.match(await page.textContent('#trials-say'), /^Steady on 090° at full ahead\. Execute now: hard over, 35° to starboard\.$/);
      // Hard a-starboard on the helm buttons, the trial measured as she turns.
      await page.click('#helm-steps [data-helm="35"]');
      await run(60);
      await paint();
      assert.match(await page.textContent('#trials-say'), /^Helm 35° to starboard, engine full ahead: turned \d+° of 360°\.$/);
      await page.waitForSelector('#trials-plot polyline.track');
      assert.equal(await until('!d.run'), true);
      await paint();
      assert.match(await page.textContent('#trials-table tr.trial'), /^Turning circle to starboard, 35° — passed$/);
      assert.equal(await page.$$eval('#trials-table td[data-pass="true"]', (l) => l.length), 2, 'the advance and the tactical diameter within the standards');
      assert.match(await page.textContent('#trials-table tbody'), /Advance\d\.\d\d L≤ 4\.5 L\d\.\d\d L/);
      await shot(page, 'sea-trials-turn-day.png');
      // A 10°/10° zig-zag, the executes as the panel calls them; shown at night.
      await page.click('#midships');
      await page.selectOption('#trials-pick', 'zz10');
      await page.click('#trials [data-trials="pick"]');
      await until('d.ready');
      await page.click('#helm-steps [data-helm="10"]');
      await until('d.run && d.run.meter.executes.length > 1');
      await paint();
      assert.match(await page.textContent('#trials-say'), /^Execute now: 10° to port\./);
      await page.click('#helm-steps [data-helm="-10"]');
      await until('!d.run || d.run.meter.executes.length > 2');
      await page.click('#helm-steps [data-helm="10"]');
      await until('!d.run');
      await page.evaluate(() => { document.documentElement.dataset.daylight = 'night'; });
      await paint();
      assert.match(await page.textContent('#trials-table tr.trial'), /^Zig-zag 10°\/10° — passed$/);
      assert.match(await page.textContent('#trials-of'), /^Run: turning circle to starboard, 35° \(passed\), zig-zag 10°\/10° \(passed\)\.$/);
      await shot(page, 'sea-trials-zigzag-night.png');
      await page.evaluate(() => { document.documentElement.dataset.daylight = 'day'; });
      await tool(page, '#btn-debrief');
      await page.waitForSelector('#result[open]', { timeout: T(20000) });
      for (const id of ['trials-turnStbd', 'trials-zz10']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
      await page.keyboard.press('Escape');
    } finally {
      await page.setViewportSize(size);
    }
  });

  await step('emergency steering: the bridge loses its steering, a man aft on local control, orders by telephone, bridge control again and the debrief rows', async () => {
    await open(page, `${srv.url}?area=imazu&drill=1&seed=7&no3d=1&emsteer=drill`);
    await ready(page);
    assert.equal(await page.isVisible('#emsteer'), true);
    // Runs her on (paused, at full speed) until the drill reaches `what`, or `max` seconds.
    const run = (what, max) => page.evaluate(([w, m]) => {
      const s = bridge3d.session, e = s.emsteer, end = s.time + m, o = e.orders.at(-1);
      const done = { failed: () => e.failedAt !== null, local: () => e.localAt !== null, restored: () => e.restoredAt !== null, bridge: () => e.bridgeAt !== null,
        heard: () => o.repeatAt !== null || (o.line !== 'ok' && s.time >= o.at + 6), reported: () => o.reportAt !== null }[w];
      s.paused = true;
      while (!s.result && s.time < end && !done()) s.step();
      s.paused = false;
      return s.result?.text ?? (done() ? null : `not ${w} by ${s.time}`);
    }, [what, max]);
    const said = (text) => page.waitForFunction((t) => [...document.querySelectorAll('#emsteer-phone li')].some((li) => li.textContent.endsWith(t)), text, { timeout: T(10000) });
    // An order by telephone, given again until it is repeated back (the line loses one now and then).
    const give = async (id, course = null) => {
      await page.selectOption('#emsteer-order', id);
      if (course !== null) await page.fill('#emsteer-course', String(course));
      for (let i = 0; i < 5; i++) {
        await page.click('#emsteer [data-emsteer="order"]');
        assert.equal(await run('heard', 10), null);
        if (await page.evaluate(() => bridge3d.session.emsteer.orders.at(-1).repeatAt !== null)) return;
      }
      assert.fail(`${id} never repeated back`);
    };
    assert.equal(await run('failed', 600), null);
    await page.waitForFunction(() => !document.querySelector('#emsteer [data-emsteer="send"]').disabled, null, { timeout: T(5000) });
    assert.match(await page.textContent('#emsteer-next'), /^The bridge has lost its steering: note the time/);
    for (const b of ['note', 'announce', 'other', 'send']) await page.click(`#emsteer [data-emsteer="${b}"]`);
    await said('Steering control system No. 2 selected on the bridge: the rudder does not answer.');
    assert.equal(await run('local', 400), null);
    await said('Steering gear room: Steering gear room, local control, ready.');
    await give('s10');
    assert.equal(await run('reported', 30), null);
    await said('Steering gear room: Starboard ten, sir.');
    await said('Steering gear room: Rudder starboard ten, sir.');
    assert.equal(await page.textContent('#es-rudder'), '10° S');
    assert.equal(await page.getAttribute('#emsteer .es-switch [data-pos="local"]', 'aria-current'), 'true');
    await page.selectOption('#emsteer-order', 'course');
    assert.equal(await page.isVisible('#emsteer-course'), true);
    const course = await page.evaluate(() => Math.round(bridge3d.session.emsteer.track.heading + 10) % 360);
    await give('course', course);
    await said(`Steering gear room: Steer ${String(course).padStart(3, '0')}, sir.`);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(400);
    await shot(page, 'emsteer-day.png');
    await page.evaluate(() => { document.documentElement.dataset.daylight = 'night'; });
    await page.waitForTimeout(400);
    await shot(page, 'emsteer-night.png');
    await page.evaluate(() => { document.documentElement.dataset.daylight = 'day'; });
    await page.setViewportSize({ width: 1600, height: 1000 });
    // Kept on local control until the engine room clears the fault; then bridge control, HAND and AUTO, the log.
    await page.evaluate(() => { bridge3d.session.traffic.ships.length = 0; });
    assert.equal(await run('restored', 20 * 60), null);
    await give('bridge');
    assert.equal(await run('bridge', 60), null);
    await said('The bridge has the steering.');
    await page.evaluate(() => {
      const s = bridge3d.session;
      s.steering.setMode('hand'); s.own.helm = Math.round(s.own.rudder) - 10;
      for (let i = 0; i < 40; i++) s.step();
      s.steering.setMode('auto');
      for (let i = 0; i < 140; i++) s.step();
    });
    await page.waitForFunction(() => !document.querySelector('#emsteer [data-emsteer="log"]').disabled, null, { timeout: T(5000) });
    await page.click('#emsteer [data-emsteer="log"]');
    await said('The drill entered in the log book.');
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['emsteer-noted', 'emsteer-tried', 'emsteer-sent', 'emsteer-back']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await page.keyboard.press('Escape');
  });

  group = 2;
  await step('identify: the vessels in sight by their lights at night, their shapes by day and their fog signals; the binoculars, no 3D, the debrief rows', async () => {
    // What the vessel picked really is, and the side of her seen (js/identify.js).
    const truth = (id) => page.evaluate(async (k) => {
      const m = await import('./js/identify.js'), s = bridge3d.session, ship = s.traffic.ships.find((t) => t.id === k), v = s.identify.sightOf(s, ship);
      return { what: m.identityOf(v.entryId).id, aspect: v.showsSide ? v.aspect : null, status: ship.status };
    }, id);
    const answer = async ({ what, aspect }, wrong = false) => {
      await page.selectOption('#id-what', wrong ? (what === 'ram' ? 'nuc' : 'ram') : what);
      if (await page.isVisible('#id-aspect')) await page.selectOption('#id-aspect', aspect);
      await page.click('#identify [data-identify="answer"]');
      return page.textContent('#id-said');
    };
    // No 3D window, at night: a vessel picked from the list, her lights in words.
    await open(page, `${srv.url}?area=dover&seed=5&no3d=1&daylight=night&identify=on`);
    await ready(page);
    assert.equal(await page.isVisible('#identify'), true);
    await page.waitForFunction(() => document.querySelectorAll('#id-pick option[value]:not([value=""])').length >= 4, null, { timeout: T(10000) });
    const ids = await page.$$eval('#id-pick option', (l) => l.map((o) => Number(o.value)));
    await page.selectOption('#id-pick', String(ids[0]));
    await page.waitForFunction(() => /all-round|masthead|sidelight|sternlight/.test(document.querySelector('#id-seen').textContent), null, { timeout: T(5000) });
    await page.click('#identify [data-identify="open"]');
    assert.match(await answer(await truth(ids[0])), /^Right/);
    await page.selectOption('#id-pick', String(ids[1]));
    await page.waitForFunction(() => !document.querySelector('#identify [data-identify="open"]').disabled, null, { timeout: T(5000) });
    await page.click('#identify [data-identify="open"]');
    assert.match(await answer(await truth(ids[1]), true), /^Wrong, not a vessel .*Rule \d+/);
    assert.equal(await page.locator('#id-list li').count(), 2);
    assert.equal(await page.textContent('#id-count'), '1/2');
    await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
    await shot(page, 'identify-no3d-night.png');
    // In fog: the signals heard, identified by ear.
    await open(page, `${srv.url}?area=dover&seed=5&no3d=1&daylight=night&visibility=fog&identify=on`);
    await ready(page);
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; for (let i = 0; i < 4 * 240 && !s.identify.heard(s).length; i++) s.step(); s.paused = false; });
    await page.waitForSelector('#id-sound:not([hidden])', { timeout: T(5000) });
    const meant = await page.evaluate(async () => {
      const m = await import('./js/identify.js'), s = bridge3d.session, h = s.identify.heard(s).find((x) => String(x.id) === document.querySelector('#id-heard').value);
      return m.SOUND_ANSWERS.find((a) => a.pattern === h.pattern).id;
    });
    await page.selectOption('#id-means', meant);
    await page.click('#identify [data-identify="sound"]');
    assert.match(await page.textContent('#id-said'), /^Right: .*Rule 35/);
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.getAttribute('#criteria tr[data-crit="identify-sound"]', 'data-pass'), 'true');
    await page.keyboard.press('Escape');
    // The 3D window: the binoculars on a vessel in sight, the cue, the key, the answer; at night and by day.
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      for (const light of ['night', 'day']) {
        await open(page, `${srv.url}?area=dover&seed=5&layout=window&daylight=${light}&identify=on`);
        await ready(page);
        await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        // A fishing vessel, a NUC, RAM or a pilot vessel if one is in sight, else the nearest; the binoculars on her.
        const id = await page.evaluate(() => {
          const s = bridge3d.session, ahead = (v) => Math.abs(((v.brg - s.own.heading + 540) % 360) - 180) < 100;
          const near = s.identify.inSight(s).filter((v) => v.range > 900 && v.range < 3 * 1852), seen = near.some(ahead) ? near.filter(ahead) : near;
          const v = ['trawling', 'fishing', 'nuc', 'ram', 'pilot'].map((st) => seen.find((x) => x.ship.status === st)).find(Boolean) ?? seen[0];
          s.paused = true;
          bridge3d.view3d.setLook({ yaw: ((v.brg - s.own.heading + 540) % 360) - 180, pitch: -0.3, fov: 9 });
          return v.ship.id;
        });
        await page.waitForFunction(() => !document.querySelector('#bino-id').hidden && /IDENTIFY/.test(document.querySelector('#bino-id').textContent), null, { timeout: T(10000) });
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('.');
        await page.waitForSelector('#id-ask:not([hidden])', { timeout: T(5000) });
        const t = await truth(id);
        await page.selectOption('#id-what', t.what);
        if (t.aspect) await page.selectOption('#id-aspect', t.aspect);
        await page.waitForTimeout(T(1200));
        await shot(page, `identify-${light}-ask.png`);
        await page.click('#identify [data-identify="answer"]');
        assert.match(await page.textContent('#id-said'), /^Right/);
        await page.waitForFunction(() => /IDENTIFIED/.test(document.querySelector('#bino-id').textContent), null, { timeout: T(5000) });
        await shot(page, `identify-${light}.png`);
      }
    } finally {
      await page.setViewportSize(size);
    }
  });

  await step('tropical cyclone watch: the glass, a SafetyNET warning, the semicircle and the 1-2-3 plot', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      await open(page, `${srv.url}?area=istanbul&no3d=1&cyclone=atlantic`);
      await ready(page);
      assert.equal(await page.isVisible('#cyclone'), false);
      await page.click('#btn-new');
      await page.waitForSelector('#setup[open]');
      await page.click('.area-card:has(input[value="istanbul"])');
      assert.equal(await page.isVisible('[data-choice="cyclone"]'), false);
      await page.check('#setup input[name="area"][value="ocean"]');
      await drillTab(page, 'cyclone');
      await page.click('[data-choice="cyclone"] .choice[data-value="atlantic"]');
      assert.equal(await page.inputValue('#setup select[name="cyclone"]'), 'atlantic');
      for (const light of ['day', 'night']) {
        const north = light === 'day';
        await open(page, `${srv.url}?area=ocean&seed=1&layout=window&daylight=${light}&cyclone=${north ? 'atlantic' : 'pacific'}`);
        await ready(page);
        await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
        await page.evaluate(() => {
          const s = bridge3d.session;
          s.paused = true;
          if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click();
        });
        assert.match(await page.textContent('#tc-glass'), /hPa/);
        assert.equal(await page.evaluate(() => bridge3d.session.projection.lat0 > 0), north);
        await page.selectOption('#tc-side', 'dangerous');
        await page.fill('#tc-brg', north ? '107' : '73');
        await page.click('#tc-log');
        assert.match(await page.textContent('#tc-reply'), /Logged/);
        if (north) {
          // Let the second warning and the first fall of the glass catch her still stopped.
          await page.evaluate(() => {
            const s = bridge3d.session;
            while (s.time < 9 * 3600 && !s.result) s.step();
          });
          await page.waitForSelector('#tc-fall[data-low="true"]', { timeout: T(10000) });
          assert.match(await page.textContent('#tc-warning'), /TC 02/);
        }
        await page.click('#tc-read');
        assert.match(await page.innerText('#tc-message'), /64 KT[\s\S]+34 KT[\s\S]+72H/);
        await page.evaluate(() => document.activeElement?.blur());
        await shot(page, `cyclone-${light}.png`);
        await page.click('#tc-plot');
        await page.waitForFunction(() => bridge3d.ecdis.state.view.rangeNm === 768, null, { timeout: T(10000) });
        assert.equal(await page.evaluate(() => bridge3d.session.cyclone.chart.points.length), 4);
        await page.evaluate(() => document.activeElement?.blur());
        await shot(page, `cyclone-plot-${light}.png`);
        await tool(page, '#btn-debrief');
        await page.waitForSelector('#result[open]', { timeout: T(20000) });
        for (const row of ['side', 'bearing', 'plot']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="cyclone-${row}"]`, 'data-pass'), 'true');
        await page.keyboard.press('Escape');
      }
    } finally { await page.setViewportSize(size); }
  });

  group = 4;
  await step('signals: Rule 34 heard in the Bosphorus from a link, the overtaking request answered on the whistle, the manoeuvring light, the debrief rows', async () => {
    // Her passage up the strait, on the autopilot along her starboard side, stepped here (js/signals.js).
    const run = (until) => page.evaluate((u) => {
      const s = bridge3d.session;
      s.steering.setMode('auto');
      while (!s.result && !(u.overtake ? s.signals.open().some((h) => h.pattern === 'PPSS') : u.light ? s.signals.lightOn(s.signals.drillShips.crossing?.id, s.time) : s.time >= u.t) && s.time < 900) {
        if (Math.round(s.time * 4) % 8 === 0) {
          const q = s.scenario.axis.locate(s.own.e, s.own.n);
          s.steering.setHeading = ((q.heading + Math.max(-25, Math.min(25, (q.half * 0.45 - q.lateral) * 0.08))) % 360 + 360) % 360;
        }
        s.step();
      }
      return s.time;
    }, until);
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      for (const light of ['night', 'day']) {
        await open(page, `${srv.url}?area=istanbul&seed=7&layout=window&daylight=${light}&signals=drill`);
        await ready(page);
        await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); bridge3d.session.paused = true; });
        assert.equal(await page.isVisible('#signals'), true);
        assert.equal(await page.isVisible('#whistle-sig'), true);
        // The overtaker astern asks on her port side: two prolonged and two short blasts.
        await run({ overtake: true });
        // (Both this and the light wait for a picture: of this strait at night a software renderer can take seconds over one.)
        await page.waitForSelector('#sig-ask:not([hidden])', { timeout: T(30000) });
        const k = await page.evaluate(() => bridge3d.session.signals.open().find((h) => h.pattern === 'PPSS').k);
        await page.selectOption('#sig-heard', String(k));
        await page.selectOption('#sig-means', 'overtakePort');
        // Her agreement on the whistle: prolonged, short, prolonged, short.
        await page.selectOption('#whistle-sig', 'PSPS');
        await page.waitForTimeout(T(1200));
        await shot(page, `signals-${light}-ask.png`);
        await page.click('#signals [data-signals="answer"]');
        assert.match(await page.textContent('#sig-said'), /^Right/);
        await run({ t: await page.evaluate(() => bridge3d.session.time + 40) });
        assert.equal(await page.evaluate(() => bridge3d.session.signals.requests[0].answer), 'agree');
        if (light === 'night') {
          // The ferry crossing from her port bow alters to starboard: one short blast, and one flash of her
          // manoeuvring light 2 m above her masthead light; the binoculars on her while it is lit.
          await run({ light: true });
          await page.evaluate(() => {
            const s = bridge3d.session, f = s.signals.drillShips.crossing;
            const brg = Math.atan2(f.e - s.own.e, f.n - s.own.n) * 180 / Math.PI;
            bridge3d.view3d.setLook({ yaw: ((brg - s.own.heading + 540) % 360) - 180, pitch: -0.1, fov: 9 });
          });
          await page.waitForTimeout(T(800));
          assert.equal(await page.evaluate(() => { const s = bridge3d.session; return s.signals.lightOn(s.signals.drillShips.crossing.id, s.time); }), true);
          await page.waitForFunction(() => bridge3d.view3d.signalLightsLit >= 1, null, { timeout: T(30000) });
          await shot(page, 'signals-night-light.png');
        }
      }
      // The debrief: her answer right, the request agreed.
      await tool(page, '#btn-debrief');
      await page.waitForSelector('#result[open]', { timeout: T(20000) });
      assert.equal(await page.getAttribute('#criteria tr[data-crit="signals-heard"]', 'data-pass'), 'true');
      assert.equal(await page.getAttribute('#criteria tr[data-crit="signals-overtake"]', 'data-pass'), 'true');
      await page.keyboard.press('Escape');
    } finally {
      await page.setViewportSize(size);
    }
  });
  group = 3;

  // Parallel indexing (js/pindex.js).
  group = 2;
  await step('parallel indexing: the plan\'s index lines on the ECDIS, PLAN on the radar stepped on at the wheel-over, one drawn by hand, the drill\'s question and debrief rows', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      for (const light of ['day', 'night']) {
        await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&daylight=${light}&pindex=drill`);
        await ready(page);
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        assert.equal(await page.isVisible('#pindex'), true);
        await page.click('#radar-panel [data-radar="pi"]');
        await page.click('#radar-panel [data-radar="piplan"]');
        // The GNSS lost; AUTO's lines in the plan, one a leg nearly; the drill holds the ECDIS's.
        const plan = await page.evaluate(() => {
          const s = bridge3d.session, O = bridge3d.ecdis.state.objects;
          return { gnss: s.faults.gnss, lines: O.pindex.length, legs: bridge3d.ecdis.state.plan.route.legs.length, drill: s.pindex.plan.lines.length, listed: document.querySelectorAll('.ec-obj-list li.ec-obj-pindex').length };
        });
        assert.equal(plan.gnss, 'lost');
        assert.ok(plan.lines >= 0.6 * plan.legs && plan.drill === plan.lines && plan.listed === plan.lines, JSON.stringify(plan));
        await page.waitForFunction(() => /CIR \d\.\d\d NM/.test(document.querySelector('#pix-now').textContent), null, { timeout: T(5000) });
        // PI, then PLAN (set first, as the leg is under way): the first leg's lines (and the next's) on the
        // radar, the wheel-over marks with them.
        const radar = await page.evaluate(async () => {
          const m = await import('./js/pindex.js'), pi = bridge3d.radar.state.pi, O = bridge3d.ecdis.state.objects, s = bridge3d.session;
          const want = m.radarPlan(O.pindex, m.legAt(bridge3d.ecdis.state.plan.route, s.own.e, s.own.n, null), 4);
          return { want, have: pi.lines.slice(0, want.length), plan: pi.plan, pressed: document.querySelector('#radar-panel [data-radar="piplan"]').getAttribute('aria-pressed') };
        });
        assert.ok(radar.plan && radar.pressed === 'true' && radar.want.length >= 1, JSON.stringify(radar));
        radar.want.forEach((w, i) => assert.ok(radar.have[i].on && radar.have[i].bearing === w.bearing && Math.abs(radar.have[i].offset - w.offset) < 1 && radar.have[i].mark === w.mark, JSON.stringify(radar)));
        // A few minutes on the first leg: the lines up in time, measured by the index.
        await page.evaluate(() => { const s = bridge3d.session; s.paused = true; for (let i = 0; i < 4 * 150; i++) s.step(); s.paused = false; });
        const set = await page.evaluate(() => { const d = bridge3d.session.pindex; return { first: d.first, leg: d.leg, set: d.legs[d.first]?.set, time: bridge3d.session.time }; });
        assert.ok(set.set?.at >= 0, JSON.stringify(set));
        await page.waitForTimeout(T(800));
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        await shot(page, `pindex-radar-${light}.png`);
        if (light === 'night') break;
        // The master asks; she says it by the index (the truth worked here from the plan's line).
        await page.evaluate(() => { const s = bridge3d.session; s.pindex.nextAsk = s.time; s.paused = true; for (let i = 0; i < 12; i++) s.step(); s.paused = false; });
        await page.waitForSelector('#pix-ask:not([hidden])', { timeout: T(5000) });
        const truth = await page.evaluate(async () => {
          const m = await import('./js/pindex.js'), s = bridge3d.session, d = s.pindex, o = d.plan.lines.find((x) => x.id === d.ask.id);
          return m.indexReading(o, s.own.e, s.own.n).xte;
        });
        await page.fill('#pix-nm', (Math.abs(truth) / 1852).toFixed(2));
        await page.click(`#pindex [data-pindex="${Math.abs(truth) < 0.005 * 1852 ? 'on' : truth > 0 ? 'stbd' : 'port'}"]`);
        assert.match(await page.textContent('#pix-said'), /^Right: by the index she was/);
        assert.equal(await page.getAttribute('#pix-said', 'data-right'), 'true');
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        await shot(page, 'pindex-panel-day.png');
        // Past the first wheel-over, round onto the next leg: PLAN steps on to leg 2's lines.
        const stepped = await page.evaluate(() => {
          const s = bridge3d.session, k = s.pindex.leg, r = bridge3d.ecdis.state.plan.route, t = r.turns[k], next = r.legs[k + 1];
          s.paused = true;
          Object.assign(s.own, { e: t.end.e + next.ue * 50, n: t.end.n + next.un * 50, heading: next.course });
          for (let i = 0; i < 8; i++) s.step();
          s.paused = false;
          return { from: k, leg: s.pindex.leg, wo: s.pindex.legs[k].wo };
        });
        assert.equal(stepped.leg, stepped.from + 1, JSON.stringify(stepped));
        await page.waitForFunction(async (k) => {
          const m = await import('./js/pindex.js'), want = m.radarPlan(bridge3d.ecdis.state.objects.pindex, k, 4)[0];
          const l = bridge3d.radar.state.pi.lines[0];
          return !want || (l.on && l.bearing === want.bearing && Math.abs(l.offset - want.offset) < 1);
        }, stepped.leg, { timeout: T(5000) });
        // A line drawn by hand on the ECDIS: PI, then a light abeam of a leg.
        const hand = await page.evaluate(() => {
          const E = bridge3d.ecdis, st = E.state, canvas = document.querySelector('#ecdis-panel canvas');
          const auto = new Set(st.objects.pindex.map((o) => `${o.ref.e},${o.ref.n}`));
          const r = st.plan.route, leg = r.legs[bridge3d.session.pindex.leg], a = r.waypoints[leg.from];
          const ref = st.objects.refs.find((q) => {
            const al = (q.e - a.e) * leg.ue + (q.n - a.n) * leg.un, off = Math.abs((q.e - a.e) * leg.un - (q.n - a.n) * leg.ue);
            return !auto.has(`${q.e},${q.n}`) && al > 0 && al < leg.length && off > 300 && off < 3000;
          });
          if (!ref) return { none: true };
          st.view.ce = ref.e; st.view.cn = ref.n;
          document.querySelector('[data-act="objTool"][data-tool="pindex"]').click();
          const [x, y] = E.renderer.toScreen(st.view, ref.e, ref.n), rect = canvas.getBoundingClientRect();
          const at = { clientX: rect.left + x, clientY: rect.top + y, bubbles: true, pointerId: 1 };
          canvas.dispatchEvent(new PointerEvent('pointerdown', at));
          canvas.dispatchEvent(new PointerEvent('pointerup', at));
          const mine = st.objects.list.find((o) => o.kind === 'pindex');
          return { mine: mine && { leg: mine.leg, name: mine.ref.name, auto: mine.auto }, ref: ref.name, listed: [...document.querySelectorAll('.ec-obj-list li.ec-obj-pindex')].some((li) => li.textContent.startsWith('PI-U1')) };
        });
        assert.ok(hand.none || (hand.mine && hand.mine.name === hand.ref && hand.mine.auto === false && hand.listed), JSON.stringify(hand));
        await tool(page, '#btn-debrief');
        await page.waitForSelector('#result[open]', { timeout: T(20000) });
        for (const id of ['pindex-xte', 'pindex-off', 'pindex-wo', 'pindex-set', 'pindex-call']) assert.equal(await page.locator(`#criteria tr[data-crit="${id}"]`).count(), 1, id);
        assert.equal(await page.getAttribute('#criteria tr[data-crit="pindex-call"]', 'data-pass'), 'true');
        assert.equal(await page.getAttribute('#criteria tr[data-crit="pindex-set"]', 'data-pass'), 'true');
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        await shot(page, 'pindex-debrief.png');
        await page.keyboard.press('Escape');
      }
    } finally {
      await page.setViewportSize(size);
    }
  });
  group = 4;

  await step('GMDSS station: the Inmarsat-C watch drill from a link, log-in, position report, PV test, EGC alarm and the debrief', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&satc=drill`);
    await ready(page);
    // Stopped, with the strait to herself: the watch at the radio, not the passage.
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; });
    const run = (sec) => page.evaluate((n) => { const s = bridge3d.session; s.traffic.ships.length = 0; const end = s.time + n; while (s.time < end && !s.result) s.step(); }, sec);
    // 6 opens the station; the terminal is still logged in to AOR-E, below the horizon here.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    await page.waitForSelector('#gmdss-panel:not([hidden])', { timeout: T(5000) });
    assert.equal(await page.getAttribute('[data-layout-btn="gmdss"]', 'aria-pressed'), 'true');
    await page.waitForFunction(() => /NO SYNC/.test(document.querySelector('#satc .satc-status')?.textContent ?? ''), null, { timeout: T(5000) });
    assert.match(await page.textContent('#satc .satc-screen'), /EMEA.*AOR-E|AOR-E.*EMEA/s);
    // The station opens with the focus on the unit; F1–F6 are its menu wherever the focus is
    // (F1 is not the keys dialog here).
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest('#satc')), true);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('F3');
    assert.equal(await page.evaluate(() => bridge3d.satcPanel.page()), 'posrep');
    await page.keyboard.press('F1');
    assert.equal(await page.evaluate(() => bridge3d.satcPanel.page()), 'login');
    assert.equal(await page.$('dialog[open]'), null);
    // The region picked stays picked while the page redraws (a minute of the run).
    await page.click('#satc input[name="satc-region"][value="IOR"]');
    await run(61);
    assert.equal(await page.$eval('#satc input[name="satc-region"]:checked', (e) => e.value), 'IOR');
    await page.click('#satc [data-satc="login"]');
    await run(45);
    await page.waitForSelector('#satc .satc-status [data-sync="true"]', { timeout: T(5000) });
    // F3: the position report; F6: the PV test.
    await page.click('#satc [data-page="posrep"]');
    await page.click('#satc [data-satc="posrep"]');
    await page.click('#satc [data-page="test"]');
    await page.click('#satc [data-satc="pv"]');
    await run(300);
    // The distress relay raises the alarm and lights the GMDSS pip; reading it in F4 clears both.
    await run(500);
    await page.waitForFunction(() => bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'egc-distress'), null, { timeout: T(5000) });
    await page.waitForSelector('#gmdss-pip.alarm:not([hidden])', { timeout: T(5000) });
    await page.click('#satc [data-page="egc"]');
    for (const uid of await page.$$eval('#satc .satc-egc', (l) => l.map((b) => b.dataset.satc).reverse())) await page.click(`#satc [data-satc="${uid}"]`);
    await page.waitForSelector('#satc .satc-pre[data-priority="distress"]', { timeout: T(5000) });
    assert.match(await page.textContent('#satc .satc-pre[data-priority="distress"]'), /MRCC ANKARA/);
    await run(2);
    await page.waitForFunction(() => !bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'egc-distress' && (a.state === 'unack' || a.state === 'rectified')), null, { timeout: T(5000) });
    // The pip is painted with the next frame: waited for, not read at once.
    await page.waitForSelector('#gmdss-pip', { state: 'hidden', timeout: T(5000) });
    // The distress button: nothing without the cover lifted.
    assert.equal(await page.isDisabled('#satc .satc-distress'), true);
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['satc-login', 'satc-posrep', 'satc-pv', 'satc-egc']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await shot(page, 'gmdss.png');
    await page.keyboard.press('Escape');
  });

  await step('GMDSS station: NAVTEX, the run\'s warning read, the subjects that cannot be rejected, the SAR alarm answered and the debrief', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&navtex=warning`);
    await ready(page);
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; });
    const run = (sec) => page.evaluate((n) => { const s = bridge3d.session; s.traffic.ships.length = 0; const end = s.time + n; while (s.time < end && !s.result) s.step(); }, sec);
    await run(130);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    // Asked from here, not by a timer in the page: on CI (#189 on 12-20, #193, and 12-13/14) Playwright's waits,
    // which run on the page's own timers, found no list for their 20 s, yet the page, asked at once after, had it laid
    // out (184×26), its three messages heard and the station open.
    await pageUntil(page, () => document.querySelector('#navtex:not([hidden]) .navtex-msg')?.getClientRects().length > 0, T(5000)).catch(async (e) => {
      const util = await page.locator('#navtex:not([hidden]) .navtex-msg').count().catch((x) => x.message.split('\n')[0]);
      const saw = await page.evaluate(() => ({ vis: document.visibilityState, hidden: document.querySelector('#navtex')?.hidden, panel: document.querySelector('#gmdss-panel')?.hidden, dialog: document.querySelector('dialog[open]')?.id, box: (({ width, height }) => [width, height].map(Math.round))(document.querySelector('.navtex-msg')?.getBoundingClientRect() ?? {}), screen: Math.round(document.querySelector('#navtex .navtex-screen')?.getBoundingClientRect().height), msgs: document.querySelectorAll('.navtex-msg').length, heard: bridge3d.session.navtex?.messages?.length, layout: document.querySelector('#stations')?.dataset.layout, active: document.activeElement?.id || document.activeElement?.tagName, t: bridge3d.session.time }));
      throw new Error(`${e.message}; saw ${JSON.stringify({ ...saw, util })}`);
    });
    // The last broadcast's messages and the container warning, unread.
    assert.ok(Number(await page.textContent('#navtex .navtex-unread')) >= 3);
    const warn = await page.evaluate(() => bridge3d.session.navtex.messages.find((m) => m.kind === 'container').uid);
    await page.click(`#navtex [data-navtex="msg:${warn}"]`);
    const text = await page.textContent('#navtex .navtex-pre');
    // Opened, the printout takes the focus (a screen reader reads it).
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('navtex-pre')), true);
    assert.match(text, /^ZCZC DA\d\d\n\d{6} UTC [A-Z]{3} \d\d\nISTANBUL TURK RADIO\n/);
    assert.match(text, /DRIFTING CONTAINER/);
    assert.match(text, /NNNN$/);
    // Setup: A cannot be rejected; E can.
    await page.click('#navtex [data-page="setup"]');
    await page.$eval('#navtex [data-navtex="subject:A"]', (b) => b.click());
    assert.equal(await page.getAttribute('#navtex [data-navtex="subject:A"]', 'aria-pressed'), 'true');
    await page.click('#navtex [data-navtex="subject:E"]');
    assert.equal(await page.getAttribute('#navtex [data-navtex="subject:E"]', 'aria-pressed'), 'false');
    // The grid is one tab stop; the arrows move along it. F-keys in NAVTEX are not the terminal's.
    assert.equal(await page.$$eval('#navtex .navtex-subjects button[tabindex="0"]', (b) => b.length), 1);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.navtex), 'subject:F');
    await page.keyboard.press('F4');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('#navtex') !== null), true);
    assert.equal(await page.evaluate(() => bridge3d.satcPanel?.page?.() ?? 'egc'), 'egc');
    // 6 again: the focus along the rack, NAVTEX to DSC to Inmarsat-C.
    await page.keyboard.press('6');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('#dsc') !== null), true);
    await page.keyboard.press('6');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('#satc') !== null), true);
    await page.click('#navtex [data-page="msgs"]');
    // The SAR message: the alarm, answered on the unit, then read.
    await page.evaluate(() => { const s = bridge3d.session; s.traffic.ships.length = 0; const end = s.time + 900; while (s.time < end && !s.navtex.alarm && !s.result) s.step(); });
    await page.waitForFunction(() => bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'navtex-sar'), null, { timeout: T(5000) });
    await page.waitForSelector('#navtex.alarm .navtex-ack:not([disabled])', { timeout: T(5000) });
    await page.click('#navtex .navtex-ack');
    await page.waitForSelector('#navtex:not(.alarm)', { timeout: T(5000) });
    const sar = await page.evaluate(() => bridge3d.session.navtex.messages.find((m) => m.subject === 'D').uid);
    await page.click(`#navtex [data-navtex="msg:${sar}"]`);
    assert.match(await page.textContent('#navtex .navtex-pre'), /SAR\. MRCC ANKARA/);
    await run(2);
    await page.waitForFunction(() => !bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'navtex-sar' && (a.state === 'unack' || a.state === 'rectified')), null, { timeout: T(5000) });
    await shot(page, 'navtex.png');
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['navtex-read', 'navtex-sar']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await page.keyboard.press('Escape');
  });

  await step('GMDSS station: VHF DSC, a false alert self-cancelled and cancelled on 16, the distress key behind its cover, a distress alert received and its alarm', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&dsc=false`);
    await ready(page);
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; });
    const run = (sec) => page.evaluate((n) => { const s = bridge3d.session; s.traffic.ships.length = 0; const end = s.time + n; while (s.time < end && !s.result) s.step(); }, sec);
    await run(25);
    assert.equal(await page.evaluate(() => bridge3d.session.dsc.distress?.byMistake), true);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    await page.waitForSelector('#dsc .dsc-state[data-state="sent"]', { timeout: T(5000) });
    await page.click('#dsc [data-dsc="cancel"]');
    await page.waitForSelector('#dsc .dsc-state[data-state="cancelled"]', { timeout: T(5000) });
    assert.equal(await page.evaluate(() => bridge3d.session.dsc.channel), 16);
    await page.click('#dsc [data-page="rt"]');
    await page.click('#dsc [data-dsc="tpl:cancel"]');
    assert.match(await page.inputValue('#dsc .dsc-text'), /^ALL STATIONS ALL STATIONS ALL STATIONS, THIS IS .* PLEASE CANCEL MY DISTRESS ALERT OF .* \d{4} UTC/);
    await page.click('#dsc [data-dsc="tx"]');
    await run(30);
    await page.waitForFunction(() => /IS CANCELLED/.test(document.querySelector('#dsc .dsc-log')?.textContent ?? ''), null, { timeout: T(5000) });
    // The distress key: disabled under its cover; lifted, a short press sends nothing.
    await page.click('#dsc [data-page="distress"]');
    assert.equal(await page.isDisabled('#dsc .dsc-distress'), true);
    await page.click('#dsc .dsc-cover');
    assert.equal(await page.isDisabled('#dsc .dsc-distress'), false);
    const box = await page.locator('#dsc .dsc-distress').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => bridge3d.session.dsc.distress.cancelledAt !== null && bridge3d.session.dsc.tx.filter((m) => m.kind === 'distress').length), 1, 'a short press sends nothing');
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    for (const id of ['dsc-self-cancel', 'dsc-voice-cancel']) assert.equal(await page.getAttribute(`#criteria tr[data-crit="${id}"]`, 'data-pass'), 'true', id);
    await page.keyboard.press('Escape');

    // A distress alert received: the alarm, the GMDSS pip, the alert listed; silenced on the set.
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=assessment&dsc=receive`);
    await ready(page);
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; });
    await page.evaluate(() => { const s = bridge3d.session; s.traffic.ships.length = 0; const end = s.time + 300; while (s.time < end && !s.dsc.alarm && !s.result) s.step(); });
    await page.waitForFunction(() => bridge3d.bam.list(bridge3d.bamClock).some((a) => a.id === 'dsc-distress'), null, { timeout: T(5000) });
    await page.waitForSelector('#gmdss-pip.alarm:not([hidden])', { timeout: T(5000) });
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    await page.waitForSelector('#dsc.alarm .dsc-ack:not([disabled])', { timeout: T(5000) });
    await page.click('#dsc .dsc-ack');
    await page.waitForSelector('#dsc:not(.alarm)', { timeout: T(5000) });
    await page.click('#dsc [data-page="rx"]');
    const uid = await page.evaluate(() => bridge3d.session.dsc.rx[0].uid);
    await page.click(`#dsc [data-dsc="msg:${uid}"]`);
    assert.match(await page.textContent('#dsc .dsc-pre'), /DISTRESS \d{9} .*TELEPHONY/s);
    await page.click('#dsc [data-dsc="go16"]');
    assert.equal(await page.evaluate(() => bridge3d.session.dsc.channel), 16);
    await shot(page, 'dsc.png');
  });

  await step('VTS reports: the drill only where there is a VTS, a call point report on the sector\'s channel answered there, and the debrief', async () => {
    // In New session the choice shows for the Turkish Straits, solo.
    await open(page, `${srv.url}?no3d=1`);
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await page.waitForSelector('#area-chart.on-chart');
    await page.click('.area-card:has(input[value="istanbul"])');
    await drillTab(page, 'vts');
    assert.equal(await page.isVisible('[data-choice="vts"]'), true);
    await page.click('.area-card:has(input[value="imazu"])');
    assert.equal(await page.isVisible('[data-choice="vts"]'), false);
    await page.click('.area-card:has(input[value="istanbul"])');
    await page.click('[data-choice="vts"] .choice[data-value="reports"]');
    await page.click('[data-choice="mode"] .choice[data-value="assessment"]');
    await page.fill('input[name="seed"]', '7');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    const sector = await page.evaluate(() => bridge3d.session.vts.sector);
    assert.match(await page.textContent('#briefing-tasks'), new RegExp(`Report to ISTANBUL VTS: she is in SECTOR ${sector.name}, working channel ${sector.ch}`));
    await startBriefed(page);
    await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(0); s.own.speed = 0; s.traffic.ships.length = 0; });
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    await page.click('#dsc [data-page="rt"]');
    await page.click(`#dsc [data-dsc="ch:${sector.ch}"]`);
    await page.click('#dsc [data-dsc="tpl:vts"]');
    assert.match(await page.inputValue('#dsc .dsc-text'), new RegExp(`^SECTOR ${sector.name} SECTOR ${sector.name}, THIS IS .* CALL POINT REPORT, POSITION`));
    await page.click('#dsc [data-dsc="tx"]');
    await page.evaluate(() => { const s = bridge3d.session; const end = s.time + 20; while (s.time < end && !s.result) s.step(); });
    await page.waitForFunction(() => /ROGER, REPORT RECEIVED/.test(document.querySelector('#dsc .dsc-log')?.textContent ?? ''), null, { timeout: T(5000) });
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.getAttribute('#criteria tr[data-crit="vts-report-1"]', 'data-pass'), 'true');
    await page.keyboard.press('Escape');
  });

  // Two of the fourth group's steps on the first and two on the third, after the groups' CI times.
  group = 1;
  await step('Strait of Gibraltar: from its inset on the start chart; the charted scheme, high-speed craft, chart, radar and 3D; GIBREP on 69 past 005°58′W', async () => {
    await open(page, `${srv.url}`);
    await page.waitForSelector('#setup[open]', { timeout: T(10000) });
    await page.waitForSelector('#area-chart.on-chart');
    assert.equal(await page.getAttribute('.area-card:has(input[value="gibraltar"])', 'class'), 'area-card far');
    await page.click('.area-card:has(input[value="gibraltar"])');
    assert.match(await page.textContent('#area-caption'), /Tarifa to Europa Point/);
    await drillTab(page, 'vts');
    assert.equal(await page.isVisible('[data-choice="vts"]'), true);
    await page.click('[data-choice="vts"] .choice[data-value="reports"]');
    await page.fill('input[name="seed"]', '3');
    await page.click('#setup button[type="submit"]');
    await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
    assert.match(await page.textContent('#briefing-tasks'), /GIBREP.*005°58′W, report to TANGIER TRAFFIC on channel 69/);
    await startBriefed(page);
    await ready(page);
    const { hsc, ...s } = await page.evaluate(() => ({
      area: bridge3d.area.id, name: document.querySelector('#area-name').textContent, tss: bridge3d.area.chart.tss.source ?? 'charted',
      lanes: bridge3d.area.chart.tss.lanes.length, hsc: bridge3d.session.traffic.ships.filter((t) => t.hsc).length
    }));
    assert.deepEqual(s, { area: 'gibraltar', name: 'Strait of Gibraltar', tss: 'charted', lanes: 2 });
    assert.ok(hsc >= 1, `${hsc} high-speed craft`);
    assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*OpenStreetMap.*EMODnet/i);
    await page.waitForFunction(() => bridge3d.radar.sweep > 200 || bridge3d.frames > 400, null, { timeout: T(60000) });
    const chart = await canvasStats(page, '#ecdis-panel canvas');
    assert.ok(chart.colours > 12, `chart colours ${chart.colours}`);
    const radar = await canvasStats(page, '#radar-canvas', true);
    assert.ok(radar.lit > 40, `radar echo pixels ${radar.lit}`);
    assert.equal(await page.evaluate(() => bridge3d.view3d?.failed), false);
    await shot(page, 'gibraltar-bridge.png');
    // Across 005°58′W: Tangier Traffic's report on 69.
    const v = await page.evaluate(() => {
      const s = bridge3d.session;
      s.traffic.ships.length = 0;
      const end = s.time + 900;
      while (s.time < end && !s.result && s.vts.visits.length === 0) s.step();
      return { visits: s.vts.visits.map((x) => [x.call, x.ch, x.limit]) };
    });
    assert.deepEqual(v.visits, [['TANGIER TRAFFIC', 69, '005°58′W']]);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('6');
    await page.click('#dsc [data-page="rt"]');
    await page.click('#dsc [data-dsc="ch:69"]');
    await page.click('#dsc [data-dsc="tpl:vts"]');
    assert.match(await page.inputValue('#dsc .dsc-text'), /^TANGIER TRAFFIC TANGIER TRAFFIC, THIS IS .* GIBREP REPORT, POSITION 35°\d\d'N 005°5\d'W\. OVER\.$/);
    await page.click('#dsc [data-dsc="tx"]');
    await page.evaluate(() => { const s = bridge3d.session; const end = s.time + 20; while (s.time < end && !s.result) s.step(); });
    await page.waitForFunction(() => /TANGIER TRAFFIC\. ROGER, REPORT RECEIVED/.test(document.querySelector('#dsc .dsc-log')?.textContent ?? ''), null, { timeout: T(5000) });
    await page.keyboard.press('Escape');
  });

  // ── Gulf of Izmit (js/areas/izmit.js) ──
  await step('Gulf of Izmit: its frame on the start chart, the passage out, the notes not charted, no scheme; the Osmangazi Bridge from the window by day and night, the ECDIS in the narrows', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      await open(page, `${srv.url}`);
      await page.waitForSelector('#setup[open]', { timeout: T(10000) });
      await page.waitForSelector('#area-chart.on-chart');
      // On the Marmara overview with Istanbul and Çanakkale, not an inset.
      assert.equal(await page.getAttribute('.area-card:has(input[value="izmit"])', 'class'), 'area-card');
      assert.equal(await page.isVisible('[data-choice="passage"]'), false);
      await page.click('.area-card:has(input[value="izmit"])');
      assert.match(await page.textContent('#area-caption'), /under the Osmangazi Bridge \(64 m under the span\)/);
      assert.equal(await page.isVisible('[data-choice="passage"]'), true);
      await page.click('[data-choice="passage"] .choice[data-value="outbound"]');
      await page.fill('input[name="seed"]', '3');
      await shot(page, 'izmit-start-chart.png');
      await page.click('#setup button[type="submit"]');
      await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
      const tasks = await page.textContent('#briefing-tasks');
      assert.match(tasks, /Exercise note \(not charted\): no traffic separation scheme is charted in the gulf/);
      assert.match(await page.textContent('#briefing'), /through the Dil narrows under the Osmangazi Bridge to the Marmara/);
      await startBriefed(page);
      await ready(page);
      const s = await page.evaluate(() => ({
        area: bridge3d.area.id, name: document.querySelector('#area-name').textContent, lanes: bridge3d.area.chart.tss.lanes.length,
        passage: bridge3d.session.options.passage, west: bridge3d.session.own.heading > 225 && bridge3d.session.own.heading < 315,
        bridge: bridge3d.area.chart.bridges.map((b) => [b.name, b.clearance])
      }));
      assert.deepEqual(s, { area: 'izmit', name: 'Gulf of Izmit', lanes: 0, passage: 'outbound', west: true, bridge: [['Osmangazi Köprüsü', 64]] });
      assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /^(?!.*NOT FOR NAVIGATION).*OpenStreetMap.*EMODnet/i);
      // The window: on her planned track 2.2 km short of the bridge, heading along it; run a few seconds, then held.
      for (const light of ['day', 'night']) {
        await open(page, `${srv.url}?area=izmit&seed=3&layout=window&daylight=${light}&passage=inbound`);
        await ready(page);
        await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        await page.evaluate(() => {
          const s = bridge3d.session, t = s.area.plannedTrack, [[ae, an], [be, bn]] = s.area.chart.bridges[0].towers;
          // Where the track passes between the towers, and back along it.
          let k = 2;
          for (; k < t.length; k += 2) {
            const side = (x, y) => Math.sign((be - ae) * (y - an) - (bn - an) * (x - ae));
            if (side(t[k - 2], t[k - 1]) !== side(t[k], t[k + 1])) break;
          }
          let back = 2200, i = k;
          while (i > 2 && back > Math.hypot(t[i] - t[i - 2], t[i + 1] - t[i - 1])) { back -= Math.hypot(t[i] - t[i - 2], t[i + 1] - t[i - 1]); i -= 2; }
          const L = Math.hypot(t[i] - t[i - 2], t[i + 1] - t[i - 1]), ue = (t[i] - t[i - 2]) / L, un = (t[i + 1] - t[i - 1]) / L;
          Object.assign(s.own, { e: t[i] - ue * back, n: t[i + 1] - un * back, heading: (Math.atan2(ue, un) * 180 / Math.PI + 360) % 360, rot: 0 });
          for (let j = 0; j < 4 * 8; j++) s.step();
          s.paused = true;
          bridge3d.view3d.setLook({ yaw: 0, pitch: 0.06 });
        });
        const before = await page.evaluate(() => bridge3d.view3d.renders);
        await page.waitForFunction((n) => bridge3d.view3d.renders > n + 20, before, { timeout: T(60000) });
        assert.equal(await page.evaluate(() => bridge3d.view3d?.failed), false);
        await shot(page, `izmit-window-${light}.png`);
      }
      // The ECDIS in the narrows: the bridge's clearance, the towers and the anchorages on the chart.
      await page.evaluate(() => { const s = bridge3d.session; s.paused = false; for (let i = 0; i < 4 * 4; i++) s.step(); s.paused = true; });
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('2');
      await page.waitForTimeout(T(1500));
      const chart = await canvasStats(page, '#ecdis-panel canvas');
      assert.ok(chart.colours > 12, `chart colours ${chart.colours}`);
      // Her fix on the chart is where she is: west of the bridge, in the narrows, on her track.
      const lon = await page.evaluate(() => bridge3d.area.projection.toLatLon(bridge3d.session.own.e, bridge3d.session.own.n)[1]);
      assert.ok(lon > 29.47 && lon < 29.52, `${lon}`);
      assert.doesNotMatch(await page.textContent('#ecdis-panel'), /Off track/);
      await shot(page, 'izmit-ecdis-night.png');
    } finally {
      await page.setViewportSize(size);
    }
  });
  // ── end Gulf of Izmit ──

  // ── Suez Canal (js/areas/suez.js) ──
  group = 2;
  await step('Suez Canal: its inset on the start chart, the transit under the bridge, the notes not charted; the convoy and the El Qantara bridge from the window by day and by night under her searchlight, the ECDIS in the canal', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    try {
      await open(page, `${srv.url}`);
      await page.waitForSelector('#setup[open]', { timeout: T(10000) });
      await page.waitForSelector('#area-chart.on-chart');
      assert.equal(await page.isVisible('[data-choice="canal"]'), false);
      await page.click('.area-card:has(input[value="suez"])');
      assert.match(await page.textContent('#area-caption'), /under the El Qantara bridge \(70 m under the span\)/);
      assert.equal(await page.isVisible('[data-choice="canal"]'), true);
      assert.equal(await page.isVisible('[data-choice="passage"]'), false);
      await page.click('[data-choice="canal"] .choice[data-value="bridge"]');
      await page.fill('input[name="seed"]', '3');
      await shot(page, 'suez-start-chart.png');
      await page.click('#setup button[type="submit"]');
      await page.waitForSelector('#briefing[open]', { timeout: T(20000) });
      const tasks = await page.textContent('#briefing-tasks');
      assert.match(tasks, /Exercise note \(not charted\)/);
      assert.match(tasks, /El Qantara bridge/);
      await startBriefed(page);
      await ready(page);
      const s = await page.evaluate(() => ({
        area: bridge3d.area.id, name: document.querySelector('#area-name').textContent,
        passage: bridge3d.session.options.passage, convoy: bridge3d.session.traffic.ships.filter((x) => x.convoy === 'convoy-south').length > 1,
        bridge: bridge3d.area.chart.bridges.filter((b) => b.clearance).map((b) => [b.name, b.clearance])
      }));
      assert.deepEqual(s, { area: 'suez', name: 'Suez Canal', passage: 'bridge', convoy: true, bridge: [['Suez Canal Bridge', 70]] });
      assert.match(await page.textContent('#ecdis-panel .ec-permanent'), /OpenStreetMap/i);
      // The window: 32 minutes down the canal in her convoy on the autopilot (some 8.5 km at 16 km/h), so the
      // ship ahead and the bridge are ahead of her; then held.
      for (const light of ['day', 'night']) {
        await open(page, `${srv.url}?area=suez&seed=3&layout=window&daylight=${light}&passage=bridge&fx=${light === 'day' ? 'full' : 'lite'}`);
        await ready(page);
        await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
        await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
        await page.evaluate(() => {
          const s = bridge3d.session, p = s.scenario.canalPath, own = s.own;
          // Where she is along her convoy's path, and the point 300 m (or 50 s) on.
          const along = () => {
            let best = Infinity, bs = 0;
            for (let k = 1; k < p.n; k++) {
              const ae = p.flat[2 * k - 2], an = p.flat[2 * k - 1], ex = p.flat[2 * k] - ae, en = p.flat[2 * k + 1] - an, L2 = ex * ex + en * en || 1;
              const t = Math.max(0, Math.min(1, ((own.e - ae) * ex + (own.n - an) * en) / L2)), d = Math.hypot(own.e - ae - ex * t, own.n - an - en * t);
              if (d < best) { best = d; bs = p.cum[k - 1] + t * Math.sqrt(L2); }
            }
            return bs;
          };
          const at = (sAt) => {
            let k = 1;
            while (k < p.n - 1 && p.cum[k] < sAt) k++;
            const t = (sAt - p.cum[k - 1]) / (p.cum[k] - p.cum[k - 1] || 1);
            return [p.flat[2 * k - 2] + (p.flat[2 * k] - p.flat[2 * k - 2]) * t, p.flat[2 * k - 1] + (p.flat[2 * k + 1] - p.flat[2 * k - 1]) * t];
          };
          s.steering.setMode('auto');
          for (let i = 0; i < 4 * 60 * 32; i++) {
            if (i % 8 === 0) {
              const [te, tn] = at(along() + Math.max(300, own.speed * 50));
              s.steering.setHeading = ((Math.atan2(te - own.e, tn - own.n) * 180) / Math.PI + 360) % 360;
            }
            s.step();
          }
          s.paused = true;
          bridge3d.view3d.setLook({ yaw: 0, pitch: 0.03 });
        });
        const before = await page.evaluate(() => bridge3d.view3d.renders);
        await page.waitForFunction((n) => bridge3d.view3d.renders > n + 20, before, { timeout: T(60000) });
        assert.equal(await page.evaluate(() => bridge3d.view3d?.failed), false);
        assert.equal(await page.evaluate(() => bridge3d.session.result), null);
        await shot(page, `suez-window-${light}.png`);
        if (light === 'day') {
          // The clouds close over: the desert haze greys, the horizon with it, and the ground lies in the shade of the same clouds as the sea.
          const air = () => page.evaluate(() => {
            const { scene, clouds, renderer } = bridge3d.view3d.scene, sky = scene.children.find((o) => o.material?.uniforms?.uZenith).material.uniforms;
            const tint = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b), ground = scene.getObjectByName('terrain');
            return { cloud: clouds.uCloud.value, fog: tint(scene.fog.color), horizon: tint(sky.uHorizon.value), shared: renderer.properties.get(ground.material).uniforms?.uHeaps === clouds.uHeaps };
          });
          const fair = await air(), n = await page.evaluate(() => { bridge3d.session.setWeather({ sea: 'high' }, { quiet: true }); return bridge3d.view3d.renders; });
          await page.waitForFunction((r) => bridge3d.view3d.renders > r + 2, n, { timeout: T(20000) });
          const grey = await air();
          assert.ok(fair.shared && fair.cloud < 0.6 && grey.cloud === 1, JSON.stringify([fair, grey]));
          assert.ok(grey.fog < fair.fog * 0.6 && grey.horizon < fair.horizon * 0.6, `greyer under an overcast: ${JSON.stringify([fair, grey])}`);
          await shot(page, 'suez-window-overcast.png');
        }
      }
      // The ECDIS in the canal north of the bridge: the canal's banks, its aids and the bridge's clearance.
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('2');
      await page.waitForTimeout(T(1500));
      const chart = await canvasStats(page, '#ecdis-panel canvas');
      assert.ok(chart.colours > 12, `chart colours ${chart.colours}`);
      const lat = await page.evaluate(() => bridge3d.area.projection.toLatLon(bridge3d.session.own.e, bridge3d.session.own.n)[0]);
      assert.ok(lat > 30.83 && lat < 30.9, `${lat}`);
      await shot(page, 'suez-ecdis-night.png');
    } finally {
      await page.setViewportSize(size);
    }
  });
  group = 1;
  // ── end Suez Canal ──

  await step('man overboard 3D: recovery cinematic, title card, Esc/Skip, reduced motion, no replay, mob-lost skips cinematic', async () => {
    await open(page, `${srv.url}?area=imazu&drill=1&seed=7&mode=assessment&mob=drill&daylight=day`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d && !bridge3d.view3d.failed, null, { timeout: 60000 });
    await page.evaluate(() => {
      const s = bridge3d.session;
      s.traffic.ships.length = 0;
      const d = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
      const until = (c, lim = 3600) => { const end = s.time + lim; while (!c() && s.time < end && !s.result) s.step(); };
      until(() => s.mob.state === 'overboard', 400);
      s.mob.markPosition(s.time);
      const side = s.mob.side, h0 = s.mob.h0;
      s.setHelm(side * 35); until(() => side * d(h0, s.own.heading) >= 60, 600);
      s.setHelm(-side * 35); until(() => Math.abs(d(h0 + 180, s.own.heading)) <= 20, 900);
      s.setHelm(0); s.setTelegraph(0); until(() => s.sensors().stw <= 5, 1800);
      s.mob.launch(s.time, s.sensors().stw);
      until(() => !!s.result, 3600);
    });
    await page.waitForSelector('#mob-cinematic:not([hidden])', { timeout: T(15000) });
    assert.equal(await page.evaluate(() => bridge3d.view3d.mobCinematic.active), true);
    assert.equal(await page.isVisible('#result'), false, 'debrief waits for the cinematic');
    // Jump into the title card beat and check its contents.
    await page.evaluate(() => bridge3d.view3d.mobCinematic.seek(7.0));
    await page.waitForSelector('#mob-cine-card:not([hidden])', { timeout: T(5000) });
    assert.equal(await page.textContent('.mob-cine-title'), 'PERSON RECOVERED');
    assert.match(await page.textContent('#mob-cine-time'), /^Time in the water \d{2}:\d{2}$/);
    assert.match(await page.textContent('#mob-cine-turn'), /Williamson turn/);
    // Esc skips straight to the debrief and it never replays for the same result.
    await page.keyboard.press('Escape');
    await page.waitForSelector('#result[open]', { timeout: T(10000) });
    assert.equal(await page.isHidden('#mob-cinematic'), true);
    await page.click('#result button[type="submit"]');
    await page.waitForTimeout(300);
    assert.equal(await page.isHidden('#mob-cinematic'), true, 'cinematic does not replay for the same result');
    // Run again starts cleanly.
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open]', { timeout: T(10000) });
    await page.click('#btn-again');
    await page.waitForSelector('#briefing[open]', { timeout: T(15000) });
    await page.click('#brief-start');
    await page.waitForFunction(() => bridge3d.session && !bridge3d.session.result && bridge3d.phase === 'run', null, { timeout: T(10000) });
    // mob-lost opens the debrief directly with no cinematic.
    await page.evaluate(() => {
      const s = bridge3d.session;
      s.traffic.ships.length = 0;
      while (s.mob.state === 'idle' && s.time < 400) s.step();
      s.mob.step(1, s.mob.fallTime + 3600, {});
      s.result = { kind: 'mob-lost', text: s.mob.lostText, time: s.time };
    });
    await page.waitForSelector('#result[open]', { timeout: T(15000) });
    assert.equal(await page.isHidden('#mob-cinematic'), true, 'no cinematic on mob-lost');
    await page.keyboard.press('Escape');
    // Reduced motion: still shot with title card immediately visible, Skip button opens debrief.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, `${srv.url}?area=imazu&drill=1&seed=7&mode=assessment&mob=drill&daylight=night&fx=lite`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d && !bridge3d.view3d.failed, null, { timeout: 60000 });
    await page.evaluate(() => {
      const s = bridge3d.session;
      s.traffic.ships.length = 0;
      const d = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
      const until = (c, lim = 3600) => { const end = s.time + lim; while (!c() && s.time < end && !s.result) s.step(); };
      until(() => s.mob.state === 'overboard', 400);
      const side = s.mob.side, h0 = s.mob.h0;
      s.setHelm(side * 35); until(() => side * d(h0, s.own.heading) >= 60, 600);
      s.setHelm(-side * 35); until(() => Math.abs(d(h0 + 180, s.own.heading)) <= 20, 900);
      s.setHelm(0); s.setTelegraph(0); until(() => s.sensors().stw <= 5, 1800);
      s.mob.launch(s.time, s.sensors().stw);
      until(() => !!s.result, 3600);
    });
    await page.waitForSelector('#mob-cine-card:not([hidden])', { timeout: T(15000) });
    assert.equal(await page.evaluate(() => bridge3d.view3d.mobCinematic.reduced), true);
    await page.click('#mob-cine-skip');
    await page.waitForSelector('#result[open]', { timeout: T(10000) });
    await page.keyboard.press('Escape');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // A layout key during the cinematic ends it and the debrief comes; recovered on the ECDIS layout,
    // the debrief comes straight away.
    const recover = () => page.evaluate(() => {
      const s = bridge3d.session;
      s.traffic.ships.length = 0;
      const d = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
      const until = (c, lim = 3600) => { const end = s.time + lim; while (!c() && s.time < end && !s.result) s.step(); };
      until(() => s.mob.state === 'overboard', 400);
      const side = s.mob.side, h0 = s.mob.h0;
      s.setHelm(side * 35); until(() => side * d(h0, s.own.heading) >= 60, 600);
      s.setHelm(-side * 35); until(() => Math.abs(d(h0 + 180, s.own.heading)) <= 20, 900);
      s.setHelm(0); s.setTelegraph(0); until(() => s.sensors().stw <= 5, 1800);
      s.mob.launch(s.time, s.sensors().stw);
      until(() => !!s.result, 3600);
    });
    await open(page, `${srv.url}?area=imazu&drill=1&seed=7&mode=assessment&mob=drill&daylight=day&fx=lite`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d && !bridge3d.view3d.failed, null, { timeout: 60000 });
    await recover();
    await page.waitForSelector('#mob-cinematic:not([hidden])', { timeout: T(15000) });
    await page.keyboard.press('2');
    await page.waitForSelector('#result[open]', { timeout: T(10000) });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.mobCinematic ?? null), null, 'the cinematic let go of the page');
    assert.equal(await page.evaluate(() => bridge3d.view3d.mobCinematic.active), false);
    await page.keyboard.press('Escape');
    await open(page, `${srv.url}?area=imazu&drill=1&seed=7&mode=assessment&mob=drill&daylight=day&fx=lite`);
    await ready(page);
    await page.waitForFunction(() => bridge3d.view3d && !bridge3d.view3d.failed, null, { timeout: 60000 });
    await page.keyboard.press('2');
    await page.evaluate(() => {
      globalThis.cineSeen = false;
      new MutationObserver(() => { if (document.documentElement.dataset.mobCinematic) globalThis.cineSeen = true; })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['data-mob-cinematic'] });
    });
    await recover();
    await page.waitForSelector('#result[open]', { timeout: T(10000) });
    assert.equal(await page.evaluate(() => globalThis.cineSeen), false, 'no cinematic where the window is not shown');
    await page.keyboard.press('Escape');
    await page.keyboard.press('1');
  });

  group = 4;
  await step('controls: graded helm, NFU, autopilot, engine order and output, bearing, trial manoeuvre, keys', async () => {
    await open(page, `${srv.url}?area=imazu&drill=1&seed=3&mode=assessment`);
    await ready(page);
    // The readouts are painted on animation frames: the page in front, and drawing.
    await page.bringToFront();
    await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))), null, { timeout: T(10000) });
    await page.click('#c-hdg');
    // Graded helm orders.
    await page.click('#helm-steps [data-helm="20"]');
    assert.equal(await page.evaluate(() => bridge3d.session.own.helm), 20);
    try {
      await page.waitForSelector('#helm-steps [data-helm="20"][aria-pressed="true"]', { timeout: T(5000) });
    } catch (err) {
      const saw = await page.evaluate(() => JSON.stringify({
        helm: bridge3d.session.own.helm, mode: bridge3d.session.steering.mode, phase: bridge3d.phase, paused: bridge3d.session.paused,
        result: bridge3d.session.result?.kind ?? null, hidden: document.hidden, pressed: [...document.querySelectorAll('#helm-steps [aria-pressed="true"]')].map((b) => b.dataset.helm),
        status: document.querySelector('#status')?.textContent
      }));
      throw new Error(`port 20 not shown pressed: ${saw}`, { cause: err });
    }
    await page.click('#helm-steps [data-helm="0"]');
    // Non-follow-up: the rudder moves while D is held and stays when let go.
    await page.keyboard.press('n');
    assert.equal(await page.evaluate(() => bridge3d.session.steering.mode), 'nfu');
    await page.waitForSelector('#helm:disabled', { timeout: T(5000) });
    await page.keyboard.down('d');
    await page.waitForFunction(() => bridge3d.session.own.rudder > 4, null, { timeout: T(10000) });
    await page.keyboard.up('d');
    const r = await page.evaluate(() => bridge3d.session.own.rudder);
    await page.waitForTimeout(T(600));
    assert.equal(await page.evaluate(() => bridge3d.session.own.rudder), r, 'stays where it was let go');
    // Autopilot: P, then the arrows change the set heading.
    await page.keyboard.press('p');
    await page.waitForSelector('#autopilot', { state: 'visible', timeout: T(5000) });
    await page.waitForSelector('#helm-steps', { state: 'hidden', timeout: T(5000) });
    const set0 = await page.evaluate(() => bridge3d.session.steering.setHeading);
    await page.keyboard.press('ArrowRight');
    await page.click('#autopilot [data-ap="10"]');
    assert.equal(await page.evaluate(() => bridge3d.session.steering.setHeading), (set0 + 15) % 360);
    await page.waitForFunction((s) => document.querySelector('#ap-set').textContent === `SET ${String(s).padStart(3, '0')}°`, (set0 + 15) % 360, { timeout: T(5000) });
    await page.click('#ap-limit');
    assert.equal(await page.evaluate(() => bridge3d.session.steering.rudderLimit), 35);
    // A helm order takes over in hand steering.
    await page.keyboard.press('x');
    assert.equal(await page.evaluate(() => bridge3d.session.steering.mode), 'hand');
    // Engine order against output: the output lags a new order.
    await page.click('#telegraph [data-order="4"]');
    await page.waitForFunction(() => document.querySelector('#eng-order').textContent === '100%', null, { timeout: T(5000) });
    assert.notEqual(await page.textContent('#eng-out'), '100%', 'the engine has not caught up yet');
    // Bearing of the view's centre: Q looks 15° to port; T takes the bearing.
    await page.keyboard.press('q');
    await page.waitForFunction(() => /^BRG \d{3}\.\d° T$/.test(document.querySelector('#look-brg').textContent), null, { timeout: T(10000) });
    await page.keyboard.press('t');
    assert.match(await page.textContent('#status'), /^Bearing \d{3}\.\d° T \(15° to port\)$/);
    assert.ok(await page.evaluate(() => bridge3d.session.record.events.some((e) => e.id === 'bearing')));
    // Trial manoeuvre on the radar: the head-on case is dangerous now, not after a bold alteration.
    await page.evaluate(() => { const s = bridge3d.session; s.paused = true; while (s.time < 20 * 60 && !s.sensorTargets().some((t) => t.dangerous)) s.step(); s.paused = false; });
    await page.click('#radar-panel [data-radar="trial"]');
    await page.waitForSelector('#trial-set', { state: 'visible', timeout: T(5000) });
    const crs = Number(await page.inputValue('#trial-set [name="trialCourse"]'));
    await page.fill('#trial-set [name="trialCourse"]', String((crs + 60) % 360));
    await page.waitForFunction((c) => bridge3d.trial?.course === c, (crs + 60) % 360, { timeout: T(5000) });
    const trial = await page.evaluate(() => ({ label: bridge3d.trial.label, danger: bridge3d.trial.danger, now: bridge3d.session.sensorTargets().filter((t) => t.dangerous).length }));
    assert.ok(trial.now >= 1 && trial.danger < trial.now, JSON.stringify(trial));
    assert.match(trial.label, /^TRIAL \d{3}° /);
    await page.waitForFunction(() => /^(none|\d+) dangerous$/.test(document.querySelector('#trial-out').textContent), null, { timeout: T(5000) });
    assert.ok((await canvasStats(page, '#radar-canvas')).colours > 3);
    await page.click('#radar-panel [data-radar="trial"]');
    await page.waitForSelector('#trial-set', { state: 'hidden', timeout: T(5000) });
    // Keys sheet (F1).
    await page.click('#c-hdg');
    await page.keyboard.press('F1');
    await page.waitForSelector('#help[open]', { timeout: T(5000) });
    assert.ok(await page.locator('#help-keys kbd').count() >= 15);
    await page.click('#help button[type="submit"]');
    await page.keyboard.press('1');
  });

  await step('faults: a jammed rudder and a blackout raise their alarms; GNSS lost puts the ECDIS on DR and a plotted fix moves her mark', async () => {
    await open(page, `${srv.url}?area=imazu&drill=1&seed=3&mode=assessment`);
    await ready(page);
    // A jammed rudder: the alarm, and the helm does not move it.
    await page.evaluate(() => bridge3d.session.faults.inject('jam', { angle: 10 }));
    await page.waitForSelector('#ecdis-panel [data-alert="steering-gear"]', { timeout: T(5000) });
    await page.click('#helm-steps [data-helm="-20"]');
    await page.waitForTimeout(T(500));
    assert.equal(await page.evaluate(() => bridge3d.session.own.rudder), 10);
    await page.evaluate(() => bridge3d.session.faults.clear('jam'));
    // Unacknowledged, it stays in the list as rectified (BAM).
    await page.waitForSelector('#ecdis-panel [data-alert="steering-gear"].is-rectified', { timeout: T(5000) });
    // A blackout: the engine stops.
    await page.evaluate(() => bridge3d.session.faults.inject('blackout'));
    await page.waitForSelector('#ecdis-panel [data-alert="blackout"]', { timeout: T(5000) });
    assert.equal(await page.evaluate(() => bridge3d.session.own.engine), 0);
    await page.evaluate(() => bridge3d.session.faults.clear('blackout'));
    // GNSS lost: the source reads DR, the warning is up; FIX and a click put her mark where it was clicked.
    const src = '#ecdis-panel [data-out="src"]';
    assert.equal(await page.textContent(src), 'GNSS');
    await page.evaluate(() => bridge3d.session.faults.inject('gnssLost'));
    await page.waitForFunction((sel) => document.querySelector(sel).textContent === 'DR · GNSS LOST', src, { timeout: T(5000) });
    await page.waitForSelector('#ecdis-panel [data-alert="gnss-lost"]', { timeout: T(5000) });
    await page.click('#ecdis-panel [data-act="fix"]');
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="fix"]', 'aria-pressed'), 'true');
    const box = await page.locator('#ecdis-panel canvas').boundingBox();
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
    const after = await page.evaluate(() => { const s = bridge3d.session; return { fix: [...s.faults.fix], own: [s.own.e, s.own.n], dr: s.faults.dr }; });
    assert.ok(after.dr && Math.hypot(after.fix[0] - after.own[0], after.fix[1] - after.own[1]) > 50, JSON.stringify(after));
    assert.equal(await page.getAttribute('#ecdis-panel [data-act="fix"]', 'aria-pressed'), 'false');
    await page.evaluate(() => bridge3d.session.faults.clear('gnssLost'));
    // The GNSS back: she stays on the DR the fix put her on until DR is switched off.
    await page.waitForFunction((sel) => document.querySelector(sel).textContent === 'DR', src, { timeout: T(5000) });
    await page.click('#ecdis-panel [data-act="possrc"]');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent === 'GNSS', src, { timeout: T(5000) });
    const back = await page.evaluate(() => { const s = bridge3d.session; return Math.hypot(s.faults.fix[0] - s.own.e, s.faults.fix[1] - s.own.n); });
    assert.ok(back < 1, `back on the GNSS fix: ${back} m`);
  });

  group = 3;
  await step('binoculars: B opens the binocular field with its bearing, and closes it again', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=4&daylight=day`);
    await ready(page);
    await page.click('#c-hdg');
    await page.keyboard.press('4');
    await page.waitForFunction(() => bridge3d.view3d && !bridge3d.view3d.failed, null, { timeout: T(20000) });
    assert.equal(await page.isHidden('#bino'), true);
    await page.keyboard.press('b');
    await page.waitForSelector('#bino:not([hidden])', { timeout: T(5000) });
    const on = await page.evaluate(() => ({
      fov: bridge3d.view3d.look.fov,
      pressed: document.querySelector('#look-bar [data-look="bino"]').getAttribute('aria-pressed'),
      brg: document.querySelector('#bino-brg').textContent,
      look: document.querySelector('#look-brg').textContent,
      box: document.querySelector('#bino').getBoundingClientRect().toJSON(),
      view: document.querySelector('#view3d').getBoundingClientRect().toJSON()
    }));
    assert.ok(on.fov <= 20, JSON.stringify(on));
    assert.equal(on.pressed, 'true');
    // The field's bearing is the look bar's, to the whole degree.
    const deg = Number(on.look.match(/BRG (\d+\.\d)/)[1]);
    assert.equal(Number(on.brg.replace('°', '')), Math.round(deg) % 360, JSON.stringify(on));
    assert.deepEqual([on.box.width, on.box.height], [on.view.width, on.view.height]);
    // Outside the two fields the window is black; the centre shows the view.
    await shot(page, 'binoculars.png');
    await page.keyboard.press('b');
    // Down (the look first, then the field): if not, what it saw.
    await page.waitForFunction(() => !bridge3d.view3d.binocular && document.querySelector('#bino').hidden, null, { timeout: T(5000) })
      .catch(async (e) => {
        const saw = await page.evaluate(() => ({ look: { ...bridge3d.view3d.look }, binocular: bridge3d.view3d.binocular, hidden: document.querySelector('#bino').hidden,
          pressed: document.querySelector('#look-bar [data-look="bino"]').getAttribute('aria-pressed'), renders: bridge3d.view3d.renders, layout: bridge3d.app?.layout }));
        throw new Error(`${e.message}; saw ${JSON.stringify(saw)}`);
      });
    assert.equal(await page.evaluate(() => bridge3d.view3d.look.fov), 48);
    await page.click('#c-hdg');
    await page.keyboard.press('b');
    await page.waitForSelector('#bino:not([hidden])', { timeout: T(5000) });
    await page.keyboard.press('b');
    await page.waitForSelector('#bino', { state: 'hidden', timeout: T(5000) });
    await page.keyboard.press('1');
  });

  await step('panes: dividers size the bridge layout, a panel opens in its own window and comes back', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1`);
    await ready(page);
    const width = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().width, sel);
    // Drag the divider between the chart and the radar (from its default: a double-click).
    await page.dblclick('.pane-split-col');
    const e0 = await width('#ecdis-panel');
    const d = await page.locator('.pane-split-col').boundingBox();
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
    await page.mouse.down();
    await page.mouse.move(d.x + d.width / 2 - 200, d.y + d.height / 2, { steps: 4 });
    await page.mouse.up();
    const e1 = await width('#ecdis-panel');
    assert.ok(Math.abs(e0 - 200 - e1) < 8, `chart ${e0} → ${e1}`);
    // Arrows on a divider move it and leave the helm alone.
    const helm = () => page.evaluate(() => [bridge3d.session.own.helm, bridge3d.session.steering.mode]);
    const h0 = await helm();
    await page.focus('.pane-split-col');
    await page.keyboard.press('ArrowRight');
    assert.ok(await width('#ecdis-panel') > e1 + 10);
    assert.deepEqual(await helm(), h0);
    // The other axis's arrows do nothing there either: no telegraph order.
    const tel0 = await page.evaluate(() => bridge3d.session.own.telegraph);
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), tel0);
    // The radar in its own window: drawn there and answering its buttons and the keys,
    // while the chart takes its room in the page.
    const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#radar-panel .pop-btn')]);
    pop.on('pageerror', (e) => errors.push(`popup pageerror: ${e.message}`));
    await pop.waitForSelector('#radar-canvas');
    // The focus went with the panel, to its DOCK button.
    assert.equal(await pop.evaluate(() => document.activeElement?.textContent.trim()), 'DOCK');
    assert.equal(await page.$('#stations > #radar-panel'), null);
    assert.ok(await width('#ecdis-panel') > 1500, 'the chart spans the lower row');
    await pop.waitForFunction(() => {
      const c = document.querySelector('#radar-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4 * 101) if (d[i] + d[i + 1] + d[i + 2] > 120) lit++;
      return c.clientWidth > 200 && lit > 50;
    }, null, { timeout: T(10000) });
    await pop.click('[data-radar="out"]');
    await pop.waitForFunction(() => document.querySelector('[data-out="rrange"]').textContent.trim() === '6 NM', null, { timeout: T(5000) });
    await page.evaluate(() => { bridge3d.session.own.helm = 10; });
    await pop.keyboard.press('x');
    assert.equal(await page.evaluate(() => bridge3d.session.own.helm), 0, 'midships from the radar window');
    await page.evaluate(() => { document.documentElement.dataset.daylight = 'night'; });
    await pop.waitForFunction(() => document.documentElement.dataset.daylight === 'night', null, { timeout: T(5000) });
    await page.evaluate(() => { document.documentElement.dataset.daylight = 'day'; });
    // The radar station layout, with the radar away, says where it is.
    await page.keyboard.press('3');
    assert.match(await page.textContent('#pane-note'), /radar is open in its own window/);
    // The page showing the window alone: the radar in its own window is still drawn.
    await page.keyboard.press('4');
    const picture = () => pop.evaluate(() => {
      const c = document.querySelector('#radar-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let h = 0;
      for (let i = 0; i < d.length; i += 4 * 97) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0;
      return h;
    });
    const p0 = await picture();
    await page.waitForTimeout(T(1200));
    assert.notEqual(await picture(), p0, 'the sweep still turns');
    await page.keyboard.press('1');
    // A dialog in the page holds the window's keys: no orders behind the keys sheet.
    await page.keyboard.press('F1');
    await page.waitForSelector('#help[open]');
    const tel1 = await page.evaluate(() => bridge3d.session.own.telegraph);
    await pop.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(() => bridge3d.session.own.telegraph), tel1);
    await page.waitForFunction(() => bridge3d.panes.find('#radar-panel')?.inert === true, null, { timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => bridge3d.panes.find('#radar-panel')?.inert === false, null, { timeout: T(3000) });
    // Closing the window brings the radar back.
    await pop.close();
    await page.waitForSelector('#stations > #radar-panel', { state: 'attached', timeout: T(5000) });
    assert.equal((await page.textContent('#radar-panel .pop-btn')).trim(), 'POP OUT');
    // The conning panel in its own window: its readouts keep up with the ship.
    const [cpop] = await Promise.all([page.waitForEvent('popup'), page.click('#conning .pop-btn')]);
    cpop.on('pageerror', (e) => errors.push(`popup pageerror: ${e.message}`));
    await cpop.waitForSelector('#c-helm');
    await page.evaluate(() => bridge3d.session.setHelm(10));
    await cpop.waitForFunction(() => document.querySelector('#c-helm').textContent === '10° STBD', null, { timeout: T(3000) });
    await page.evaluate(() => bridge3d.session.setHelm(0));
    await cpop.waitForFunction(() => document.querySelector('#c-helm').textContent === '0° MID', null, { timeout: T(3000) });
    // DOCK closes the window it is in: pressed from a task, so the press does not wait on a closed page.
    await Promise.all([cpop.waitForEvent('close'), cpop.evaluate(() => { setTimeout(() => document.querySelector('.pop-btn').click(), 0); })]);
    await page.waitForSelector('#stations > #conning', { state: 'attached', timeout: T(5000) });
    // The split stays over a reload; a double-click resets it.
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1`);
    await ready(page);
    assert.ok(await width('#ecdis-panel') < e0 - 100, 'the split is kept');
    await page.dblclick('.pane-split-col');
    assert.ok(Math.abs(await width('#ecdis-panel') - e0) < 4, 'double-click resets');
    await page.evaluate(() => localStorage.removeItem('bridge3d.panes'));
  });

  group = 1;
  await step('bridge emergencies: detector, muster and CO₂ interlock, flooding and the watertight doors', async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 1366, height: 768 });
    const press = (id) => page.click(`#emergency [data-em="${id}"]`);
    const advance = (seconds) => page.evaluate((n) => {
      const s = bridge3d.session, end = s.time + n;
      s.paused = true;
      while (!s.result && s.time < end) s.step();
    }, seconds);
    for (const [mode, light] of [['fire', 'day'], ['fire', 'night'], ['flooding', 'day'], ['flooding', 'night']]) {
      await open(page, `${srv.url}?area=istanbul&layout=bridge&seed=9&fx=lite&sound=off&voice=off&emergency=${mode}&daylight=${light}`);
      await ready(page);
      await page.waitForFunction(() => bridge3d.view3d?.renders > 2, null, { timeout: T(30000) });
      await advance(6);
      await page.waitForSelector('#emergency [data-em="ack"]:enabled', { timeout: T(10000) });
      await press('silence'); await press('ack'); await press('master');
      assert.match(await page.textContent('#em-state'), /ACK/);
      if (mode === 'fire') {
        await press('patrol'); await advance(9);
        await page.waitForFunction(() => document.querySelector('#em-reply').textContent.includes('beyond control'));
      } else { await press('close'); await press('sound'); }
      await press('alarm'); await press('muster'); await advance(30);
      if (mode === 'fire') {
        await press('fans'); await press('dampers'); await press('pump');
        assert.equal(await page.isEnabled('[data-em="release"]'), false);
      } else {
        await press('patch');
        assert.match(await page.textContent('#em-list'), /STBD/);
        assert.match(await page.textContent('#em-wt'), /All shut/);
      }
      await page.evaluate(() => { if (!document.querySelector('#coach').hidden) document.querySelector('#coach-ok').click(); });
      await shot(page, `emergency-${mode}-${light}.png`);
      if (mode === 'flooding' && light === 'day') {
        await press('radio');
        assert.equal(await page.isVisible('#dsc'), true);
        assert.equal(await page.isVisible('#emergency'), false);
      }
      if (mode === 'fire' && light === 'day') {
        await advance(20); await press('count'); await press('doors'); await press('isolate'); await press('arm');
        assert.equal(await page.isEnabled('[data-em="release"]'), false);
        await advance(21); await press('release');
        assert.equal(await page.evaluate(() => bridge3d.session.own.engine), 0);
        await tool(page, '#btn-debrief'); await page.waitForSelector('#result[open]', { timeout: T(20000) });
        assert.equal(await page.getAttribute('#criteria tr[data-crit="em-release"]', 'data-pass'), 'true');
        await page.keyboard.press('Escape');
      }
    }
    await page.setViewportSize(size);
  });

  group = 4;
  await step('Sandettie DW: a CBD tanker, a crossing and its debrief from a link', async () => {
    await open(page, `${srv.url}?area=dover&dwr=drill&seed=3&no3d=1&layout=bridge`);
    await ready(page);
    await page.waitForSelector('#conning #ship-status:visible', { timeout: T(10000) });
    assert.equal(await page.textContent('#ship-status'), 'CBD');
    const first = await page.evaluate(() => {
      const s = bridge3d.session;
      const w = s.dwr.crossings[0];
      while (!w.ship && !s.result && s.time < 120) s.step(0.25);
      s.end('End of the watch.');
      return [s.own.status, s.sensors().aisNav, w.ship?.crossing, s.traffic.ships.includes(w.ship)];
    });
    assert.deepEqual(first, ['cbd', 4, 'ferry', true]);
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    const rows = await page.textContent('#criteria');
    assert.match(rows, /Deep-water route/);
    assert.match(rows, /Dover–Dunkirk ferry.*closest.*alteration.*lowest/s);
  });
  await step('screens: two screens hold the radar and the ECDIS in one window, three give each its own, and the windows dock back', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1`);
    await ready(page);
    await page.evaluate(() => { localStorage.removeItem('bridge3d.screens'); localStorage.removeItem('bridge3d.panes'); });
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1`);
    await ready(page);
    const box = (p, sel) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height }; }, sel);
    const pressed = () => page.evaluate(() => document.querySelector('[data-screens][aria-pressed="true"]')?.dataset.screens);
    assert.equal(await pressed(), '1');
    assert.equal(await page.isHidden('#screens-note'), true, 'nothing to offer on a first visit');
    const win0 = await box(page, '#window-panel');
    // Two screens, in a browser without the Window Management API: one window, the radar and the ECDIS side by side.
    await page.evaluate(() => { window.getScreenDetails = undefined; });
    const [pair] = await Promise.all([page.waitForEvent('popup'), page.click('[data-screens="2"]')]);
    pair.on('pageerror', (e) => errors.push(`popup pageerror: ${e.message}`));
    await pair.waitForSelector('#stations[data-popout="ecdis-radar"] > #ecdis-panel', { state: 'attached' });
    await pair.waitForSelector('#stations > #radar-panel', { state: 'attached' });
    await pair.waitForFunction(() => document.querySelector('#radar-canvas').clientWidth > 200 && document.querySelector('#ecdis-panel canvas')?.clientWidth > 200, null, { timeout: T(10000) });
    const [e, r] = [await box(pair, '#ecdis-panel'), await box(pair, '#radar-panel')];
    assert.ok(e.right <= r.left && Math.abs(e.height - r.height) < 2, `side by side: ${JSON.stringify([e, r])}`);
    // A divider between them, over the gap; its arrows move it and give no helm order.
    // (Placed when the window's layout settles: its stylesheets may still be arriving.)
    await pair.waitForFunction(() => {
      const [s, a, b] = ['.pane-split-col', '#ecdis-panel', '#radar-panel'].map((q) => document.querySelector(q).getBoundingClientRect());
      return s.left < a.right && s.right > b.left && Math.abs(s.height - a.height) < 2;
    }, null, { timeout: T(5000), polling: 100 }).catch(async () => assert.fail(`the divider sits over the gap: ${JSON.stringify([await box(pair, '.pane-split-col'), e, r])}`));
    const split = await box(pair, '.pane-split-col');
    const helm0 = await page.evaluate(() => bridge3d.session.own.helm);
    await pair.focus('.pane-split-col');
    await pair.keyboard.press('ArrowRight');
    await pair.waitForFunction((w) => document.querySelector('#ecdis-panel').getBoundingClientRect().width > w + 10, e.width, { timeout: T(3000) });
    assert.equal(await page.evaluate(() => bridge3d.session.own.helm), helm0);
    // The steps: drag it to screen 2 and go full screen (the button is there).
    assert.match(await pair.textContent('.pop-bar-text'), /^Drag this window to screen 2, then press Go full screen \(or F11/);
    assert.equal(await pair.isVisible('.pop-bar .pop-fs'), true);
    assert.match(await page.textContent('#screens-note'), /2 screens: Drag the radar and ECDIS window to screen 2, then press Go full screen or F11/);
    // The page keeps the 3D window and the conning, and the window takes the room the displays had.
    assert.equal(await page.$('#stations > #ecdis-panel'), null);
    assert.equal(await page.$('#stations > #radar-panel'), null);
    assert.ok((await box(page, '#window-panel')).height > win0.height * 1.6, 'the 3D window takes the displays\' room');
    assert.equal(await pressed(), '2');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('bridge3d.screens'))), { count: 2 });
    // Keys work in that window too.
    await page.evaluate(() => { bridge3d.session.own.helm = 10; });
    await pair.evaluate(() => document.activeElement?.blur());
    await pair.keyboard.press('x');
    assert.equal(await page.evaluate(() => bridge3d.session.own.helm), 0, 'midships from the two-screen window');
    // Three screens, with the API stubbed (real placement is checked by hand): the page's screen is 1,
    // the ECDIS goes on the next screen to the right, the radar on the one after, each filling its screen.
    await page.evaluate(() => {
      const scr = (left, label) => ({ left, top: 0, width: 1920, height: 1080, availLeft: left, availTop: 0, availWidth: 1920, availHeight: 1040, label });
      const one = scr(0, 'one'), two = scr(1920, 'two'), three = scr(3840, 'three');
      window.getScreenDetails = async () => ({ currentScreen: one, screens: [three, one, two] });
      const open = window.open.bind(window);
      globalThis.opened = [];
      window.open = (...a) => { globalThis.opened.push(a[2]); return open(...a); };
    });
    const pops = [];
    const onPop = (p) => { pops.push(p); p.on('pageerror', (err) => errors.push(`popup pageerror: ${err.message}`)); };
    page.on('popup', onPop);
    await Promise.all([pair.waitForEvent('close'), page.click('[data-screens="3"]')]);
    await page.waitForFunction(() => bridge3d.panes.windowOf('ecdis') === 'ecdis' && bridge3d.panes.windowOf('radar') === 'radar', null, { timeout: T(10000) });
    page.off('popup', onPop);
    assert.equal(pops.length, 2, 'two windows from one click');
    assert.deepEqual(await page.evaluate(() => globalThis.opened), ['popup,left=1920,top=0,width=1920,height=1040', 'popup,left=3840,top=0,width=1920,height=1040']);
    const [ecdisWin, radarWin] = pops;
    await ecdisWin.waitForSelector('#stations > #ecdis-panel', { state: 'attached' });
    assert.equal(await ecdisWin.$('#radar-panel'), null);
    await radarWin.waitForSelector('#stations > #radar-panel', { state: 'attached' });
    assert.equal(await radarWin.$('#ecdis-panel'), null);
    assert.match(await ecdisWin.textContent('.pop-bar-text'), /^On screen 2: press Go full screen/);
    assert.match(await radarWin.textContent('.pop-bar-text'), /^On screen 3: press Go full screen/);
    assert.match(await page.textContent('#screens-note'), /3 screens: the ECDIS is on screen 2 and the radar is on screen 3/);
    assert.equal(await pressed(), '3');
    // Closing a window docks its panel back into the page.
    await ecdisWin.close();
    await page.waitForSelector('#stations > #ecdis-panel', { state: 'attached', timeout: T(5000) });
    assert.equal(await pressed(), '1');
    assert.equal(await page.isHidden('#screens-note'), true, 'the steps go with their windows');
    await radarWin.close();
    await page.waitForSelector('#stations > #radar-panel', { state: 'attached', timeout: T(5000) });
    assert.equal((await page.textContent('#radar-panel .pop-btn')).trim(), 'POP OUT');
    // The choice is kept: the next start offers it, and opens nothing until it is clicked.
    const pages0 = context.pages().length;
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1`);
    await ready(page);
    await page.waitForSelector('#screens-note:not([hidden])', { timeout: T(5000) });
    assert.match(await page.textContent('#screens-note'), /Last time the bridge was laid out over 3 screens/);
    assert.deepEqual(await page.evaluate(() => bridge3d.panes.out), []);
    assert.equal(context.pages().length, pages0, 'no window opened on its own');
    await page.evaluate(() => { window.getScreenDetails = undefined; });
    const again = [];
    const onAgain = (p) => again.push(p);
    page.on('popup', onAgain);
    await page.click('.screens-actions button');
    await page.waitForFunction(() => bridge3d.panes.windowOf('ecdis') === 'ecdis' && bridge3d.panes.windowOf('radar') === 'radar', null, { timeout: T(10000) });
    page.off('popup', onAgain);
    assert.equal(again.length, 2);
    // One screen brings both back and closes their windows.
    await Promise.all([...again.map((p) => p.waitForEvent('close')), page.click('[data-screens="1"]')]);
    await page.waitForSelector('#stations > #ecdis-panel', { state: 'attached', timeout: T(5000) });
    await page.waitForSelector('#stations > #radar-panel', { state: 'attached', timeout: T(5000) });
    assert.equal(await pressed(), '1');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('bridge3d.screens'))), { count: 1 });
    await page.evaluate(() => { localStorage.removeItem('bridge3d.screens'); localStorage.removeItem('bridge3d.panes'); });
    // The page back in front, with frames again: on CI the page that opened those windows can be left
    // without animation frames for a while, and the next step's waits on them run out.
    await page.bringToFront();
    await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))), null, { timeout: T(10000) });
  });

  await step('controls: an order on a key of the trainee\'s choice, and a controller\'s wheel and lever', async () => {
    await page.evaluate(() => localStorage.removeItem('bridge3d.input')).catch(() => {});
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1`);
    await ready(page);
    // The controller's status is drawn on animation frames.
    assert.equal(await page.evaluate(() => document.visibilityState), 'visible', 'the page is shown');
    // A fake controller: axis 0 a wheel, axis 1 a lever; button 0 free.
    await page.evaluate(() => {
      const pad = { id: 'Test wheel', connected: true, axes: [0, 0], buttons: [{ pressed: false }, { pressed: false }] };
      globalThis.testPad = pad;
      navigator.getGamepads = () => [pad];
    });
    await page.keyboard.press('F1');
    await page.click('#btn-controls');
    await page.waitForSelector('#controls[open]');
    assert.equal(await page.evaluate(() => document.querySelector('#help').open), false);
    // Put "acknowledge" on G: the key field shows it, G acknowledges and K no longer does.
    await page.click('.key-slot[data-action="ack"][data-slot="0"]');
    assert.match(await page.textContent('#controls-note'), /Press a key for "Acknowledge the top alert"/);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#controls').open), true, 'Escape cancels the capture, not the dialog');
    await page.click('.key-slot[data-action="ack"][data-slot="0"]');
    await page.keyboard.press('G');
    assert.equal((await page.textContent('.key-slot[data-action="ack"][data-slot="0"]')).trim(), 'G');
    // A key on another order moves.
    await page.click('.key-slot[data-action="ack"][data-slot="1"]');
    await page.keyboard.press('x');
    assert.match(await page.textContent('#controls-note'), /X moved here from "Midships/);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'ack', 'focus stays on the slot');
    // The controller: use it, with the lever on axis 1.
    await page.check('#pad-form [name="padEnabled"]');
    await page.selectOption('#pad-form [name="engineAxis"]', '1');
    await page.waitForFunction(() => /Test wheel/.test(document.querySelector('#pad-status').textContent), null, { timeout: T(3000) });
    await page.click('.pad-slot[data-action="pause"]');
    await page.evaluate(() => { testPad.buttons[0].pressed = true; });
    await page.waitForFunction(() => /Pad 0/.test(document.querySelector('.pad-slot[data-action="pause"]').textContent), null, { timeout: T(3000) });
    await page.evaluate(() => { testPad.buttons[0].pressed = false; });
    assert.equal(await page.evaluate(() => bridge3d.session.paused), false, 'trying the controller out in the dialog gives no orders');
    await page.click('#controls .controls-foot button.primary');
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('bridge3d.input')));
    assert.deepEqual(kept.keys.ack, ['g', 'x']);
    assert.equal(kept.buttons.pause, 0);
    // The keys sheet shows the new keys.
    await page.keyboard.press('F1');
    assert.match(await page.textContent('#help-keys'), /G or X\s*Acknowledge/);
    assert.match(await page.textContent('#help-keys'), /Space or Pad 0\s*Pause/);
    await page.keyboard.press('Escape');
    // The new keys and the controller act on the ship.
    const st = () => page.evaluate(() => ({ helm: bridge3d.session.own.helm, tel: bridge3d.session.own.telegraph, paused: bridge3d.session.paused, mode: bridge3d.session.steering.mode }));
    await page.evaluate(() => { bridge3d.session.own.helm = 10; });
    await page.keyboard.press('x');
    assert.equal((await st()).helm, 10, 'X is no longer midships');
    // (A controller's order is someone at the controls too: a new version waits for the next open.)
    await page.evaluate(() => { delete document.documentElement.dataset.used; testPad.axes[0] = 0.55; testPad.axes[1] = -0.55; });
    await page.waitForFunction(() => bridge3d.session.own.helm === 18 && bridge3d.session.own.telegraph === 2, null, { timeout: T(3000) });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.used), '1', 'the controller\'s order marks the page in use');
    await page.evaluate(() => { delete document.documentElement.dataset.used; });
    await page.mouse.move(400, 300);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => document.documentElement.dataset.used === '1', null, { timeout: T(3000) });
    await page.evaluate(() => { testPad.axes[1] = 0; });
    await page.waitForFunction(() => bridge3d.session.own.telegraph === 0, null, { timeout: T(3000) });
    // The axes act only when they move: a key order stands while the wheel rests.
    await page.keyboard.press('ArrowLeft');
    assert.equal((await st()).helm, 13);
    await page.evaluate(() => { testPad.buttons[0].pressed = true; });
    await page.waitForFunction(() => bridge3d.session.paused, null, { timeout: T(3000) });
    await page.evaluate(() => { testPad.buttons[0].pressed = false; });
    await page.keyboard.press(' ');
    assert.equal((await st()).paused, false);
    // NFU on a held button: a dialog opened while it is held lets the tiller go.
    await page.evaluate(() => { bridge3d.input.bindButton('port', 1); bridge3d.session.steering.setMode('nfu'); testPad.buttons[1].pressed = true; });
    await page.waitForFunction(() => bridge3d.session.steering.tiller === -1, null, { timeout: T(3000) });
    await page.keyboard.press('F1');
    await page.waitForFunction(() => bridge3d.session.steering.tiller === 0, null, { timeout: T(3000) });
    await page.evaluate(() => { testPad.buttons[1].pressed = false; });
    await page.keyboard.press('Escape');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await page.evaluate(() => bridge3d.session.steering.tiller), 0, 'the tiller stays let go');
    // NFU on a key typed with Shift: let go of Shift first, then the key, and the tiller stops.
    await page.evaluate(() => { bridge3d.input.bindKey('stbd', 1, '?'); bridge3d.session.steering.setMode('nfu'); });
    await page.keyboard.down('Shift');
    await page.keyboard.down('?');
    assert.equal(await page.evaluate(() => bridge3d.session.steering.tiller), 1);
    await page.keyboard.up('Shift');
    await page.keyboard.up('?');
    assert.equal(await page.evaluate(() => bridge3d.session.steering.tiller), 0, 'released with the modifier let go first');
    await page.evaluate(() => bridge3d.input.bindKey('stbd', 1, 'd'));
    // Another controller taking over gives nothing for where it rests or what it already holds.
    await page.evaluate(() => {
      bridge3d.session.steering.setMode('hand');
      bridge3d.session.setHelm(0);
      bridge3d.session.setTelegraph(1);
      const other = { id: 'Second wheel', index: 1, connected: true, axes: [1, -1], buttons: [{ pressed: true }, { pressed: false }] };
      navigator.getGamepads = () => [null, other];
    });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    const after = await st();
    assert.deepEqual([after.helm, after.tel, after.paused], [0, 1, false], 'no orders from the new controller at rest');
    await page.evaluate(() => { navigator.getGamepads = () => [testPad]; bridge3d.input.bindButton('port', null); });
    // Reset brings the defaults back.
    await page.keyboard.press('F1');
    await page.click('#btn-controls');
    await page.click('#controls-reset');
    await page.click('#controls .controls-foot button.primary');
    await page.keyboard.press('x');
    assert.equal((await st()).helm, 0);
    await page.evaluate(() => { localStorage.removeItem('bridge3d.input'); delete navigator.getGamepads; });
  });

  await step('signal lamp: Y lights it and its flash is read back; AA keyed, the ship ahead in its beam answers with her name', async () => {
    await page.evaluate(() => localStorage.removeItem('bridge3d.input')).catch(() => {});
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1&daylight=night&mode=training`);
    await ready(page);
    assert.equal(await page.textContent('#lamp-rx'), 'Lamp: nothing seen');
    // A lane ship 800 m dead ahead, the rest well away.
    const name = await page.evaluate(() => {
      const s = bridge3d.session, h = s.own.heading * Math.PI / 180;
      const t = s.traffic.ships.find((x) => x.status === 'underway' && !x.crossing && x.spec?.name);
      t.e = s.own.e + 800 * Math.sin(h); t.n = s.own.n + 800 * Math.cos(h); t.heading = (s.own.heading + 180) % 360;
      for (const x of s.traffic.ships) if (x !== t && Math.hypot(x.e - s.own.e, x.n - s.own.n) < 6000) { x.e = s.own.e - 9000 - 300 * (x.id % 10); x.n = s.own.n - 9000; }
      return t.spec.name;
    });
    // Y held lights the lamp and the button; let go, the flash is read back.
    await page.keyboard.down('y');
    assert.equal(await page.evaluate(() => document.querySelector('#btn-lamp').hasAttribute('data-lit')), true);
    await page.waitForTimeout(400);
    await page.keyboard.up('y');
    assert.equal(await page.evaluate(() => document.querySelector('#btn-lamp').hasAttribute('data-lit')), false);
    await page.waitForFunction(() => document.querySelector('#lamp-rx').textContent.startsWith('Lamp sent'), null, { timeout: T(10000) })
      .catch(async (e) => { throw new Error(`${e.message}; seen: ${await page.textContent('#lamp-rx')}`); });
    // A A (dot dash, dot dash) keyed at 0.4 s a unit on the page's clock, ending now: a busy runner's late
    // key events once read it as B. The reader's timing is tests/lamp.test.mjs's.
    await page.evaluate(() => {
      const U = 0.4, t0 = performance.now() / 1000 - 13 * U - 0.05;
      for (const [a, b] of [[0, 1], [2, 5], [8, 9], [10, 13]]) { bridge3d.lamps.key(true, t0 + a * U); bridge3d.lamps.key(false, t0 + b * U); }
    });
    await page.waitForFunction(() => document.querySelector('#lamp-rx').textContent === 'Lamp sent: AA', null, { timeout: T(10000) })
      .catch(async (e) => { throw new Error(`${e.message}; seen: ${await page.textContent('#lamp-rx')}`); });
    // She answers DE and her name, read off her flashes.
    const letters = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
    await page.waitForFunction(() => document.querySelector('#lamp-rx').dataset.kind === 'seen', null, { timeout: T(60000) })
      .catch(async (e) => { throw new Error(`${e.message}; seen: ${await page.textContent('#lamp-rx')}`); });
    assert.equal(await page.textContent('#lamp-rx'), await page.evaluate(() => document.querySelector('#lamp-rx').textContent));
    assert.match(await page.textContent('#lamp-rx'), new RegExp(`^Lamp seen bearing \\d{3}° \\((ahead|\\d+° to (port|starboard))\\): DE ${letters}$`));
    assert.ok(await page.evaluate(() => bridge3d.session.record.events.some((e) => e.text === 'Lamp sent: AA')));
  });

  await step('pilot boarding: the boat calls; the ladder rigged from the bridge as asked; a ladder to weather throws the pilot off it, an alarm, and the engine stopped for him', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1&daylight=day&mode=training&pilot=drill`);
    await ready(page);
    assert.equal(await page.evaluate(() => bridge3d.session.pilot.drill), true, 'pilot=drill taken');
    assert.equal(await page.evaluate(() => bridge3d.session.pilot.call()), true);
    await page.waitForFunction(() => /^Pilot boat: (PILOT LADDER|COMBINATION ARRANGEMENT) ON YOUR (PORT|STARBOARD) SIDE, [\d.]+ METRES? ABOVE THE WATER/.test(document.querySelector('#status').textContent), null, { timeout: T(10000) })
      .catch(async (e) => { throw new Error(`${e.message}; status: ${await page.textContent('#status')}`); });
    // The ladder panel: what the boat asked for and her freeboard; none rigged until the bridge rigs it.
    await page.waitForSelector('#ladder:not([hidden])', { timeout: T(5000) });
    const ask = await page.evaluate(() => ({ ...bridge3d.session.pilot.ask }));
    assert.match(await page.textContent('#ladder-ask'), new RegExp(`^Pilot asks: ${ask.side > 0 ? 'starboard' : 'port'} side, ${ask.heightM} m above water, (pilot ladder|combination arrangement) · freeboard \\d+\\.\\d m$`));
    assert.equal(await page.textContent('#ladder-note'), 'Not rigged.');
    // Too high first: the panel says what the boat will say.
    await page.click(`#ladder [data-ladder-side="${ask.side}"]`);
    await page.selectOption('#ladder-height', '5');
    await page.selectOption('#ladder-arr', ask.arrangement);
    await page.click('#ladder-rig');
    await page.waitForFunction(() => document.querySelector('#ladder-note').classList.contains('ladder-bad') && /too high/i.test(document.querySelector('#ladder-note').textContent), null, { timeout: T(5000) });
    await page.selectOption('#ladder-height', String(ask.heightM));
    await page.click('#ladder-rig');
    await page.waitForFunction(() => /^Rigged: (port|starboard) side, [\d.]+ m, (pilot ladder|combination arrangement) \(a climb of [\d.]+ m\)$/.test(document.querySelector('#ladder-note').textContent), null, { timeout: T(5000) })
      .catch(async (e) => { throw new Error(`${e.message}; note: ${await page.textContent('#ladder-note')}`); });
    assert.equal(await page.evaluate(() => bridge3d.session.pilot.rigFault()), null);
    // (No 3D window here: nothing for its camera at the ladder to show.)
    assert.equal(await page.isDisabled('#ladder-watch'), true);
    // Out, it is a pilot vessel in the traffic (the radar and the AIS have it).
    await page.waitForFunction(() => bridge3d.session.traffic.ships.some((t) => t.pilotBoat && t.spec.type === 'pilot' && t.status === 'pilot'), null, { timeout: T(5000) });
    // On the ladder with the sea on that side for longer than a moderate sea allows: at the speed asked, steady.
    await page.evaluate(() => {
      const s = bridge3d.session, p = s.pilot;
      Object.assign(p, { state: 'alongside', climb: 0, wet: 99 });
      Object.assign(p.boat, { by: true, off: 1, e: s.own.e, n: s.own.n });
      s.own.env.windFrom = (s.own.heading + p.side * 45 + 360) % 360;
      s.own.speed = 7 * 1852 / 3600;
      s.own.rot = 0;
    });
    await page.waitForFunction(() => document.querySelector('[data-alert="pilot-water"]'), null, { timeout: T(10000) })
      .catch(async (e) => { throw new Error(`${e.message}; pilot: ${await page.evaluate(() => bridge3d.session.pilot.state)}`); });
    assert.match(await page.textContent('#status'), /THE PILOT IS IN THE WATER/);
    await page.click('#telegraph [data-order="0"]');
    await page.waitForFunction(() => bridge3d.session.pilot.stoppedAt !== null, null, { timeout: T(20000) });
    assert.ok(await page.evaluate(() => bridge3d.session.record.events.some((e) => /^The pilot fell from the ladder, (port|starboard) side/.test(e.text))));
  });

  await step('restricted visibility: fog signal programme, whistle, a signal heard and the debrief', async () => {
    // The default keys, even if the step before failed with its own keys kept (run alone, the page is
    // still blank and has none).
    await page.evaluate(() => localStorage.removeItem('bridge3d.input')).catch(() => {});
    await open(page, `${srv.url}?area=istanbul&seed=21&no3d=1&visibility=fog&mode=assessment`);
    await ready(page);
    assert.equal(await page.evaluate(() => bridge3d.session.vis.restricted), true);
    assert.equal(await page.textContent('#sound-rx-text'), 'Nothing heard');
    // F, F inside the settle time: set to Stopped once the key rests; Making way is passed, not sounded.
    await page.keyboard.press('f');
    await page.keyboard.press('f');
    await page.waitForFunction(() => document.querySelector('#c-fog').textContent === 'Stopped', null, { timeout: T(5000) });
    assert.deepEqual(await page.evaluate(() => { const s = bridge3d.session; s.step(); return s.fog.sounds.filter((x) => x.own).map((x) => x.pattern); }), ['PP']);
    await page.keyboard.press('f');
    await page.waitForFunction(() => document.querySelector('#c-fog').textContent === 'At anchor', null, { timeout: T(5000) });
    await page.keyboard.press('f');
    await page.waitForFunction(() => document.querySelector('#c-fog').textContent === 'Off', null, { timeout: T(5000) });
    await page.keyboard.press('f');
    await page.waitForFunction(() => document.querySelector('#c-fog').textContent === 'Making way', null, { timeout: T(5000) });
    assert.equal(await page.getAttribute('#fog-prog [data-fog="way"]', 'aria-pressed'), 'true');
    assert.match(await page.getAttribute('#fog-prog [data-fog="way"]', 'title'), /^Making way: one prolonged blast, Rule 35\(a\); sounded every 100 s, the exercise's guide within Rule 35's 2 minutes\. F steps the programme\.$/);
    assert.match(await page.getAttribute('#fog-prog [data-fog="anchor"]', 'title'), /^At anchor: the bell rung rapidly \(then the gong aft, 100 m or more\), Rule 35\(g\); sounded every 50 s/);
    // The status line stays short: the interval and its guide are in the tooltip.
    assert.ok((await page.textContent('#status')).length <= 80, await page.textContent('#status'));
    await page.click('#fog-prog [data-fog="stopped"]');
    assert.equal(await page.evaluate(() => bridge3d.session.fog.programme), 'stopped');
    await page.click('#fog-prog [data-fog="way"]');
    // A held key gives one blast, not one per repeat.
    await page.keyboard.down('g');
    await page.keyboard.down('g');
    await page.keyboard.up('g');
    assert.equal(await page.evaluate(() => bridge3d.session.fog.blasts.length), 1);
    // The WHISTLE button lights while own whistle sounds; • and Shift+G add short blasts.
    await page.waitForFunction(() => document.querySelector('#btn-whistle').hasAttribute('data-sounding'), null, { timeout: T(5000) });
    await page.click('#btn-short');
    await page.keyboard.press('Shift+G');
    assert.deepEqual(await page.evaluate(() => bridge3d.session.fog.blasts.map((b) => b.kind).join('')), 'PSS');
    // A ship 0.8 nm ahead sounds within two minutes: heard ahead on the sound reception system.
    await page.evaluate(() => {
      // A lane ship, not a ferry on her crossing.
      const s = bridge3d.session, t = s.traffic.ships.find((x) => x.status === 'underway' && !x.crossing);
      t.e = s.own.e; t.n = s.own.n + 1500; t.heading = 180;
      // The only one in earshot: the rest well away.
      for (const x of s.traffic.ships) if (x !== t && x.status !== 'towed' && Math.hypot(x.e - s.own.e, x.n - s.own.n) < 4000) x.n = s.own.n + 9000 + 300 * (x.id % 10);
      const end = s.time + 130;
      while (s.time < end && !s.result && !s.fog.heard.some((h) => h.id === t.id)) s.step();
    });
    await page.waitForFunction(() => document.querySelector('#sound-rx-text').textContent !== 'Nothing heard', null, { timeout: T(5000) });
    assert.ok(await page.locator('#sound-rx [data-sector][data-on]').count() >= 1);
    // The screen reader's live text changes with every signal heard, the same signal again included.
    const said1 = await page.textContent('#sound-rx-say');
    assert.match(said1, /^\d\d:\d\d:\d\d fog signal heard: one prolonged blast, ahead\.$/);
    await page.evaluate(() => {
      // Kept dead ahead for her next signal (the sector's edge is only ±11°).
      const s = bridge3d.session, n = s.fog.heardTotal, end = s.time + 130, id = s.fog.heard.at(-1).id;
      const t = s.traffic.ships.find((x) => x.id === id);
      while (s.time < end && !s.result && s.fog.heardTotal === n) { t.e = s.own.e; t.n = s.own.n + 800; t.heading = 180; s.step(); }
    });
    await page.waitForFunction((was) => document.querySelector('#sound-rx-say').textContent !== was, said1, { timeout: T(5000) });
    assert.match(await page.textContent('#sound-rx-say'), /fog signal heard: one prolonged blast, ahead\.$/);
    // The debrief judges the fog signals.
    await page.evaluate(() => { const s = bridge3d.session; const t = s.traffic.ships[0]; t.e = s.own.e; t.n = s.own.n + 40; s.step(); });
    await page.waitForSelector('#result[open]', { timeout: T(20000) });
    assert.equal(await page.locator('#criteria tr[data-crit="fog"]').count(), 1);
    assert.match(await page.textContent('#criteria tr[data-crit="fog"]'), /Rule 35/);
    assert.ok(await page.locator('#replay-events li', { hasText: 'Fog signal programme: making way' }).count() >= 1);
    // F and G do nothing while a dialog is open, nor after the result.
    const before = await page.evaluate(() => ({ prog: bridge3d.session.fog.programme, blasts: bridge3d.session.fog.blasts.length, sounds: bridge3d.session.fog.soundsTotal, status: document.querySelector('#status').textContent }));
    await page.keyboard.press('f');
    await page.keyboard.press('g');
    await page.waitForTimeout(T(1000));
    const after = await page.evaluate(() => ({ prog: bridge3d.session.fog.programme, blasts: bridge3d.session.fog.blasts.length, sounds: bridge3d.session.fog.soundsTotal, status: document.querySelector('#status').textContent }));
    assert.deepEqual(after, before);
    await page.keyboard.press('Escape');
    // Nor its buttons: they are off once the run is over.
    assert.equal(await page.isDisabled('#fog-prog [data-fog="stopped"]'), true);
    assert.equal(await page.evaluate(() => document.querySelector('#status').textContent), before.status, 'no programme set after the result');
  });

  await step('a finished run: marked over, the clock and the ship take no more orders', async () => {
    // Left from the step before: the run ended in a collision and the debrief was closed.
    assert.equal(await page.textContent('#phase'), 'Run over · see the Debrief');
    assert.equal(await page.isDisabled('#btn-pause'), true);
    assert.equal(await page.isDisabled('#btn-warp'), true);
    const tel = await page.evaluate(() => { const s = bridge3d.session; s.setTelegraph(4); s.setHelm(20); return [s.own.telegraph, s.own.helm]; });
    assert.notEqual(tel[0], 4, 'no engine order after the result');
    await page.keyboard.press('Space');
    assert.match(await page.textContent('#status'), /The run is over/);
    // The conning's controls are off too, and the briefing offers a fresh run, not the ended one.
    assert.equal(await page.isDisabled('#helm'), true);
    assert.equal(await page.isDisabled('#telegraph button >> nth=0'), true);
    assert.equal(await page.isDisabled('#steer-mode button >> nth=0'), true);
    assert.equal(await page.isDisabled('#fog-prog button >> nth=0'), true);
    await tool(page, '#btn-brief');
    assert.equal(await page.textContent('#brief-start'), 'Run again');
    await page.click('#brief-start');
    await page.waitForFunction(() => bridge3d.session && !bridge3d.session.result && document.documentElement.dataset.phase === 'run');
    assert.equal(await page.isDisabled('#helm'), false);
  });

  await step('rewind: back 3 minutes from the debrief, the run as it stood then, the conn hers again; both runs in the debrief', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=7&no3d=1&mode=training`);
    await ready(page);
    // A watch: slow ahead, 5° to starboard for half a minute; where she and the traffic were at 3 min 40 s kept.
    const kept = await page.evaluate(() => {
      const s = bridge3d.session;
      s.paused = true;
      const run = (until) => { while (s.time < until - 1e-9 && !s.result) s.step(); };
      s.setTelegraph(1);
      run(60); s.setHelm(5); run(90); s.setHelm(0);
      run(220);
      const at = JSON.stringify([s.own.e, s.own.n, s.own.heading, s.traffic.ships.map((t) => [t.id, t.e, t.n])]);
      run(400);
      return { at, end: s.time, result: s.result?.kind ?? null, inputs: s.inputs.log.length };
    });
    assert.deepEqual([kept.end, kept.result], [400, null]);
    assert.ok(kept.inputs < 40, `${kept.inputs} inputs logged`);
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open] #btn-rewind:not([hidden])');
    assert.equal(await page.textContent('#btn-rewind'), 'Rewind 3 min');
    assert.equal(await page.isHidden('#runs-sec'), true);
    await page.click('#btn-rewind');
    await page.waitForFunction(() => bridge3d.session?.branchAt === 220, null, { timeout: T(20000) });
    const now = await page.evaluate(() => {
      const s = bridge3d.session;
      return { at: JSON.stringify([s.own.e, s.own.n, s.own.heading, s.traffic.ships.map((t) => [t.id, t.e, t.n])]), paused: s.paused, phase: document.documentElement.dataset.phase, runs: s.runs.length, debrief: document.querySelector('#result').open };
    });
    assert.equal(now.at, kept.at, 'she and every ship where they were');
    assert.deepEqual([now.paused, now.phase, now.runs, now.debrief], [true, 'run', 1, false]);
    assert.match(await page.textContent('#status'), /Rewound to 00:03:40, paused/);
    // Another order from there: the debrief has both runs, and their tracks.
    await page.evaluate(() => { const s = bridge3d.session; s.setHelm(-10); while (s.time < 330 && !s.result) s.step(); });
    await tool(page, '#btn-debrief');
    await page.waitForSelector('#result[open] #runs-sec:not([hidden])');
    assert.equal(await page.locator('#runs tbody tr').count(), 2);
    assert.match(await page.textContent('#runs tbody tr >> nth=0'), /First run\s*Under way/);
    assert.match(await page.textContent('#runs tbody tr >> nth=1'), /This run, from 00:03:40/);
    await shot(page, 'rewind-debrief.png');
    await page.keyboard.press('Escape');
  });

  await step('keys after a mouse click, the palette for both displays, a link with unknown options', async () => {
    await open(page, `${srv.url}?area=istanbul&seed=abc&visibility=foggy&precip=snow&no3d=1`);
    await ready(page);
    assert.match(await page.textContent('#status'), /Ignored in the link: visibility=foggy, precip=snow, seed=abc/);
    assert.equal(await page.evaluate(() => bridge3d.session.vis.restricted), false, 'the default visibility');
    assert.equal(await page.evaluate(() => bridge3d.session.weather.rain), 0, 'no rain by default');
    // Space after clicking a button with the mouse is the pause key, not a second click.
    await page.click('#btn-warp');
    const warp = await page.evaluate(() => bridge3d.session.warpIndex);
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => bridge3d.session.paused), true);
    assert.equal(await page.evaluate(() => bridge3d.session.warpIndex), warp, 'the warp button not pressed again');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => bridge3d.session.paused), false);
    // Enter after a click does not press the button again either.
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => bridge3d.session.warpIndex), warp, 'Enter does not press the warp button again');
    // Nor after a dialog round trip: focus handed back to the Keys button is still the mouse's.
    await page.click('#btn-help');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => document.querySelector('#help').open), false, 'Space does not reopen the keys');
    assert.equal(await page.evaluate(() => bridge3d.session.paused), true, 'Space is the pause key');
    await page.keyboard.press('Space');
    // A button reached with Tab is still pressed by Space.
    await page.click('#fog-prog [data-fog="off"]');
    await page.keyboard.press('Tab');
    await page.focus('#btn-warp');
    const warp2 = await page.evaluate(() => bridge3d.session.warpIndex);
    await page.keyboard.press('Space');
    assert.notEqual(await page.evaluate(() => bridge3d.session.warpIndex), warp2, 'Space on the Tab-focused warp button');
    assert.equal(await page.evaluate(() => bridge3d.session.paused), false, 'and not the pause key');
    // The ECDIS palette button sets the radar's too.
    await page.click('#ecdis-panel [data-act="palette"]');
    const pal = await page.evaluate(() => [bridge3d.ecdis.state.settings.palette, bridge3d.radar.state.palette]);
    assert.equal(pal[1], pal[0] === 'day' ? 'day' : 'night');
  });

  await step('SAR drill: the MRCC\'s relay at night, the ECDIS planner takes its position, the lookout finds the person, recovered alongside', async () => {
    await open(page, `${srv.url}?area=imazu&seed=21&no3d=1&sar=piw&mode=training`);
    await ready(page);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.daylight), 'night', 'the scenario\'s night');
    await page.evaluate(() => { const s = bridge3d.session; while (s.time < 21 && !s.result) s.step(); });
    assert.equal(await page.evaluate(() => bridge3d.session.sarDrill.state), 'searching');
    await page.waitForFunction(() => /MAYDAY RELAY from the MRCC: a person in the water/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: T(10000) });
    await page.waitForFunction(() => (bridge3d.lastAlerts ?? []).some((a) => a.id === 'sar'), null, { timeout: T(10000) });
    // The ECDIS's planner: the relay's position and its object.
    await page.click('[data-layout-btn="ecdis"]');
    await page.click('#ecdis-panel .ec-mode[data-act="sar"]');
    await page.click('#ecdis-panel [data-act="sarAlert"]');
    assert.deepEqual(await page.evaluate(() => { const S = bridge3d.ecdis.state.sar, a = bridge3d.session.sarDrill.alert.lkp; return [S.object, Math.round(S.lkp.e - a.e), Math.round(S.lkp.n - a.n)]; }), ['piw-lifejacket', 0, 0]);
    assert.match(await page.textContent('#ecdis-panel [data-sar="datum"]'), /°/);
    await page.focus('#ecdis-panel [data-out="sar"]');
    await page.keyboard.press('Escape');
    // Up to it: the lookout sees the light; alongside and stopped, the person recovered.
    const found = await page.evaluate(() => {
      const s = bridge3d.session, d = s.sarDrill, o = d.object, own = s.own;
      Object.assign(own, { e: o.e - 0.25 * 1852, n: o.n, heading: 90 });
      for (let k = 0; k < 4000 && !d.detected.eye; k++) { Object.assign(own, { e: o.e - 0.25 * 1852, n: o.n }); s.step(); }
      return d.detected.eye ? { sensor: d.firstDetection.sensor, nm: d.detected.eye.rangeNm } : null;
    });
    assert.ok(found && found.sensor === 'eye' && found.nm < 0.3, JSON.stringify(found));
    await page.waitForFunction(() => /Lookout: the person in the water in sight/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: T(10000) });
    const res = await page.evaluate(() => {
      const s = bridge3d.session, o = s.sarDrill.object, own = s.own;
      s.setTelegraph(0);
      for (let k = 0; k < 2000 && !s.result; k++) { Object.assign(own, { e: o.e - own.spec.B / 2 - 10, n: o.n, heading: 0, speed: 0 }); s.step(); }
      return s.result;
    });
    assert.equal(res?.kind, 'success', JSON.stringify(res));
    assert.match(res.text, /^The person in the water recovered/);
    assert.ok(!(await page.evaluate(() => bridge3d.session.flotsamWatch.struck.length)), 'alongside, not struck');
    // The run over: its debrief opens by itself.
    await page.waitForSelector('#result[open]', { timeout: T(15000) });
    assert.equal((await page.textContent('#result-title')).trim(), 'Person recovered');
    assert.match(await page.textContent('#result'), /found[\s\S]*by the lookout[\s\S]*Recovered/);
    await shot(page, 'sar-drill-debrief.png');
    await page.keyboard.press('Escape');
  });

  await step('multiplayer: the instructor sees from a trainee\'s bridge: the 3D window from her ship, and back', async () => {
    await letGo(page);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctx.setDefaultTimeout(T(30000));
    const errs = [];
    const watch = (p) => {
      p.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/GLTFLoader/.test(m.text())) errs.push(`console: ${m.text()}`); });
      return p;
    };
    try {
      const host = watch(await ctx.newPage());
      await open(host, `${srv.url}?play=host&net=local&name=Instructor&fx=lite`);
      await host.waitForSelector('#setup[open]');
      await host.click('.area-card:has(input[value="istanbul"])');
      await host.click('[data-choice="density"] .choice[data-value="light"]');
      await host.click('#setup-submit');
      await host.waitForSelector('#muster[open]');
      const code = (await host.textContent('#muster-code')).trim();
      const guest = watch(await ctx.newPage());
      await open(guest, `${srv.url}?play=join&room=${code}&net=local&name=Sea%20Cat&no3d=1&fx=lite`);
      await guest.waitForSelector('#setup[open]');
      await guest.click('#setup-submit');
      await guest.waitForSelector('#muster[open]');
      await host.waitForFunction(() => document.querySelectorAll('#muster-roster tr').length === 2, null, { timeout: T(20000) });
      await host.bringToFront();
      await host.click('#muster-start');
      await host.waitForFunction(() => bridge3d.session && bridge3d.phase === 'run', null, { timeout: T(30000) });
      // (Her ship is in the host's world from the start; a 3D host on a slow CPU may be given up for gone by her station.)
      await host.waitForFunction(() => bridge3d.view3d && !bridge3d.view3d.failed && bridge3d.view3d.renders > 2 && bridge3d.net.host.cards().some((c) => !c.mine && Number.isFinite(c.e)), null, { timeout: T(60000) }).catch(async (e) => {
        const saw = await host.evaluate(() => ({ view3d: !!bridge3d.view3d, failed: bridge3d.view3d?.failed ?? null, renders: bridge3d.view3d?.renders ?? null, cards: bridge3d.net.host.cards().map((c) => ({ mine: !!c.mine, e: c.e })) }));
        throw new Error(`${e.message}; saw ${JSON.stringify(saw)}`);
      });
      const card = await host.evaluate(() => `#ov-cards [data-seat="${bridge3d.net.host.cards().find((c) => !c.mine).seat}"]`);
      await host.evaluate(() => document.activeElement?.blur());
      await host.keyboard.press('5');
      await host.waitForFunction(() => document.querySelectorAll('#ov-cards .ov-card').length === 2, null, { timeout: T(20000) });
      // View: the 3D window from her bridge, with a bar that says whose; Esc, back to the instructor station.
      await host.click(`${card} [data-pov]`);
      await host.waitForFunction(() => bridge3d.view3d.watching !== null && !document.querySelector('#pov-bar').hidden, null, { timeout: T(15000) });
      assert.equal(await host.evaluate(() => bridge3d.layout), 'window');
      assert.match(await host.textContent('#pov-name'), /SEA CAT/i);
      const eye = await host.evaluate(() => {
        const v = bridge3d.view3d, cam = v.scene.camera.position, o = v.renderOffset;
        const her = bridge3d.session.traffic.ships.find((s) => s.id === v.watching);
        return Math.hypot(-cam.x - (her.e + o.e), cam.z - (her.n + o.n));
      });
      assert.ok(eye < 400, `the eye on her bridge (${Math.round(eye)} m off her)`);
      await host.waitForTimeout(T(800));
      await shot(host, 'itools-pov.png');
      await host.keyboard.press('Escape');
      await host.waitForFunction(() => bridge3d.layout === 'instructor' && document.querySelector('#pov-bar').hidden && bridge3d.view3d.watching === null, null, { timeout: T(5000) });

      assert.deepEqual(errs, []);
    } finally {
      await ctx.close();
    }
  });

  await step('no page errors', async () => {
    if (refetches.length) console.log(`  (reloaded for a module that did not come: ${refetches.join(' | ')})`);
    assert.deepEqual(errors, []);
  });
  await context.close();
} finally {
  await browser.close();
  await srv.close();
}

if (failed) {
  console.error(`${failed} browser check(s) failed`);
  process.exit(1);
}
console.log('All browser checks passed.');

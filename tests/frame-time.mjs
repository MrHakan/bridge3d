// Frame-time probe (#159): run by hand on a real machine, not in CI.
//
//   node tests/frame-time.mjs                     the machine's GPU (Metal on a Mac, D3D11 on Windows, else OpenGL), every case
//   node tests/frame-time.mjs --gpu=vulkan        another of ANGLE's back ends: metal | d3d11 | gl | vulkan
//   node tests/frame-time.mjs --gpu=swiftshader   CI's software renderer, for a reference
//   node tests/frame-time.mjs --only=window --seconds=10 --dpr=1
//
// It opens the Istanbul Strait by day and by night, Full and Lite, in the 3D window (FPS layout) and the
// bridge view (window, ECDIS, radar and conning), lets the models load, warms up, then records every frame
// for --seconds: the frame interval, the CPU time of the page's frame callbacks, the CPU and GPU time of the
// 3D render, and renderer.info. It prints a table and writes test-results/frame-time-<gpu>.json.
//
// Headless Chromium paces frames at the display's refresh (8.3 ms at 120 Hz here), so the frame interval
// shows dropped frames but not headroom under one refresh; the CPU and GPU columns show that.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { serve } from './serve.mjs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
// The machine's GPU through ANGLE's back end for its system, or CI's software renderer (swiftshader).
const GPU = arg('gpu', { darwin: 'metal', win32: 'd3d11' }[process.platform] ?? 'gl');
const SECONDS = Number(arg('seconds', 20));
const WARMUP = Number(arg('warmup', 5));
const DPR = Number(arg('dpr', 2));                   // a laptop's Retina screen; Full renders at up to 2, Lite at 1
const ONLY = arg('only', '');
const AREA = arg('area', 'istanbul');

const root = new URL('..', import.meta.url).pathname;
const outDir = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const gpuArgs = GPU === 'swiftshader'
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : [`--use-angle=${GPU}`, '--enable-gpu', '--ignore-gpu-blocklist'];
const srv = await serve(root);
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_EXECUTABLE_PATH || undefined,
  // Silent: no fog signals or alarms through the machine's speakers.
  args: [...gpuArgs, '--mute-audio', '--disable-audio-output']
});

const cases = [];
for (const layout of ['window', 'bridge'])
  for (const daylight of ['day', 'night'])
    for (const fx of ['full', 'lite']) cases.push({ name: `${layout}-${daylight}-${fx}`, layout, daylight, fx });

const q = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2);
};
const stats = (xs) => ({ median: q(xs, 0.5), p95: q(xs, 0.95), worst: xs.length ? +Math.max(...xs).toFixed(2) : null, n: xs.length });

const results = [];
let gpuName = null;
for (const c of cases) {
  if (ONLY && !c.name.includes(ONLY)) continue;
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: DPR });
  // Time every frame callback the page runs (the 3D loop, the ECDIS, the radar, the UI), summed per frame.
  await context.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let frameT = -1, sum = 0;
    window.__probe = { record: false, cpu: [] };
    window.requestAnimationFrame = (cb) => raf((t) => {
      if (t !== frameT) {
        if (window.__probe.record && frameT >= 0) window.__probe.cpu.push(sum);
        frameT = t; sum = 0;
      }
      const s = performance.now();
      try { cb(t); } finally { sum += performance.now() - s; }
    });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.goto(`${srv.url}?area=${AREA}&layout=${c.layout}&ship=container&seed=4&daylight=${c.daylight}&fx=${c.fx}` +
    '&mode=assessment&sound=off&voice=off', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => globalThis.bridge3d?.ready && bridge3d.session && bridge3d.view3d?.renders > 2, null, { timeout: 120000 });
  if (await page.$('#briefing[open]')) await page.click('#brief-start');
  await page.waitForFunction((night) => bridge3d.view3d.scene.dayMix === (night ? 0 : 1), c.daylight === 'night', { timeout: 60000 });
  // The models load in the background: wait until their count holds for 3 s (60 s at most).
  await page.evaluate(async () => {
    const count = () => JSON.stringify([bridge3d.view3d.models?.loaded, bridge3d.view3d.models?.hdLoaded]);
    let last = count(), since = performance.now();
    const t0 = performance.now();
    while (performance.now() - since < 3000 && performance.now() - t0 < 60000) {
      await new Promise((r) => setTimeout(r, 250));
      const now = count();
      if (now !== last) { last = now; since = performance.now(); }
    }
  });
  await page.waitForTimeout(WARMUP * 1000);
  const r = await page.evaluate(async (seconds) => {
    const v = bridge3d.view3d, renderer = v.scene.renderer, gl = renderer.getContext();
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const out = { dt: [], render: [], gpu: [], calls: [], triangles: [] };
    const pending = [];
    const collect = () => {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const query = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) out.gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(query);
      }
    };
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      let query = null;
      if (ext) { query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); }
      const s = performance.now();
      render.call(this, scene, camera);
      out.render.push(performance.now() - s);
      out.calls.push(renderer.info.render.calls);
      out.triangles.push(renderer.info.render.triangles);
      if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(query); }
      if (ext) collect();
    };
    window.__probe.cpu.length = 0;
    window.__probe.record = true;
    await new Promise((done) => {
      let last = performance.now();
      const t0 = last;
      const frame = (now) => {
        out.dt.push(now - last);
        last = now;
        if (now - t0 < seconds * 1000) requestAnimationFrame(frame); else done();
      };
      requestAnimationFrame(frame);
    });
    window.__probe.record = false;
    renderer.render = render;
    for (let i = 0; i < 30 && pending.length; i++) { await new Promise((r) => requestAnimationFrame(r)); collect(); }
    // The sea's wave tiles (js/sea3d.js) are drawn before the picture, not through the renderer's counted render.
    const sea = [];
    if (ext && v.fineSea) {
      for (let i = 0; i < 60; i++) {
        const query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        v.seaTiles();
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        for (let k = 0; k < 30 && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE); k++) await new Promise((r) => requestAnimationFrame(r));
        if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT)) sea.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(query);
      }
    }
    const size = renderer.getDrawingBufferSize(new v.scene.THREE.Vector2());
    return {
      ...out, sea, cpu: [...window.__probe.cpu],
      gpuName: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
      buffer: [size.x, size.y],
      textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
      programs: renderer.info.programs?.length ?? null,
      lite: v.scene.lite, models: v.models, ships: v.ships, paused: bridge3d.session.paused
    };
  }, SECONDS);
  gpuName ??= r.gpuName;
  results.push({
    name: c.name, layout: c.layout, daylight: c.daylight, fx: c.fx, lite: r.lite, buffer: r.buffer,
    frame: { ...stats(r.dt.slice(1)), over33: r.dt.slice(1).filter((d) => d > 33.4).length },
    cpu: stats(r.cpu), render: stats(r.render), gpu: stats(r.gpu), sea: stats(r.sea),
    info: { calls: q(r.calls, 0.5), callsMax: Math.max(...r.calls), triangles: q(r.triangles, 0.5), trianglesMax: Math.max(...r.triangles),
      textures: r.textures, geometries: r.geometries, programs: r.programs },
    models: r.models ? { loaded: r.models.loaded, hdLoaded: r.models.hdLoaded, ships: r.models.ships } : null,
    ships: r.ships, paused: r.paused, errors
  });
  await context.close();
  const x = results.at(-1);
  console.log(`${x.name.padEnd(18)} frame ${x.frame.median}/${x.frame.p95}/${x.frame.worst} ms  cpu ${x.cpu.median}/${x.cpu.p95}  render ${x.render.median}/${x.render.p95}  gpu ${x.gpu.median}/${x.gpu.p95}  sea tiles ${x.sea.median}/${x.sea.p95}  calls ${x.info.calls}  tris ${x.info.triangles}${errors.length ? `  ERRORS ${errors.length}` : ''}`);
}
const version = browser.version();
await browser.close();
srv.close?.();

const report = {
  date: new Date().toISOString(), machine: `${os.cpus()[0]?.model ?? os.arch()}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.platform()} ${os.release()}`,
  gpu: gpuName, browser: `Chromium ${version}`, settings: { gpu: GPU, seconds: SECONDS, warmup: WARMUP, dpr: DPR, viewport: [1366, 768], area: AREA },
  note: 'frame: requestAnimationFrame interval (ms, capped at the refresh); cpu: every frame callback summed; render: renderer.render on the CPU; gpu: the 3D render on the GPU (timer query); sea: the wave tiles of Full FX, on the GPU, on top of it; median/p95/worst',
  cases: results
};
const file = `${outDir}frame-time-${GPU}.json`;
writeFileSync(file, JSON.stringify(report, null, 1));
console.log(`\n${report.gpu}\n${report.machine}\nwritten ${file}`);
process.exit(results.some((x) => x.errors.length) ? 1 : 0);

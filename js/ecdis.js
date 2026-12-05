/* ==========================================================================
   Bridge 3D — ECDIS station
   --------------------------------------------------------------------------
   Screen layout after a type-approved ECDIS: status bar across the top,
   InstantAccess tool bar down the left, the chart in the middle, and the
   sensor / own ship / route / cursor / alert boxes down the right with the
   permanent warning beneath. The chart engine is chart/render.js.
   ========================================================================== */

import { createChartRenderer, RANGES_NM, scaleForRange, scaleRatio, COMPILATION_SCALE } from './chart/render.js';
import { chart1Catalogue } from './chart/chart1.js';
import { DEFAULT_SETTINGS, PALETTE_IDS, CATEGORIES, CATEGORY_LABEL } from './chart/s52.js';
import { formatLat, formatLon } from './chart/geo.js';
import { norm360 } from './colreg/navigation.js';

const NM = 1852;
const ORIENTATIONS = Object.freeze({ north: 'NORTH UP', course: 'COURSE UP', head: 'HEAD UP' });
const pad3 = (v) => norm360(v).toFixed(1).padStart(5, '0');

const html = String.raw;

export function createEcdis(root, { onPick } = {}) {
  root.innerHTML = html`
    <div class="ec-status" role="toolbar" aria-label="ECDIS status bar">
      <span class="ec-mode is-on" title="Navigation mode">NAVI</span>
      <button type="button" class="ec-mode" data-act="charts" aria-pressed="false" title="Chart display settings">CHARTS</button>
      <button type="button" class="ec-mode" data-act="chart1" aria-pressed="false" title="Chart 1: the symbols for buoys, beacons and lights">CHART 1</button>
      <span class="ec-mode is-off" title="Route planning arrives with routes and alarms">PLAN</span>
      <button type="button" class="ec-toggle" data-act="chartOnly" aria-pressed="false" title="Hide own ship, targets and tools">CHART ONLY</button>
      <button type="button" class="ec-toggle" data-act="stnd" title="Back to the standard display">STND DISP</button>
      <button type="button" class="ec-cat" data-act="category" title="IMO display category">IMO STND</button>
      <button type="button" class="ec-toggle" data-act="palette" title="Colour palette">DAY</button>
      <span class="ec-spacer"></span>
      <span class="ec-clock" data-out="clock">00:00:00</span>
    </div>
    <div class="ec-body">
      <nav class="ec-instant" aria-label="InstantAccess bar">
        <button type="button" data-act="zoomIn" title="Range in (smaller range)" aria-label="Range in">−</button>
        <button type="button" data-act="zoomOut" title="Range out (larger range)" aria-label="Range out">+</button>
        <button type="button" data-act="centre" title="Centre on own ship" aria-pressed="true">OS</button>
        <button type="button" data-act="orient" title="Orientation">N UP</button>
        <button type="button" data-act="vrm" aria-pressed="false" title="Variable range marker (wheel over the chart with Shift)">VRM</button>
        <button type="button" data-act="ebl" aria-pressed="false" title="Electronic bearing line (wheel over the chart with Alt)">EBL</button>
        <button type="button" data-act="track" aria-pressed="true" title="Own ship's past track">TRK</button>
        <button type="button" data-act="overlay" aria-pressed="false" title="Radar overlay on the chart">RAD</button>
        <button type="button" data-act="ais" aria-pressed="true" title="AIS targets">AIS</button>
      </nav>
      <div class="ec-chart">
        <canvas aria-label="Electronic chart" tabindex="0"></canvas>
        <div class="ec-scale" data-out="scale"></div>
        <form class="ec-settings" data-out="settings" hidden aria-label="Chart display settings">
          <h3>Chart display</h3>
          <label>Safety contour <select name="safetyContour"></select> m</label>
          <label>Shallow contour <select name="shallowContour"></select> m</label>
          <label>Deep contour <select name="deepContour"></select> m</label>
          <label>Safety depth <input name="safetyDepth" type="number" min="1" max="200" step="1"> m</label>
          <label>Depth shades <select name="shades"><option value="4">4 shades</option><option value="2">2 shades</option></select></label>
          <label><input name="shallowPattern" type="checkbox"> Shallow pattern</label>
          <label><input name="graticule" type="checkbox"> Graticule</label>
          <label>Vector time <select name="vectorMin"><option>3</option><option>6</option><option>12</option><option>24</option></select> min</label>
          <p class="ec-note">The safety contour drawn is the chosen depth if the chart has that contour, otherwise the next deeper one.</p>
          <button type="button" data-act="charts">Close</button>
        </form>
        <section class="ec-settings ec-chart1" data-out="chart1" hidden aria-label="Chart 1 symbols" tabindex="-1">
          <header class="ec-c1-head">
            <div class="ec-c1-title-wrap">
              <h3>Chart 1 — aids to navigation</h3>
              <span class="ec-c1-badge">INT 1 · IALA A</span>
            </div>
            <button type="button" class="ec-c1-close" data-act="chart1Close">Close</button>
          </header>
          <p class="ec-note ec-c1-note">IALA Region A marks and light characters as this chart draws them. Light rhythms show one full cycle on a 1 s grid.</p>
          <div class="ec-chart1-list" data-out="chart1List"></div>
        </section>
      </div>
      <aside class="ec-side" aria-label="ECDIS data">
        <section class="ec-box" aria-label="Sensor box">
          <h4>SENSOR</h4>
          <dl>
            <dt>HDG</dt><dd data-out="hdg">***</dd>
            <dt>COG</dt><dd data-out="cog">***</dd>
            <dt>SOG</dt><dd data-out="sog">***</dd>
            <dt>STW</dt><dd data-out="stw">***</dd>
            <dt>ROT</dt><dd data-out="rot">***</dd>
            <dt>DPT</dt><dd data-out="depth">***</dd>
            <dt>SET</dt><dd data-out="set">***</dd>
          </dl>
          <p class="ec-pos" data-out="pos">*** <br> ***</p>
        </section>
        <section class="ec-box" aria-label="Own ship box">
          <h4>OWN SHIP</h4>
          <dl>
            <dt>RANGE</dt><dd data-out="range">***</dd>
            <dt>SCALE</dt><dd data-out="ratio">***</dd>
            <dt>MODE</dt><dd data-out="orient">NORTH UP</dd>
            <dt>VECT</dt><dd data-out="vector">6 min T</dd>
            <dt>SF CNT</dt><dd data-out="safety">***</dd>
          </dl>
        </section>
        <section class="ec-box" aria-label="Route information">
          <h4>ROUTE</h4>
          <dl><dt>WPT</dt><dd>***</dd><dt>BRG</dt><dd>***</dd><dt>DIST</dt><dd>***</dd><dt>XTD</dt><dd>***</dd></dl>
        </section>
        <section class="ec-box" aria-label="Cursor box">
          <h4>CURSOR</h4>
          <p class="ec-pos" data-out="cpos">*** <br> ***</p>
          <dl><dt>BRG</dt><dd data-out="cbrg">***</dd><dt>RNG</dt><dd data-out="crng">***</dd></dl>
        </section>
        <section class="ec-box ec-pick" aria-label="Pick report" data-out="pick" hidden></section>
        <section class="ec-box ec-alerts" aria-label="Alert box">
          <h4>ALERT</h4>
          <ul data-out="alerts"><li class="ec-quiet">No alerts</li></ul>
        </section>
      </aside>
    </div>
    <div class="ec-permanent" data-out="warning" role="note"></div>`;

  const canvas = root.querySelector('canvas');
  const renderer = createChartRenderer(canvas);
  const out = Object.fromEntries([...root.querySelectorAll('[data-out]')].map((el) => [el.dataset.out, el]));
  const buttons = Object.fromEntries([...root.querySelectorAll('[data-act]')].map((el) => [el.dataset.act, el]));
  const form = out.settings;

  const st = {
    settings: { ...DEFAULT_SETTINGS, graticule: false },
    rangeIndex: 4, orientation: 'north', follow: true, track: true, overlay: false, ais: true, chartOnly: false,
    vectorMin: 6, vrm: { on: false, range: NM }, ebl: { on: false, bearing: 45 },
    view: { ce: 0, cn: 0, scale: 10, rot: 0 }, cursor: null, area: null
  };
  let session = null;
  let textClock = 0;
  let radarImage = null;

  function setArea(area) {
    st.area = area;
    renderer.setArea(area);
    const levels = Object.keys(area.chart.contours).map(Number).sort((a, b) => a - b);
    for (const name of ['safetyContour', 'shallowContour', 'deepContour']) {
      form.elements[name].innerHTML = levels.map((l) => `<option value="${l}">${l}</option>`).join('');
    }
    // A default that suits the ship: draught + 2 m clearance, rounded up to a contour.
    st.settings.shallowContour = levels[0];
    out.warning.textContent = area.chart.kind === 'real'
      ? `NOT FOR NAVIGATION — ${area.chart.notice} ${area.chart.attribution.join(' ')}`
      : 'NOT FOR NAVIGATION — simulated chart of a fictional area.';
    syncForm();
  }

  function setSession(s) {
    session = s;
    if (!s) return;
    const T = s.own.spec.T;
    const levels = Object.keys(st.area.chart.contours).map(Number).sort((a, b) => a - b);
    const want = T + 2;
    st.settings.safetyContour = levels.find((l) => l >= want) ?? levels[levels.length - 1];
    st.settings.safetyDepth = Math.ceil(want);
    st.settings.deepContour = levels.find((l) => l >= st.settings.safetyContour * 2) ?? levels[levels.length - 1];
    st.follow = true;
    syncForm();
  }

  function syncForm() {
    const S = st.settings;
    for (const k of ['safetyContour', 'shallowContour', 'deepContour', 'safetyDepth', 'shades']) form.elements[k].value = String(S[k]);
    form.elements.shallowPattern.checked = !!S.shallowPattern;
    form.elements.graticule.checked = !!S.graticule;
    form.elements.vectorMin.value = String(st.vectorMin);
    buttons.category.textContent = CATEGORY_LABEL[S.category];
    buttons.palette.textContent = S.palette.toUpperCase();
    buttons.orient.textContent = { north: 'N UP', course: 'C UP', head: 'H UP' }[st.orientation];
    out.orient.textContent = ORIENTATIONS[st.orientation];
    out.vector.textContent = `${st.vectorMin} min T`;
    const press = (b, on) => b.setAttribute('aria-pressed', String(!!on));
    press(buttons.centre, st.follow);
    press(buttons.vrm, st.vrm.on);
    press(buttons.ebl, st.ebl.on);
    press(buttons.track, st.track);
    press(buttons.overlay, st.overlay);
    press(buttons.ais, st.ais);
    press(buttons.chartOnly, st.chartOnly);
    press(buttons.charts, !form.hidden);
    press(buttons.chart1, !out.chart1.hidden);
    root.dataset.palette = S.palette;
    if (!out.chart1.hidden) paintChart1();
  }

  /*
   * Chart 1 symbol browser: built on first opening, repainted in the current
   * palette. The rhythm cursors move only when the simulation time does, and
   * only the strips scrolled into view are repainted.
   */
  let chart1 = null, chart1Time = null, chart1Opener = null;
  const chart1Seen = new Set();
  const chart1Observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => { for (const e of entries) (e.isIntersecting ? chart1Seen.add(e.target) : chart1Seen.delete(e.target)); }, { root: out.chart1List })
    : null;
  function buildChart1() {
    chart1 = [];
    const cat = chart1Catalogue();
    const cycleLabel = (rec) => {
      const c = rec.character;
      if (c.kind === 'F' && !c.alternating) return 'fixed';
      return `${Math.round(c.cycle * 10) / 10} s`;
    };
    out.chart1List.innerHTML = cat.map((s, si) => html`
      <section class="ec-c1-sec" aria-label="${esc(s.title)}">
        <h4 class="ec-c1-sec-head"><span class="ec-ref">${esc(s.ref)}</span><span class="ec-c1-sec-title">${esc(s.title)}</span><span class="ec-c1-count">${s.items.length}</span></h4>
        <ul class="ec-c1-grid">${s.items.map((it, ii) => html`
          <li class="ec-c1-card">
            <div class="ec-c1-tile"><canvas class="ec-sym" data-sym="${si}.${ii}" width="64" height="64" aria-hidden="true"></canvas></div>
            <div class="ec-c1-meta">
              <div class="ec-c1-row"><b class="ec-c1-name">${esc(it.title)}</b>${it.label ? html`<code class="ec-c1-code">${esc(it.label)}</code>` : ''}</div>
              <p class="ec-c1-desc">${esc(it.text)}</p>
              ${it.record ? html`<div class="ec-c1-rhythm-wrap"><canvas class="ec-rhythm" data-rhythm="${si}.${ii}" width="180" height="16" role="img" aria-label="Rhythm of ${esc(it.label)} over ${it.record.character.cycle} s"></canvas><span class="ec-c1-cycle">${cycleLabel(it.record)}</span></div>` : ''}
            </div>
          </li>`).join('')}</ul>
      </section>`).join('');
    const at = (key) => { const [si, ii] = key.split('.').map(Number); return cat[si].items[ii]; };
    for (const c of out.chart1List.querySelectorAll('canvas[data-sym]')) chart1.push({ r: createChartRenderer(c), entry: at(c.dataset.sym), kind: 'sym', el: c });
    for (const c of out.chart1List.querySelectorAll('canvas[data-rhythm]')) {
      chart1.push({ r: createChartRenderer(c), entry: at(c.dataset.rhythm), kind: 'rhythm', el: c });
      chart1Observer?.observe(c);
    }
  }
  /** Repaints everything (t null: on opening or a palette change) or moves the rhythm cursors to time t. */
  function paintChart1(t = null) {
    if (!chart1) buildChart1();
    if (t !== null && t === chart1Time) return;
    if (t !== null) chart1Time = t;
    const pal = st.settings.palette;
    for (const c of chart1) {
      if (c.kind === 'sym') { if (t === null) c.r.drawSymbol(c.entry, pal); }
      else if (t === null || !chart1Observer || chart1Seen.has(c.el)) c.r.drawRhythm(c.entry.record.character, pal, t ?? chart1Time);
    }
  }
  /** Closes Chart 1 and gives focus back to whatever opened it. */
  function closeChart1() {
    if (out.chart1.hidden) return;
    out.chart1.hidden = true;
    syncForm();
    const back = chart1Opener?.isConnected && !chart1Opener.closest('[hidden]') ? chart1Opener : buttons.chart1;
    chart1Opener = null;
    back.focus({ preventScroll: true });
  }

  form.addEventListener('change', () => {
    const S = st.settings, f = form.elements;
    S.safetyContour = Number(f.safetyContour.value);
    S.shallowContour = Math.min(Number(f.shallowContour.value), S.safetyContour);
    S.deepContour = Math.max(Number(f.deepContour.value), S.safetyContour);
    S.safetyDepth = Math.max(1, Number(f.safetyDepth.value) || S.safetyDepth);
    S.shades = Number(f.shades.value);
    S.shallowPattern = f.shallowPattern.checked;
    S.graticule = f.graticule.checked;
    st.vectorMin = Number(f.vectorMin.value);
    syncForm();
  });

  const actions = {
    charts() { form.hidden = !form.hidden; if (!form.hidden) out.chart1.hidden = true; syncForm(); },
    chart1() {
      if (!out.chart1.hidden) { closeChart1(); return; }
      chart1Opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : buttons.chart1;
      out.chart1.hidden = false;
      form.hidden = true;
      syncForm();
      out.chart1.focus({ preventScroll: true });
    },
    chart1Close() { closeChart1(); },
    chartOnly() { st.chartOnly = !st.chartOnly; syncForm(); },
    stnd() {
      // The IMO standard display: layers only; the mariner's safety settings stay as set.
      Object.assign(st.settings, { category: 'standard', custom: null });
      st.chartOnly = false;
      syncForm();
    },
    category() { const S = st.settings; S.category = CATEGORIES[(CATEGORIES.indexOf(S.category) + 1) % CATEGORIES.length]; syncForm(); },
    palette() { const S = st.settings; S.palette = PALETTE_IDS[(PALETTE_IDS.indexOf(S.palette) + 1) % PALETTE_IDS.length]; syncForm(); },
    zoomIn() { st.rangeIndex = Math.max(0, st.rangeIndex - 1); },
    zoomOut() { st.rangeIndex = Math.min(RANGES_NM.length - 1, st.rangeIndex + 1); },
    centre() { st.follow = true; syncForm(); },
    orient() { st.orientation = { north: 'course', course: 'head', head: 'north' }[st.orientation]; syncForm(); },
    vrm() { st.vrm.on = !st.vrm.on; syncForm(); },
    ebl() { st.ebl.on = !st.ebl.on; syncForm(); },
    track() { st.track = !st.track; syncForm(); },
    overlay() { st.overlay = !st.overlay; syncForm(); },
    ais() { st.ais = !st.ais; syncForm(); }
  };
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (b && root.contains(b)) actions[b.dataset.act]?.();
  });
  out.chart1.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    ev.stopPropagation();
    closeChart1();
  });

  /* Chart interaction: drag to pan, wheel to change range, click to pick. */
  let drag = null;
  canvas.addEventListener('pointerdown', (ev) => {
    canvas.focus();
    drag = { x: ev.clientX, y: ev.clientY, ce: st.view.ce, cn: st.view.cn, moved: false };
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener('pointermove', (ev) => {
    const r = canvas.getBoundingClientRect();
    st.cursor = [ev.clientX - r.left, ev.clientY - r.top];
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    st.follow = false;
    const c = Math.cos(st.view.rot * Math.PI / 180), s = Math.sin(st.view.rot * Math.PI / 180);
    const X = -dx * st.view.scale, Y = dy * st.view.scale;
    st.view.ce = drag.ce + X * c + Y * s;
    st.view.cn = drag.cn - X * s + Y * c;
    syncForm();
  });
  canvas.addEventListener('pointerup', (ev) => {
    if (drag && !drag.moved) {
      const r = canvas.getBoundingClientRect();
      const items = renderer.pick(st.view, ev.clientX - r.left, ev.clientY - r.top);
      showPick(items);
      onPick?.(items);
    }
    drag = null;
  });
  canvas.addEventListener('pointerleave', () => { st.cursor = null; });
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const dir = Math.sign(ev.deltaY);
    if (ev.shiftKey) { st.vrm.on = true; st.vrm.range = Math.max(20, st.vrm.range * (dir > 0 ? 1.06 : 1 / 1.06)); syncForm(); return; }
    if (ev.altKey) { st.ebl.on = true; st.ebl.bearing = norm360(st.ebl.bearing + dir); syncForm(); return; }
    if (dir > 0) actions.zoomOut(); else if (dir < 0) actions.zoomIn();
  }, { passive: false });
  canvas.addEventListener('keydown', (ev) => {
    if (ev.key === '+' || ev.key === '=') actions.zoomOut();
    else if (ev.key === '-') actions.zoomIn();
    else return;
    ev.preventDefault();
  });

  function showPick(items) {
    const box = out.pick;
    if (!items.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<h4>PICK REPORT</h4>' + items.map((i) => `<p><b>${esc(i.kind)}</b>${i.name ? ` ${esc(i.name)}` : ''}${i.detail ? `<br><span>${esc(i.detail)}</span>` : ''}</p>`).join('');
  }
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function update(dt, extra = {}) {
    if (!session || !st.area) return;
    const own = session.own;
    const sen = session.sensors();
    const { w, h } = renderer.size.w ? renderer.size : { w: canvas.clientWidth, h: canvas.clientHeight };
    const range = RANGES_NM[st.rangeIndex];
    st.view.scale = scaleForRange(range, w || 600, h || 400);
    st.view.rot = st.orientation === 'north' ? 0 : st.orientation === 'head' ? own.heading : sen.cog;
    if (st.follow) {
      // Own ship a third of the way up from the bottom in course/head up, centred in north up.
      const k = st.orientation === 'north' ? 0 : 0.33 * (h || 400) * st.view.scale;
      st.view.ce = own.e + Math.sin(st.view.rot * Math.PI / 180) * k;
      st.view.cn = own.n + Math.cos(st.view.rot * Math.PI / 180) * k;
    }
    const targets = st.ais && !st.chartOnly ? session.targets() : null;
    renderer.draw({
      settings: st.settings, view: st.view, time: session.time,
      own: st.chartOnly ? null : { ...own, cog: sen.cog, sog: sen.sog },
      track: st.chartOnly || !st.track ? null : session.track,
      targets, vectorMin: st.vectorMin,
      vrm: st.chartOnly ? null : st.vrm, ebl: st.chartOnly ? null : st.ebl,
      cursor: st.cursor, radar: st.overlay && !st.chartOnly ? extra.radar ?? radarImage : null
    });
    if (chart1 && !out.chart1.hidden) paintChart1(session.time);
    textClock -= dt;
    if (textClock > 0) return;
    textClock = 0.25;
    const P = st.area.projection;
    const [lat, lon] = P.toLatLon(own.e, own.n);
    out.hdg.textContent = `${pad3(sen.hdg)}°`;
    out.cog.textContent = `${pad3(sen.cog)}°`;
    out.sog.textContent = `${sen.sog.toFixed(1)} kn`;
    out.stw.textContent = `${sen.stw.toFixed(1)} kn`;
    out.rot.textContent = `${sen.rot >= 0 ? '+' : '−'}${Math.abs(sen.rot).toFixed(0)}°/min`;
    out.depth.textContent = sen.depth === null ? '***' : `${sen.depth.toFixed(1)} m`;
    out.set.textContent = sen.drift > 0.05 ? `${pad3(sen.set)}° ${sen.drift.toFixed(1)} kn` : '—';
    out.pos.innerHTML = `${formatLat(lat)}<br>${formatLon(lon)}`;
    out.range.textContent = `${range} NM`;
    out.ratio.textContent = `1:${scaleRatio(st.view.scale).toLocaleString('en-GB')}`;
    out.safety.textContent = `${st.settings.safetyContour} m`;
    out.scale.textContent = scaleRatio(st.view.scale) < COMPILATION_SCALE / 2 ? 'OVERSCALE' : '';
    out.scale.hidden = !out.scale.textContent;
    const hrs = Math.floor(session.time / 3600), min = Math.floor(session.time / 60) % 60, sec = Math.floor(session.time) % 60;
    out.clock.textContent = `${String(hrs).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    if (st.cursor) {
      const [e, n] = renderer.toWorld(st.view, ...st.cursor);
      const [cl, co] = P.toLatLon(e, n);
      out.cpos.innerHTML = `${formatLat(cl)}<br>${formatLon(co)}`;
      out.cbrg.textContent = `${pad3(Math.atan2(e - own.e, n - own.n) * 180 / Math.PI)}°T`;
      out.crng.textContent = `${(Math.hypot(e - own.e, n - own.n) / NM).toFixed(2)} NM`;
    }
    const alerts = extra.alerts ?? [];
    out.alerts.innerHTML = alerts.length
      ? alerts.map((a) => `<li class="ec-${a.level ?? 'warning'}">${esc(a.text)}</li>`).join('')
      : '<li class="ec-quiet">No alerts</li>';
  }

  return {
    state: st, renderer, setArea, setSession, update,
    setRadarImage(img) { radarImage = img; },
    setPalette(p) { st.settings.palette = p; syncForm(); }
  };
}

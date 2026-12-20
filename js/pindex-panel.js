/** Parallel indexing (js/pindex.js): the plan's index lines on the radar leg by leg, and the drill's panel. */
import { radarPlan, legAt, linesOf, lineWords, woWords } from './pindex.js';
import { PI_LINES } from './radar.js';

// The page's helpers, given by js/main.js as it loads.
let app, $, pad3, status, syncRadarButtons;
export function initPindexPanel(page) { ({ app, $, pad3, status, syncRadarButtons } = page); }

/**
 * What the page last gave the radar and the drill: the ECDIS's objects' revision and route, the leg the
 * radar's planned lines are for, and the panel's text as last written (written again only on change).
 */
const pip = { rev: -1, route: null, leg: null, now: '', ask: '', listed: 0 };

/** The parallel indexing panel at a run's start. */
export function startPindex(s) {
  const d = s.pindex, on = !!d?.on;
  $('#pindex').hidden = !on;
  pip.rev = -1; pip.route = null; pip.leg = null; pip.now = ''; pip.ask = ''; pip.listed = 0;
  if (!on) return;
  $('#pix-body').hidden = false;
  const fold = $('#pindex [data-pindex="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#pix-ask').hidden = true;
  $('#pix-nm').value = '';
  $('#pix-said').textContent = '';
  delete $('#pix-said').dataset.right;
  $('#pix-list').replaceChildren();
  // After the run's setup has reset the radar and given the ECDIS its plan.
  queueMicrotask(() => { if (app.session === s) { pindexTick(s); paintPindex(s); } });
}

/**
 * A few times a second: the ECDIS's plan to the drill when it changed; with PLAN on, the radar's index
 * lines called up for the leg she is on and the next, stepped on at each wheel-over position; and the
 * radar's lines as they are to the drill.
 */
export function pindexTick(s) {
  const O = app.ecdis.state.objects, route = app.ecdis.state.plan.route, pi = app.radar.state.pi;
  const changed = O.rev !== pip.rev || route !== pip.route;
  if (changed) {
    pip.rev = O.rev; pip.route = route;
    if (s.pindex?.on) s.pindex.setPlan(route, O.pindex);
  }
  if (pi.plan) {
    const k = route ? legAt(route, s.own.e, s.own.n, changed ? null : pip.leg) : null;
    if (changed || k !== pip.leg) piPlanLoad(k, !changed && pip.leg !== null);
  }
  if (s.pindex?.on && s.pindex.radar !== pi) s.pindex.seeRadar(pi);
}

/** The plan's lines for leg `k` (and the next) on the radar's four; `stepped`: said as a step at the wheel-over. */
function piPlanLoad(k, stepped = false) {
  const pi = app.radar.state.pi, lines = app.ecdis.state.objects.pindex ?? [];
  pip.leg = k;
  const plan = k === null ? [] : radarPlan(lines, k, PI_LINES);
  pi.lines.forEach((l, i) => {
    const p = plan[i];
    Object.assign(l, p ? { on: true, bearing: p.bearing, offset: p.offset, mark: p.mark } : { on: false, bearing: 0, offset: 0, mark: null });
  });
  syncRadarButtons();
  if (stepped) status(plan.length ? `PI PLAN: leg ${k + 1}'s index lines up` : `PI PLAN: no index lines planned for leg ${k + 1}`);
}

/** PLAN on the radar: the passage plan's index lines called up, leg by leg; off, the lines stay to set by hand. */
export function piPlanToggle() {
  const pi = app.radar.state.pi;
  pi.plan = !pi.plan;
  if (app.session?.pindex?.on) app.session.pindex.seeRadar(pi);
  if (!pi.plan) return;
  pi.on = true; pi.set = false;
  if (!(app.ecdis.state.objects.pindex ?? []).length) status('PI PLAN: no index lines in the passage plan (ECDIS, Mariner\'s objects: AUTO or PI)', 'warning');
  const s = app.session, route = app.ecdis.state.plan.route;
  piPlanLoad(s && route ? legAt(route, s.own.e, s.own.n, null) : null);
}

/** The panel: the leg and its line, the wheel-over mark, the master's question, and the legs done. */
export function paintPindex(s) {
  const d = s.pindex;
  if (!d?.on || $('#pindex').hidden) return;
  const r = d.plan.route, k = d.leg;
  const head = r ? `Leg ${k + 1} of ${r.legs.length}` : '';
  if ($('#pix-leg').textContent !== head) $('#pix-leg').textContent = head;
  let now = 'No passage plan on the ECDIS.';
  if (r) {
    const leg = r.legs[k], next = r.legs[k + 1], o = linesOf(d.plan.lines, k)[0];
    if (d.phase === 'turn' && next) now = `Turning for ${r.waypoints[leg.to].name}: steady her on ${pad3(next.course)}°T, the next leg's line ready.`;
    else if (o) now = `Leg ${k + 1}, ${pad3(leg.course)}°T. ${lineWords(o)}.`;
    else now = `Leg ${k + 1}, ${pad3(leg.course)}°T: no index line planned for this leg; keep her on the track by the radar and the chart.`;
  }
  if (now !== pip.now) { pip.now = now; $('#pix-now').textContent = now; }
  const ask = d.ask ? `Master: "What is your cross-index deviation off ${d.ask.name}?"` : '';
  if (ask !== pip.ask) {
    pip.ask = ask;
    $('#pix-ask').hidden = !ask;
    $('#pix-q').textContent = ask;
  }
  // The legs done: the largest cross-track error by the index and the wheel-over.
  const done = d.leg;
  if (done > pip.listed) {
    const list = $('#pix-list');
    for (let i = pip.listed; i < done; i++) {
      const L = d.legs[i];
      if (!L) continue;
      const li = document.createElement('li');
      li.textContent = `Leg ${i + 1}: ${L.onS > 0 ? `largest ${Math.round(L.max)} m off by the index` : 'no index line'}${L.wo ? `; wheel over for ${L.wo.wop} ${woWords(L.wo)}` : ''}${L.set === false ? '; its lines not up before it began' : ''}`;
      list.append(li);
    }
    pip.listed = done;
  }
}

/**
 * The plan's index references on the radar: a light structure or a beacon chosen as radar conspicuous
 * paints as a point echo (the chart's lights are not echoes of their own). Built again only when the
 * plan's lines or the echoes under them change.
 */
const piEcho = { rev: -1, base: null, out: null };
export function pindexEchoes(buoys) {
  const O = app.ecdis?.state.objects;
  if (!O?.pindex?.length) return buoys;
  if (O.rev !== piEcho.rev || piEcho.base !== buoys) {
    piEcho.rev = O.rev; piEcho.base = buoys;
    piEcho.out = buoys.concat(O.pindex.filter((o) => o.ref.kind !== 'mark').map((o) => ({ e: o.ref.e, n: o.ref.n, rcs: 0.6, size: 6, height: 15 })));
  }
  return piEcho.out;
}

/** The panel's cross-index deviation said to the master. */
export function bindPindex() {
  // Parallel indexing (js/pindex.js): the cross-index deviation said to the master, by the index.
  $('#pindex').addEventListener('click', (ev) => {
    const s = app.session, d = s?.pindex, b = ev.target.closest('[data-pindex]');
    if (!b || !d?.on) return;
    const what = b.dataset.pindex;
    if (what === 'fold') {
      const open = $('#pix-body').hidden;
      $('#pix-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result || !['port', 'on', 'stbd'].includes(what)) return;
    const r = d.callOut(s.time, s.own, $('#pix-nm').value === '' ? NaN : Number($('#pix-nm').value), what);
    const el = $('#pix-said');
    el.textContent = r.why;
    if (r.call) { el.dataset.right = String(r.call.ok); $('#pix-nm').value = ''; } else delete el.dataset.right;
    paintPindex(s);
  });
}

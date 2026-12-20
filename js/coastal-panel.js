/** The coastal navigation panel (js/coastal.js): the lines taken and named, the fix worked and plotted. */
import { COASTAL_GUIDE, specialWords } from './coastal.js';
import { latLonText } from './celestial-drill.js';

// The page's helpers, given by js/main.js as it loads.
let app, $, esc, NM, status, idNo3d, celPos;
export function initCoastalPanel(page) { ({ app, $, esc, NM, status, idNo3d, celPos } = page); }

/** The panel's state: the fix worked and not yet plotted, and what its lists were last made from. */
const cst = { fix: null, eyeAt: -Infinity, askId: -1, listKey: '' };
/** Her DR in metres: the ECDIS's position with the GNSS lost (js/faults.js). */
const coastalDr = (s) => { const f = s.faults?.fix; return f ? { e: f[0], n: f[1] } : { e: s.own.e, n: s.own.n }; };
/** A charted object as the pick lists name it: its name, and its light's character when it has both. */
const coastalLabel = (o) => (o.chart && o.label !== `${o.chart} light` ? `${o.label} · ${o.chart}` : o.label);

/** The coastal navigation panel at a run's start. */
export function startCoastal(s) {
  const c = s.coastal, on = !!c?.on;
  $('#coastal').hidden = !on;
  cst.fix = null; cst.eyeAt = -Infinity; cst.askId = -1; cst.listKey = '';
  if (!on) return;
  $('#cst-body').hidden = false;
  const fold = $('#coastal [data-coastal="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#cst-list').replaceChildren();
  $('#cst-fix').textContent = '';
  paintCoastal(s, true);
}

/** A bearing (°) or range (nm), or both (`kind` 'both': a, b), taken now: into the list, to be named. */
export function coastalTake(kind, how, a, b) {
  const s = app.session, c = s?.coastal;
  if (!c?.on || s.result) return;
  const dr = coastalDr(s);
  const x = kind === 'both' ? c.takeBoth(a, b, how, s.time, s.own, dr, s.own.heading)?.[0] : c.take(kind, how, a, s.time, s.own, dr, s.own.heading);
  if (!x) return;
  status(`${c.words(x)}: name the object in the coastal navigation panel`);
  paintCoastal(s, true);
}

/** The fix worked, in words (not how far off it is: that is for the debrief). */
function coastalFixWords(s, f) {
  const c = s.coastal, G = COASTAL_GUIDE;
  const cut = f.cut < G.cutMin ? ` A poor cut (under ${G.cutMin}°): take objects farther apart in bearing.` : '';
  return `Fix ${latLonText(celPos(s, f.e, f.n))} at ${c.clock(f.at)}: ${f.lines.length} lines${f.running ? ', a running fix' : ''}, cut ${f.cut}°${f.hat !== null ? `, cocked hat ${f.hat.toFixed(2)} nm` : ''}.${f.special ? ` ${specialWords(f.special)}.` : ''}${cut} Plot it on the ECDIS.`;
}

/** The DR, the objects in sight (no 3D window), the line to name, the lines taken: a few times a second. */
export function paintCoastal(s, force = false) {
  const c = s.coastal;
  if (!c?.on || $('#coastal').hidden) return;
  const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const dr = coastalDr(s), last = c.fixes.at(-1);
  put($('#cst-clock'), c.clock(s.time));
  const since = Math.floor((s.time - (last?.at ?? 0)) / 60);
  put($('#cst-dr'), `DR ${latLonText(celPos(s, dr.e, dr.n))} · ${last ? `last fix ${since} min ago` : `no fix for ${since} min`}`);
  // No 3D window: the charted objects in sight by eye, by name, every few seconds (not while the list is open).
  const no3d = idNo3d(), row = $('#cst-eye-row'), eye = $('#cst-eye');
  if (row.hidden === no3d) row.hidden = !no3d;
  if (no3d && (force || s.time - cst.eyeAt >= 3) && document.activeElement !== eye) {
    cst.eyeAt = s.time;
    const keep = eye.value, seen = c.inSight(s.own.e, s.own.n, { visNm: s.vis?.nm ?? 10 });
    eye.innerHTML = seen.length ? seen.map((v) => `<option value="${v.obj.id}">${esc(coastalLabel(v.obj))}</option>`).join('') : '<option value="">No charted object in sight</option>';
    if (seen.some((v) => String(v.obj.id) === keep)) eye.value = keep;
  }
  // The last line taken and not named: which charted object was it?
  const x = c.unnamed, ask = $('#cst-ask');
  if (ask.hidden !== !x) ask.hidden = !x;
  if (x && x.id !== cst.askId) {
    cst.askId = x.id;
    put($('#cst-of'), `${c.words(x)}: which charted object?`);
    const cand = c.candidates(x, dr);
    $('#cst-obj').innerHTML = `<option value="">Which object?</option>${cand.map((o) => `<option value="${o.id}">${esc(coastalLabel(o))}</option>`).join('')}`;
  } else if (!x) cst.askId = -1;
  // The lines taken (a bearing and range of one object as one), ticked for the next fix.
  let key = '';
  for (const y of c.obs) key += `${y.obj}${y.use ? '+' : '-'}${y.dropped ? 'x' : ''},`;
  if (key !== cst.listKey) {
    cst.listKey = key;
    const list = $('#cst-list');
    list.replaceChildren(...c.obs.filter((y) => !y.dropped && y.obj !== null && !(y.kind === 'range' && y.pair !== null)).map((y) => {
      const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input');
      box.type = 'checkbox'; box.dataset.obs = String(y.id); box.checked = y.use;
      label.append(box, ` ${c.words(y)}`);
      li.append(label);
      li.dataset.used = String(!y.use);
      return li;
    }));
  }
}

/** The panel's buttons and its list of lines. */
export function bindCoastal() {
  // ── Coastal navigation (js/coastal.js): a bearing or range taken, named or dropped, picked for the fix, plotted.
  $('#coastal').addEventListener('click', (ev) => {
    const s = app.session, c = s?.coastal, b = ev.target.closest('[data-coastal]');
    if (!b || !c?.on) return;
    const what = b.dataset.coastal;
    if (what === 'fold') {
      const open = $('#cst-body').hidden;
      $('#cst-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result) return;
    const r = app.radar?.state;
    if (what === 'ebl' || what === 'vrm' || what === 'both') {
      // The radar's EBL (true) and VRM as set: on the object's echo by a click on it, or by the wheel.
      if ((what !== 'vrm' && !r?.ebl.on) || (what !== 'ebl' && !r?.vrm.on)) { status(`Set the radar's ${what === 'vrm' ? 'VRM' : what === 'ebl' ? 'EBL' : 'EBL and VRM'} on the object first (a click on its echo sets both)`); return; }
      if (what === 'both') coastalTake('both', 'radar', r.ebl.bearing, r.vrm.range / NM);
      else coastalTake(what === 'ebl' ? 'bearing' : 'range', 'radar', what === 'ebl' ? r.ebl.bearing : r.vrm.range / NM);
    } else if (what === 'eye') {
      const id = $('#cst-eye').value;
      if (id === '') { status('No charted object in sight'); return; }
      const dr = coastalDr(s), x = c.visual(Number(id), s.time, s.own, dr, s.own.heading);
      if (x) s.record.event(s.time, 'note', `Coastal: bearing taken, ${c.words(x)}.`);
    } else if (what === 'name') {
      const x = c.unnamed, id = $('#cst-obj').value;
      if (!x) return;
      if (id === '') { status('Say which charted object it was first'); return; }
      c.name(x, Number(id));
      s.record.event(s.time, 'note', `Coastal: ${c.words(x)}.`);
      status(`${c.words(x)}: on the list for the next fix`);
    } else if (what === 'discard') c.discard(c.unnamed);
    else if (what === 'fix') {
      const f = c.fix();
      cst.fix = f.why ? null : f;
      $('#cst-fix').textContent = f.why ?? coastalFixWords(s, f);
    } else if (what === 'plot') {
      const f = cst.fix;
      if (!f) { status('Work the fix first'); return; }
      c.plot(f);
      // The fix is for the last line's time: the DR goes on from it by her run since.
      const now = coastalDr(s);
      s.faults.setFix(f.e + now.e - f.dr.e, f.n + now.n - f.dr.n);
      s.record.event(s.time, 'note', `Coastal fix ${latLonText(celPos(s, f.e, f.n))} at ${c.clock(f.at)} plotted; DR from it.`);
      cst.fix = null;
      $('#cst-fix').textContent = `Plotted: ${latLonText(celPos(s, f.e, f.n))} at ${c.clock(f.at)}. Dead reckoning goes on from it.`;
    }
    paintCoastal(s, true);
  });
  // A line ticked in or out of the next fix.
  $('#cst-list').addEventListener('change', (ev) => {
    const s = app.session, c = s?.coastal, box = ev.target.closest('input[data-obs]');
    if (!box || !c?.on || s.result) return;
    const x = c.obs[Number(box.dataset.obs)];
    if (x) { x.use = box.checked; if (x.pair !== null && c.obs[x.pair]) c.obs[x.pair].use = box.checked; }
    cst.fix = null;
    paintCoastal(s, true);
  });
}

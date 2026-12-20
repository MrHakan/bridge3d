/** The signals panel (js/signals.js): the whistle signals heard in the strait, and what they mean. */
import { SIGNAL_MEANINGS, SIGNALS_GUIDE } from './signals.js';
import { patternMarks, sideWords } from './fog.js';

// The page's helpers, given by js/main.js as it loads.
let app, $, esc, NM, status, readout, clock, put1;
export function initSignalsPanel(page) { ({ app, $, esc, NM, status, readout, clock, put1 } = page); }

/** The Signals panel's state: what it last wrote (written again only on change). */
const sgp = { key: '', listed: 0, light: null };

/** The Signals panel at a run's start, and her manoeuvring light's button. */
export function startSignals(s) {
  const g = s.signals, on = !!g?.drill;
  $('#signals').hidden = !on;
  sgp.key = ''; sgp.listed = 0; sgp.light = null;
  const ml = $('#btn-mlight');
  ml.hidden = !s.own || s.own.spec.L < SIGNALS_GUIDE.lightFromL;
  ml.setAttribute('aria-pressed', 'false');
  ml.removeAttribute('data-lit');
  if (!on) return;
  $('#sig-body').hidden = false;
  const fold = $('#signals [data-signals="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#sig-means').innerHTML = `<option value="">What did she signal, and what does she mean?</option>${SIGNAL_MEANINGS.map((m) => `<option value="${m.id}">${esc(m.short)}</option>`).join('')}`;
  $('#sig-ask').hidden = true;
  $('#sig-said').textContent = '';
  delete $('#sig-said').dataset.right;
  $('#sig-list').replaceChildren();
  $('#sig-count').textContent = '';
  paintSignals(s);
}

/** The signals heard and not yet answered to pick from, the answered ones listed; her light lit while it flashes. */
export function paintSignals(s) {
  const g = s.signals;
  const lit = g.ownLit(s.time), ml = readout('btn-mlight');
  if (ml && sgp.light !== lit) { sgp.light = lit; ml.toggleAttribute('data-lit', lit); }
  if (!g.drill || $('#signals').hidden) return;
  const open = g.open();
  const key = `${g.heardTotal}/${open.length}`;
  if (key !== sgp.key) {
    sgp.key = key;
    const sel = $('#sig-heard'), was = sel.value;
    sel.innerHTML = open.map((h) => `<option value="${h.k}">${esc(`${patternMarks(h.pattern)} — ${h.name}, ${sideWords(h.rel)}, ${(h.range / NM).toFixed(1)} nm (${clock(h.t)})`)}</option>`).join('');
    if (open.some((h) => String(h.k) === was)) sel.value = was;
    $('#sig-ask').hidden = !open.length;
    put1($('#sig-now'), open.length ? `${open.length === 1 ? 'A signal' : `${open.length} signals`} heard: what did she signal, and what does she mean?` : g.heardTotal ? 'Listen for the next signal.' : 'Listen for the vessels in sight.');
    const done = g.heard.filter((h) => h.answer);
    put1($('#sig-count'), done.length ? `${done.filter((h) => h.right).length}/${done.length}` : '');
    const list = $('#sig-list');
    if (done.length !== sgp.listed) {
      sgp.listed = done.length;
      list.replaceChildren(...done.slice(-8).reverse().map((h) => {
        const li = document.createElement('li');
        const m = SIGNAL_MEANINGS.find((x) => x.id === h.meaning);
        li.dataset.right = String(h.right);
        li.innerHTML = `<span class="sig-marks">${esc(patternMarks(h.pattern))}</span> ${esc(h.name)}: ${esc(m ? `${m.short} (${m.rule})` : 'no Rule 34 signal')}`;
        return li;
      }));
    }
  }
}

/** The panel's answer. */
export function bindSignals() {
  // The signals drill: what a signal heard meant.
  $('#signals').addEventListener('click', (ev) => {
    const s = app.session, g = s?.signals, b = ev.target.closest('[data-signals]');
    if (!b || !g?.drill) return;
    if (b.dataset.signals === 'fold') {
      const open = $('#sig-body').hidden;
      $('#sig-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result || b.dataset.signals !== 'answer') return;
    const k = Number($('#sig-heard').value), means = $('#sig-means').value;
    if (!means) { status('Say what she signalled first'); return; }
    const r = g.answer(k, means);
    const el = $('#sig-said');
    el.textContent = r.why;
    if (r.h?.answer) el.dataset.right = String(r.h.right); else delete el.dataset.right;
    $('#sig-means').value = '';
    sgp.key = '';
    paintSignals(s);
  });
}

// The blind replay viewer (#122): opens a blind inquiry file (js/blind.js) on the start page and plays it on
// the debrief's plot, with own ship's readings at the moment shown and the orders and alerts by time. No
// names, no scores: a class says which rules applied and which failed, then the instructor shows the rubric.
import { drawReplay } from './replay.js';
import { findArea, loadArea } from './areas/areas.js';
import { readBlind, BlindError } from './blind.js';
import { clock } from './exercise.js';
import { telegraphEntry } from './colreg/sim-core.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const deg3 = (d) => `${String(Math.round(((d % 360) + 360) % 360) % 360).padStart(3, '0')}°`;
const rudderWords = (r) => (Math.round(r) === 0 ? 'midships' : `${Math.abs(Math.round(r))}° ${r > 0 ? 'stbd' : 'port'}`);

/** Own ship's readings at a sample, in one line. */
export function readout(x) {
  if (!x) return '';
  return [`HDG ${deg3(x.hdg)}`, `STW ${(x.stw ?? 0).toFixed(1)} kn`, `SOG ${(x.sog ?? 0).toFixed(1)} kn`,
    `Rudder ${rudderWords(x.rudder ?? 0)}`, telegraphEntry(x.telegraph ?? 0).label].join(' · ');
}

/**
 * The viewer bound to its dialog. `areas` caches the areas it loads (main.js's, so a run's area is not
 * fetched twice); `dialog` the #blind dialog.
 */
export function createBlindViewer({ dialog, areas = new Map(), load = loadArea }) {
  const q = (sel) => dialog.querySelector(sel);
  const canvas = q('#blind-canvas'), slider = q('#blind-time'), play = q('#blind-play');
  const v = { file: null, area: null, view: null, t: 0, playing: false, last: 0, shown: -1 };

  function setTime(t) {
    const rec = v.file?.record;
    if (!rec) return;
    const at = Math.max(rec.start, Math.min(rec.duration, t));
    v.t = at;
    slider.value = String(Math.round(at));
    q('#blind-clock').textContent = clock(at);
    q('#blind-readout').textContent = readout(rec.at(at));
    v.view = drawReplay(canvas, { area: v.area, record: rec, t: at, route: v.file.route, view: v.view, own: v.file.own });
    // The list shows what has happened by now: what comes later stays dim, so the class does not read ahead.
    const k = v.file.events.findLastIndex((e) => e.t <= at + 0.01);
    if (k !== v.shown) {
      v.shown = k;
      for (const li of q('#blind-events').children) li.toggleAttribute('data-later', Number(li.dataset.i) > k);
    }
  }

  function setPlaying(on) {
    v.playing = on;
    play.setAttribute('aria-pressed', String(on));
    play.textContent = on ? 'Pause' : 'Play';
    if (!on) return;
    const rec = v.file.record;
    if (v.t >= rec.duration - 1) setTime(rec.start);
    v.last = performance.now();
    const tick = (now) => {
      if (!v.playing || !dialog.open) { setPlaying(false); return; }
      // A minute of the run in a second, as the debrief's replay.
      const t = v.t + (now - v.last) / 1000 * 60;
      v.last = now;
      setTime(t);
      if (t >= rec.duration) { setPlaying(false); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  slider.addEventListener('input', () => { setPlaying(false); setTime(Number(slider.value)); });
  play.addEventListener('click', () => setPlaying(!v.playing));
  dialog.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-jump]');
    if (b) { setPlaying(false); setTime(Number(b.dataset.jump)); }
  });
  dialog.addEventListener('close', () => setPlaying(false));

  /** Opens the parsed file; throws a BlindError, with words for the page, when it cannot. */
  async function open(data) {
    const file = readBlind(data);
    const info = findArea(file.areaId);
    if (!info || file.areaId === 'med') throw new BlindError(`This blind replay file is for an area this bridge3d does not have (${file.areaId || 'none'}).`);
    let area = areas.get(file.areaId);
    if (!area) { area = await load(file.areaId); areas.set(file.areaId, area); }
    setPlaying(false);
    v.file = file; v.area = area; v.view = null; v.shown = -2;
    const rec = file.record;
    q('#blind-mode').textContent = `${info.label} · ${clock(rec.duration - rec.start)} of track${file.app ? ` · bridge3d ${file.app}` : ''}`;
    slider.min = String(Math.floor(rec.start));
    slider.max = String(Math.ceil(rec.duration));
    q('#blind-events').innerHTML = file.events.map((e, i) => `<li data-i="${i}" data-kind="${esc(e.kind)}" data-level="${esc(e.level ?? '')}"><button type="button" class="jump" data-jump="${e.t}" title="Show this moment">${clock(e.t)}</button> ${esc(e.text)}</li>`).join('')
      || '<li>No orders or alerts in the file.</li>';
    if (!dialog.open) dialog.showModal();
    setTime(rec.start);
    return file;
  }

  return { open, setTime, setPlaying, state: v };
}

/** A file the user chose, read as JSON; a BlindError if it is not JSON. */
export async function readFileJson(file) {
  try { return JSON.parse(await file.text()); } catch { throw new BlindError('This file is not a blind replay file: it is not JSON.'); }
}

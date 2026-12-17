/* The wheelhouse poster dialog (#poster): her particulars, the telegraph's speeds, and her turning
   circles and stops (js/poster.js) as a poster in the wheelhouse shows them. */

import { wheelhousePoster, cables, POSTER_GUIDE } from './poster.js';
import { airDraught } from './sim.js';
import { groundTackle } from './anchor.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
const mmss = (s) => {
  if (s === null) return '—';
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
};
/** Metres, with cables and ship lengths. */
const dist = (m, L) => (m === null ? '—' : `${Math.round(m)} m <span class="poster-unit">${f1(cables(m))} cbl · ${f1(m / L)} L</span>`);

// The trials depend only on the ship and her hull model: one set per spec and model.
const trials = new WeakMap();
const posterOf = (spec, hull) => {
  const key = hull?.trial ? 'mmg' : 'steering', set = trials.get(spec) ?? trials.set(spec, {}).get(spec);
  return set[key] ??= wheelhousePoster(spec, hull?.trial ?? null);
};

/** An SVG plot of tracks ([lateral, ahead] m) on a square grid in cables, with her hull to scale at the start. */
function plot(tracks, { L, B, w = 300, h = 300, label }) {
  let minX = -B, maxX = B, minY = -L / 2, maxY = L / 2;
  for (const t of tracks) for (const [x, y] of t.points) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const pad = 26, span = Math.max(maxX - minX, maxY - minY) * 1.08;
  const k = (Math.min(w, h) - pad * 2) / span;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const X = (x) => (w / 2 + (x - cx) * k).toFixed(1), Y = (y) => (h / 2 - (y - cy) * k).toFixed(1);
  // Grid every cable, or every 5 cables on a long plot.
  const cbl = 185.2, step = span / cbl > 30 ? cbl * 5 : span / cbl > 12 ? cbl * 2 : cbl;
  let grid = '';
  for (let g = Math.ceil((cx - span / 2) / step) * step; g <= cx + span / 2; g += step) grid += `<line x1="${X(g)}" y1="${pad / 2}" x2="${X(g)}" y2="${h - pad / 2}"/>`;
  for (let g = Math.ceil((cy - span / 2) / step) * step; g <= cy + span / 2; g += step) grid += `<line x1="${pad / 2}" y1="${Y(g)}" x2="${w - pad / 2}" y2="${Y(g)}"/>`;
  const hull = `<polygon class="poster-hull" points="${X(0)},${Y(L / 2)} ${X(B / 2)},${Y(L / 4)} ${X(B / 2)},${Y(-L / 2)} ${X(-B / 2)},${Y(-L / 2)} ${X(-B / 2)},${Y(L / 4)}"/>`;
  const lines = tracks.map((t) => `<polyline class="poster-track ${t.cls}" points="${t.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}"/>`
    + (t.marks ?? []).map(([x, y]) => `<circle class="poster-mark ${t.cls}" cx="${X(x)}" cy="${Y(y)}" r="2.5"/>`).join('')).join('');
  return `<svg class="poster-plot" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
    <rect class="poster-plot-bg" x="0" y="0" width="${w}" height="${h}"/>
    <g class="poster-grid-lines">${grid}</g>${hull}${lines}
    <text class="poster-plot-note" x="${w - 8}" y="${h - 8}" text-anchor="end">grid ${f1(step / cbl)} cbl</text>
  </svg>`;
}

/** Fills and opens the #poster dialog for the run's own ship. */
export function showPoster(session, $ = (q) => document.querySelector(q)) {
  const s = session, spec = s.own.spec, c = s.keel, id = s.dsc?.id ?? {};
  const p = posterOf(spec, s.hull);
  const L = spec.L;
  const tackle = groundTackle(spec, c.cb);
  $('#poster-text').textContent = `${s.shipLabel}, ${c.label.toLowerCase()}. Trials on this simulator's ${s.hull?.model === 'mmg' ? 'MMG hull model' : 'ship model'} in deep, calm water: no wind, current, squat or bank effect.`;
  $('#poster-ship').innerHTML = `
    <dt>Name / call sign</dt><dd>${esc(id.name ?? spec.name)} / ${esc(id.callSign ?? '—')}</dd>
    <dt>MMSI / IMO</dt><dd>${esc(id.mmsi ?? '—')} / ${esc(id.imo ?? '—')}</dd>
    <dt>Length × beam × depth</dt><dd>${f1(c.L)} × ${f1(c.B)} × ${f1(c.D)} m</dd>
    <dt>Draught fwd / aft</dt><dd>${f2(c.fwd)} / ${f2(c.aft)} m</dd>
    <dt>Displacement</dt><dd>${Math.round(c.disp).toLocaleString('en-GB')} t</dd>
    <dt>Air draught</dt><dd>${f1(airDraught(spec))} m</dd>
    <dt>Propulsion</dt><dd>${p.twin ? 'Twin screw' : 'Single right-hand screw'}</dd>
    <dt>Engine ahead to astern</dt><dd>${Math.round(p.reversalS)} s stopped first</dd>
    <dt>Rudder</dt><dd>${p.steering.rudderMax}° each side</dd>
    <dt>Hard over, ${p.steering.rudderMax}° to 30°</dt><dd>${f1(p.steering.hardOverS)} s</dd>
    <dt>Anchors / cable each</dt><dd>2 × ${tackle.anchorKg.toLocaleString('en-GB')} kg / ${tackle.shackles} shackles</dd>
    <dt>Rest to 90 % full speed</dt><dd>${mmss(p.accel.time)} min, ${Math.round(p.accel.distance)} m</dd>`;
  $('#poster-speeds').innerHTML = `<thead><tr><th scope="col">Telegraph</th><th scope="col">Speed</th></tr></thead><tbody>${p.speeds.filter((v) => v.order > 0).reverse().concat(p.speeds.filter((v) => v.order < 0).reverse())
    .map((v) => `<tr><td>${esc(v.label)}</td><td>${f1(Math.abs(v.kn))} kn</td></tr>`).join('')}</tbody>`;
  const [fullS, fullP, halfS, halfP] = p.turns;
  const alike = Math.abs(fullS.tactical - fullP.tactical) < 0.01 * L;
  const turnRow = (label, fn) => `<tr><th scope="row">${label}</th>${[fullS, fullP, halfS, halfP].map((t) => `<td>${fn(t)}</td>`).join('')}</tr>`;
  $('#poster-turns').innerHTML = `
    <thead><tr><th></th><th scope="col">Full ${f1(fullS.speed0)} kn, stbd</th><th scope="col">Full, port</th><th scope="col">Half ${f1(halfS.speed0)} kn, stbd</th><th scope="col">Half, port</th></tr></thead>
    <tbody>${turnRow('Advance', (t) => dist(t.advance, L))}${turnRow('Transfer', (t) => dist(t.transfer, L))}${turnRow('Tactical diameter', (t) => dist(t.tactical, L))}
    ${turnRow('Time to 90° / 180°', (t) => `${mmss(t.t90)} / ${mmss(t.t180)}`)}${turnRow('Time to 360°', (t) => mmss(t.t360))}
    ${turnRow('Speed after 360°', (t) => (t.speedKn === null ? '—' : `${f1(t.speedKn)} kn`))}${turnRow('Rate of turn', (t) => `${Math.round(t.rotMax * 60)}°/min`)}</tbody>`;
  const stopRow = (label, fn) => `<tr><th scope="row">${label}</th>${[...p.crash, p.coast].map((t) => `<td>${fn(t)}</td>`).join('')}</tr>`;
  $('#poster-stops').innerHTML = `
    <thead><tr><th></th><th scope="col">Full ahead to full astern</th><th scope="col">Half ahead to full astern</th><th scope="col">Full ahead, engine stopped (to ${POSTER_GUIDE.coastKn} kn)</th></tr></thead>
    <tbody>${stopRow('Head reach', (t) => dist(t.headReach, L))}${stopRow('Track reach', (t) => dist(t.trackReach, L))}
    ${stopRow('Lateral deviation', (t) => `${Math.round(Math.abs(t.lateral))} m ${Math.abs(t.lateral) < 1 ? '' : t.lateral > 0 ? 'stbd' : 'port'}`)}
    ${stopRow('Heading change', (t) => `${Math.round(Math.abs(t.headingChange))}° ${Math.abs(t.headingChange) < 0.5 ? '' : t.headingChange > 0 ? 'stbd' : 'port'}`)}
    ${stopRow('Time', (t) => (t.done ? `${mmss(t.time)} min` : `over ${mmss(t.time)} min`))}</tbody>`;
  $('#poster-plot-turns').innerHTML = plot([
    { points: fullS.track, cls: 'full', marks: [fullS.at90, fullS.at180].filter(Boolean) },
    { points: halfS.track, cls: 'half', marks: [halfS.at90, halfS.at180].filter(Boolean) }
  ], { L, B: spec.B, label: 'Turning circles, hard to starboard, from full and half ahead' });
  $('#poster-plot-turns-cap').textContent = `Hard to starboard from full (solid) and half ahead (dashed): dots at 90° and 180°.${alike ? ' To port alike.' : ''}`;
  $('#poster-plot-stops').innerHTML = plot([
    { points: p.crash[0].track, cls: 'full', marks: [p.crash[0].track.at(-1)] },
    { points: p.crash[1].track, cls: 'half', marks: [p.crash[1].track.at(-1)] }
  ], { L, B: spec.B, label: 'Crash stops, full astern from full and half ahead' });
  $('#poster-plot-stops-cap').textContent = `Crash stops: full astern from full (solid) and half ahead (dashed), ${POSTER_GUIDE.trackEveryS} s a point.`;
  const d = $('#poster');
  if (!d.open) d.showModal();
  // Opened at the top (its Close button, focused, is at the foot).
  d.scrollTop = 0;
}

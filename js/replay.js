/**
 * Debrief replay: a bird's-eye plot of the run at any moment of its recording.
 *
 * Draws the land, the 10 m and 20 m contours, the planned route, own ship's
 * track (sailed so far solid, the rest faint), every recorded ship at that
 * moment with a short trail, and the alert events along own track. Colours
 * come from the page's CSS custom properties, so the day and night palettes
 * both work. It runs when the trainee scrubs the timeline or plays the replay,
 * not every frame of the bridge, so it may allocate.
 */

const NM = 1852;
const RAD = Math.PI / 180;

/** The world box the plot shows: own track plus a margin, at the canvas's aspect. */
export function replayView(record, w, h, marginM = 0.8 * NM) {
  let e0 = Infinity, n0 = Infinity, e1 = -Infinity, n1 = -Infinity;
  for (const s of record.samples) {
    if (s.e < e0) e0 = s.e; if (s.e > e1) e1 = s.e;
    if (s.n < n0) n0 = s.n; if (s.n > n1) n1 = s.n;
  }
  if (!Number.isFinite(e0)) { e0 = -NM; e1 = NM; n0 = -NM; n1 = NM; }
  e0 -= marginM; e1 += marginM; n0 -= marginM; n1 += marginM;
  // At least 3 NM across, and the canvas's aspect ratio.
  const ce = (e0 + e1) / 2, cn = (n0 + n1) / 2;
  let we = Math.max(e1 - e0, 3 * NM), wn = Math.max(n1 - n0, 3 * NM);
  if (we / wn > w / h) wn = we * h / w; else we = wn * w / h;
  return { e0: ce - we / 2, n0: cn - wn / 2, scale: w / we, w, h };
}

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{area:object, record:object, t:number, route?:object, view?:object}} o
 * @returns the view used, to reuse for the next draw
 */
export function drawReplay(canvas, { area, record, t, route = null, view = null }) {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  }
  const v = view && view.w === cw && view.h === ch ? view : replayView(record, cw, ch);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const night = document.documentElement.dataset.daylight === 'night';
  const C = {
    sea: css('--well', '#090d14'), land: night ? '#1a1d16' : '#2a2c22', landEdge: css('--line-hi', '#34455e'),
    contour: css('--line', '#232f42'), route: night ? '#9a4d8e' : '#d65fc0', own: css('--accent', '#52b8f5'),
    ship: css('--muted', '#8292ab'), text: css('--text', '#dce5f2'), muted: css('--muted', '#8292ab'),
    alarm: css('--alarm', '#ff5454'), warning: css('--warning', '#ffa23a'), caution: css('--caution', '#f5d442')
  };
  const X = (e) => (e - v.e0) * v.scale, Y = (n) => v.h - (n - v.n0) * v.scale;
  ctx.fillStyle = C.sea;
  ctx.fillRect(0, 0, cw, ch);

  // Land and the 10 m / 20 m contours.
  const rings = (list, close) => {
    ctx.beginPath();
    for (const r of list ?? []) {
      if (r.length < 4) continue;
      ctx.moveTo(X(r[0]), Y(r[1]));
      for (let i = 2; i < r.length; i += 2) ctx.lineTo(X(r[i]), Y(r[i + 1]));
      if (close) ctx.closePath();
    }
  };
  const chart = area?.chart ?? {};
  ctx.lineWidth = 1;
  for (const lvl of [20, 10]) {
    rings(chart.contours?.[lvl], false);
    ctx.strokeStyle = C.contour;
    ctx.setLineDash(lvl === 20 ? [3, 3] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  rings(chart.land, true);
  ctx.fillStyle = C.land; ctx.fill('evenodd');
  ctx.strokeStyle = C.landEdge; ctx.stroke();

  // Planned route.
  if (route?.waypoints?.length > 1) {
    ctx.beginPath();
    route.waypoints.forEach((w, i) => (i ? ctx.lineTo(X(w.e), Y(w.n)) : ctx.moveTo(X(w.e), Y(w.n))));
    ctx.strokeStyle = C.route; ctx.lineWidth = 1.5; ctx.setLineDash([8, 4]); ctx.stroke(); ctx.setLineDash([]);
  }

  const S = record.samples;
  const now = record.at(t);
  // Own track: sailed so far solid, the rest faint.
  if (S.length > 1) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    let k = 0;
    for (; k < S.length && S[k].t <= t; k++) (k ? ctx.lineTo(X(S[k].e), Y(S[k].n)) : ctx.moveTo(X(S[k].e), Y(S[k].n)));
    ctx.strokeStyle = C.own; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(X(S[Math.max(0, k - 1)].e), Y(S[Math.max(0, k - 1)].n));
    for (; k < S.length; k++) ctx.lineTo(X(S[k].e), Y(S[k].n));
    ctx.globalAlpha = 0.3; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
  }

  // Alert events along the track, up to now.
  for (const ev of record.events) {
    if (ev.t > t || ev.kind !== 'alert') continue;
    const p = record.at(ev.t);
    if (!p) continue;
    const x = X(p.e), y = Y(p.n);
    ctx.fillStyle = ev.level === 'alarm' ? C.alarm : ev.level === 'warning' ? C.warning : C.caution;
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 4, y); ctx.closePath(); ctx.fill();
  }

  // Ships at this moment, each with a trail over the last minute or so.
  const hull = (x, y, hdg, L, B, fill, stroke) => {
    const len = Math.max(9, L * v.scale), wid = Math.max(4, B * v.scale);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(hdg * RAD);
    ctx.beginPath();
    ctx.moveTo(0, -len / 2); ctx.lineTo(wid / 2, -len / 6); ctx.lineTo(wid / 2, len / 2); ctx.lineTo(-wid / 2, len / 2); ctx.lineTo(-wid / 2, -len / 6); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.2; ctx.stroke(); }
    ctx.restore();
  };
  if (now) {
    const idx = S.indexOf(now);
    const trail = new Map();
    for (let j = Math.max(0, idx - 12); j <= idx; j++) {
      const tr = S[j].traffic;
      for (let i = 0; i < tr.length; i += 4) {
        let a = trail.get(tr[i]);
        if (!a) trail.set(tr[i], (a = []));
        a.push(tr[i + 1], tr[i + 2]);
      }
    }
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const tr = now.traffic;
    for (let i = 0; i < tr.length; i += 4) {
      const id = tr[i], e = tr[i + 1], n = tr[i + 2], h = tr[i + 3];
      const info = record.ships.get(id) ?? { L: 100, B: 16, name: '' };
      const a = trail.get(id);
      if (a && a.length > 2) {
        ctx.beginPath();
        for (let k = 0; k < a.length; k += 2) (k ? ctx.lineTo(X(a[k]), Y(a[k + 1])) : ctx.moveTo(X(a[k]), Y(a[k + 1])));
        ctx.strokeStyle = C.ship; ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
      }
      hull(X(e), Y(n), h, info.L, info.B, null, C.ship);
      if (Math.hypot(e - now.e, n - now.n) < 2.5 * NM && info.name) {
        ctx.fillStyle = C.muted; ctx.textAlign = 'left';
        ctx.fillText(info.name, X(e) + 8, Y(n) - 8);
      }
    }
    hull(X(now.e), Y(now.n), now.hdg, 0, 0, C.own, null);
  }

  // Scale bar, north mark and the time.
  const bar = NM * v.scale, x0 = 12, y0 = ch - 14;
  ctx.strokeStyle = C.text; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x0, y0 - 4); ctx.lineTo(x0, y0); ctx.lineTo(x0 + bar, y0); ctx.lineTo(x0 + bar, y0 - 4); ctx.stroke();
  ctx.fillStyle = C.text; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText('1 NM', x0 + bar + 6, y0 + 1);
  ctx.textAlign = 'right'; ctx.textBaseline = 'top';
  ctx.fillText('N ↑', cw - 10, 8);
  if (now) {
    ctx.textAlign = 'left';
    ctx.fillText(`HDG ${String(Math.round(now.hdg) % 360).padStart(3, '0')}°  SOG ${now.sog.toFixed(1)} kn  helm ${now.helm > 0 ? `${now.helm}° S` : now.helm < 0 ? `${-now.helm}° P` : 'MID'}`, 10, 8);
  }
  return v;
}

/**
 * Debrief replay: a bird's-eye plot of the run at any moment of its recording.
 *
 * Draws the land, the 10 m and 20 m contours, the planned route, own ship's
 * track (sailed so far solid, the rest faint), every recorded ship at that
 * moment with a short trail, and the alert events along own track. Colours
 * come from the page's CSS custom properties, so the day and night palettes
 * both work. It runs when the trainee scrubs the timeline or plays the replay,
 * not every frame of the bridge; the palette and the static layer are cached.
 */

const NM = 1852;
const RAD = Math.PI / 180;

const DEFAULT_SHIP = Object.freeze({ L: 100, B: 16, name: '' });
const DASH_AHEAD = [3, 4], DASH_NONE = [];
const MONO_FONT = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const LABEL_FONT = '10px system-ui, -apple-system, "Segoe UI", sans-serif';
/** Samples of trail behind each ship. */
const TRAIL = 48;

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

/** The palette and the static layer, kept between draws; the ships' trails, kept per sample. */
const cache = {
  daylight: null, cls: null, C: null, w: 0, h: 0, e0: NaN, n0: NaN, scale: NaN, area: null, route: null, layer: null,
  trailRecord: null, trailSample: null, trailN: 0, trailLen: new Int32Array(0), trailXY: new Float64Array(0)
};

/** The view the moving picture is drawn in (set at the start of each draw). */
let cur = null;
const X = (e) => (e - cur.e0) * cur.scale;
const Y = (n) => cur.h - (n - cur.n0) * cur.scale;

/**
 * A ship's hull symbol in `view` (a replayView), for other plots of the area (the instructor's
 * overview, js/net/overview.js).
 */
export function drawHull(ctx, view, x, y, hdg, L, B, fill, stroke, vecScale = 0, vecColor = null) {
  const was = cur;
  cur = view;
  try { hull(ctx, x, y, hdg, L, B, fill, stroke, vecScale, vecColor); } finally { cur = was; }
}

/** A ship's hull symbol, to scale within limits, with a short heading line. */
function hull(ctx, x, y, hdg, L, B, fill, stroke, vecScale, vecColor) {
  const len = Math.max(10, Math.min(34, L * cur.scale));
  const wid = Math.max(4.5, Math.min(11, B * cur.scale));
  ctx.save();
  ctx.translate(x, y); ctx.rotate(hdg * RAD);
  if (vecScale > 0) {
    ctx.beginPath(); ctx.moveTo(0, -len / 2); ctx.lineTo(0, -len / 2 - len * vecScale);
    ctx.strokeStyle = vecColor || stroke || fill; ctx.lineWidth = 1.1; ctx.globalAlpha = 0.72; ctx.stroke(); ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  ctx.moveTo(0, -len / 2);
  ctx.lineTo(wid / 2, -len / 5);
  ctx.lineTo(wid / 2, len / 2);
  ctx.lineTo(-wid / 2, len / 2);
  ctx.lineTo(-wid / 2, -len / 5);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.25; ctx.stroke(); }
  ctx.restore();
}

const sideWords = (v) => { const r = Math.round(v); return r > 0 ? `${r}° S` : r < 0 ? `${-r}° P` : 'MID'; };

/**
 * The trails of the ships at sample `idx` over the samples before it, gathered once per sample
 * (in world metres; the draw maps them): one pass over the traffic entries.
 */
function gatherTrails(record, idx) {
  // Keyed on the sample itself: once the recorder drops its oldest samples an index is another one;
  // and on the recorder's frame, which a move of the session's frame (js/rebase.js) changes in place.
  if (cache.trailRecord === record && cache.trailSample === record.samples[idx] && cache.trailRev === record.frameRev) return;
  cache.trailRecord = record; cache.trailSample = record.samples[idx]; cache.trailRev = record.frameRev;
  const S = record.samples, tr = S[idx].traffic, n = tr.length / 4, from = Math.max(0, idx - TRAIL);
  if (cache.trailLen.length < n) cache.trailLen = new Int32Array(n);
  if (cache.trailXY.length < n * (TRAIL + 1) * 2) cache.trailXY = new Float64Array(n * (TRAIL + 1) * 2);
  const slot = new Map();
  for (let i = 0; i < n; i++) { slot.set(tr[i * 4], i); cache.trailLen[i] = 0; }
  const xy = cache.trailXY, len = cache.trailLen;
  for (let j = from; j <= idx; j++) {
    const st = S[j].traffic;
    for (let m = 0; m < st.length; m += 4) {
      const i = slot.get(st[m]);
      if (i === undefined) continue;
      const k = (i * (TRAIL + 1) + len[i]++) * 2;
      xy[k] = st[m + 1]; xy[k + 1] = st[m + 2];
    }
  }
  cache.trailN = n;
}

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/**
 * The replay's palette from the page's CSS (day or night), read again only when the theme changes:
 * `refreshPalette()` says whether it did; `replayPalette()` gives it.
 */
function refreshPalette() {
  const root = document.documentElement;
  const night = root.dataset.daylight === 'night';
  // The palette is read from the page's CSS once per theme, not on every draw.
  const themed = cache.daylight !== root.dataset.daylight || cache.cls !== root.className;
  if (themed) {
    cache.daylight = root.dataset.daylight; cache.cls = root.className;
    cache.C = {
      sea: css('--rp-sea', css('--well', '#08111c')),
      grid: css('--rp-grid', night ? '#0b121c' : '#112032'),
      land: css('--rp-land', night ? '#141914' : '#232a21'),
      landEdge: css('--rp-land-edge', css('--line-hi', '#485b4e')),
      contour20: css('--rp-contour-20', css('--line', '#1e3750')),
      contour10: css('--rp-contour-10', css('--line-hi', '#2d5375')),
      route: css('--rp-route', night ? '#8a447c' : '#cf63b8'),
      own: css('--rp-own', css('--accent', '#56c2ff')),
      ship: css('--rp-ship', css('--muted', '#93a8c0')),
      shipFill: css('--rp-ship-fill', night ? '#0d141d' : '#162231'),
      text: css('--rp-text', css('--text', '#e6e7e8')),
      muted: css('--rp-muted', css('--muted', '#959697')),
      hudBg: css('--rp-hud-bg', night ? 'rgba(4, 7, 12, 0.88)' : 'rgba(7, 13, 21, 0.84)'),
      hudBorder: css('--rp-hud-border', css('--line', '#24364d')),
      alarm: css('--rp-alarm', css('--alarm', '#ff5454')),
      warning: css('--rp-warning', css('--warning', '#ffa23a')),
      caution: css('--rp-caution', css('--caution', '#f5d442'))
    };
  }
  return themed;
}
export function replayPalette() { refreshPalette(); return cache.C; }

/** The picture that does not move: sea, nautical-mile grid, contours, land and the planned route. */
export function paintStatic(ctx, { C, v, cw, ch, area, route }) {
  const X = (e) => (e - v.e0) * v.scale, Y = (n) => v.h - (n - v.n0) * v.scale;
  const dashContour20 = [4, 4], dashRoute = [8, 5], dashNone = [];
  ctx.fillStyle = C.sea;
  ctx.fillRect(0, 0, cw, ch);

  // Subtle nautical-mile grid.
  const worldNm = (cw / v.scale) / NM;
  const gridStep = (worldNm > 14 ? 2 : worldNm > 5 ? 1 : 0.5) * NM;
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let e = Math.ceil(v.e0 / gridStep) * gridStep; e < v.e0 + cw / v.scale; e += gridStep) {
    const px = Math.round(X(e)) + 0.5;
    ctx.moveTo(px, 0); ctx.lineTo(px, ch);
  }
  for (let n = Math.ceil(v.n0 / gridStep) * gridStep; n < v.n0 + ch / v.scale; n += gridStep) {
    const py = Math.round(Y(n)) + 0.5;
    ctx.moveTo(0, py); ctx.lineTo(cw, py);
  }
  ctx.stroke();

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
  // A chart drawn in squares (js/areas/med.js) has its areas closed along the squares' edges: its
  // contour and coast lines (`contourLines`, `coast`) are stroked, not the areas' rings.
  const chart = area?.chart ?? {};
  const lines = (k) => chart.contourLines?.[k] ?? null;
  if (lines(20)) rings(lines(20), false); else rings(chart.contours?.[20], false);
  ctx.strokeStyle = C.contour20; ctx.lineWidth = 1; ctx.setLineDash(dashContour20); ctx.stroke();
  if (lines(10)) rings(lines(10), false); else rings(chart.contours?.[10], false);
  ctx.strokeStyle = C.contour10; ctx.lineWidth = 1.15; ctx.setLineDash(dashNone); ctx.stroke();

  rings(chart.land, true);
  ctx.fillStyle = C.land; ctx.fill('evenodd');
  if (chart.coast && chart.contourLines) rings(chart.coast, false);
  ctx.strokeStyle = C.landEdge; ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.stroke();

  // Planned route (dashed) with open waypoint rings.
  if (route?.waypoints?.length > 1) {
    ctx.beginPath();
    for (let i = 0; i < route.waypoints.length; i++) {
      const w = route.waypoints[i];
      if (i) ctx.lineTo(X(w.e), Y(w.n)); else ctx.moveTo(X(w.e), Y(w.n));
    }
    ctx.strokeStyle = C.route; ctx.lineWidth = 1.5; ctx.setLineDash(dashRoute); ctx.stroke(); ctx.setLineDash(dashNone);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < route.waypoints.length; i++) {
      const wx = X(route.waypoints[i].e), wy = Y(route.waypoints[i].n);
      ctx.beginPath(); ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = C.sea; ctx.fill();
      ctx.strokeStyle = C.route; ctx.stroke();
    }
  }
}

/** Labels are about this tall (px), centred on their row. */
const LABEL_H = 14;

/**
 * The first of `rows` (text centre lines, px) where a label `w` wide starting at `x` overlaps no box in
 * `placed` ({x, y, w, h}: left, top, width, height), or undefined if none is free.
 */
export function freeRow(placed, x, w, rows) {
  return rows.find((row) => !placed.some((p) => x < p.x + p.w && p.x < x + w && row - LABEL_H / 2 < p.y + p.h && p.y < row + LABEL_H / 2));
}

/** The corner boxes' text and size: the telemetry (top left) and the scale bar (bottom left). */
function hudLayout(ctx, now, v) {
  const font = ctx.font;
  ctx.font = MONO_FONT;
  let hud = null, hw = 0;
  if (now) {
    // The trainee's order as it was given: the helm order in hand steering, the rudder angle in
    // NFU, the set heading on the autopilot (its rudder is the autopilot's, not an order).
    const order = now.steer === 'auto' && now.set !== null ? `AUTO ${String(Math.round(now.set) % 360).padStart(3, '0')}°`
      : now.steer === 'nfu' ? `NFU RUDDER ${sideWords(now.rudder)}` : `HELM ${sideWords(now.helm)}`;
    hud = `HDG ${String(Math.round(now.hdg) % 360).padStart(3, '0')}°  SOG ${now.sog.toFixed(1)} kn  ${order}`;
    hw = Math.ceil(ctx.measureText(hud).width) + 14;
  }
  const nmPx = NM * v.scale;
  const scaleNm = nmPx > 260 ? 0.25 : nmPx > 130 ? 0.5 : nmPx > 55 ? 1 : nmPx > 26 ? 2 : 5;
  const barW = scaleNm * nmPx, sLabel = `${scaleNm} NM`;
  const sLabW = Math.ceil(ctx.measureText(sLabel).width);
  ctx.font = font;
  return { hud, hw, scaleNm, barW, sLabel, sLabW, sBoxW: Math.round(barW) + sLabW + 22 };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{area:object, record:object, t:number, route?:object, view?:object, own?:{L:number, B:number}}} o own ship's size, for its symbol
 * @returns the view used, to reuse for the next draw
 */
export function drawReplay(canvas, { area, record, t, route = null, view = null, own = null, runs = null }) {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  }
  const v = view && view.w === cw && view.h === ch ? view : replayView(record, cw, ch);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const themed = refreshPalette();
  const C = cache.C;
  cur = v;

  // The static layer (sea, grid, contours, land, route) is drawn once per view, size, theme,
  // chart and route, and copied in on each draw; only the moving picture is drawn again.
  if (themed || cache.w !== canvas.width || cache.h !== canvas.height || cache.e0 !== v.e0 || cache.n0 !== v.n0
    || cache.scale !== v.scale || cache.area !== area || cache.route !== route || cache.rev !== area?.chart?.rev) {
    cache.w = canvas.width; cache.h = canvas.height; cache.e0 = v.e0; cache.n0 = v.n0; cache.scale = v.scale;
    cache.area = area; cache.route = route; cache.rev = area?.chart?.rev;
    const layer = cache.layer ??= canvas.ownerDocument.createElement('canvas');
    layer.width = canvas.width; layer.height = canvas.height;
    const lctx = layer.getContext('2d');
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintStatic(lctx, { C, v, cw, ch, area, route });
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cache.layer, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.setLineDash(DASH_NONE);

  const S = record.samples;
  const now = record.at(t);
  const nowX = now ? X(now.e) : -999, nowY = now ? Y(now.n) : -999;
  // Boxes already taken on the picture (left, top, width, height): ship names keep clear of them. The
  // corner HUD boxes, drawn last, are reserved first.
  const lay = hudLayout(ctx, now, v);
  const placed = [{ x: cw - 34.5, y: 8.5, w: 26, h: 38 }, { x: 8.5, y: ch - 29.5, w: lay.sBoxW, h: 21 }];
  if (lay.hud) placed.push({ x: 8.5, y: 8.5, w: lay.hw, h: 20 });

  // The runs before a rewind (js/rewind.js): each one's track as it went, the oldest in the alarm colour,
  // the next in the warning's, under this run's; a cross where it ended.
  if (runs) {
    for (let i = 0; i < runs.length; i++) {
      const R = runs[i].record.samples;
      if (R.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(X(R[0].e), Y(R[0].n));
      for (let j = 1; j < R.length; j++) ctx.lineTo(X(R[j].e), Y(R[j].n));
      const end = R[R.length - 1], ex = X(end.e), ey = Y(end.n);
      ctx.moveTo(ex - 4, ey - 4); ctx.lineTo(ex + 4, ey + 4);
      ctx.moveTo(ex - 4, ey + 4); ctx.lineTo(ex + 4, ey - 4);
      ctx.strokeStyle = i === 0 ? C.alarm : C.warning; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.6;
      ctx.stroke(); ctx.globalAlpha = 1;
    }
  }

  // Own track: faint dashed ahead, bold solid where sailed, plus time ticks.
  if (S.length > 1) {
    let k = 0;
    while (k < S.length && S[k].t <= t) k++;
    if (k < S.length) {
      ctx.beginPath();
      const s0 = S[Math.max(0, k - 1)];
      ctx.moveTo(X(s0.e), Y(s0.n));
      for (let i = k; i < S.length; i++) ctx.lineTo(X(S[i].e), Y(S[i].n));
      ctx.strokeStyle = C.own; ctx.globalAlpha = 0.28; ctx.lineWidth = 1.1; ctx.setLineDash(DASH_AHEAD);
      ctx.stroke(); ctx.setLineDash(DASH_NONE); ctx.globalAlpha = 1;
    }
    if (k > 1) {
      ctx.beginPath();
      ctx.moveTo(X(S[0].e), Y(S[0].n));
      for (let i = 1; i < k; i++) ctx.lineTo(X(S[i].e), Y(S[i].n));
      ctx.strokeStyle = C.own; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    }
    // Start marker.
    ctx.beginPath(); ctx.arc(X(S[0].e), Y(S[0].n), 3, 0, Math.PI * 2);
    ctx.fillStyle = C.sea; ctx.fill();
    ctx.strokeStyle = C.own; ctx.lineWidth = 1.4; ctx.stroke();

    // Time ticks along the sailed track.
    const dur = record.duration;
    const tickS = dur <= 600 ? 60 : dur <= 1500 ? 120 : dur <= 3600 ? 300 : 600;
    let lastTx = -999, lastTy = -999;
    ctx.font = '9.5px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    for (let i = 1; i < k; i++) {
      const bucket = Math.floor(S[i].t / tickS);
      if (bucket <= Math.floor(S[i - 1].t / tickS)) continue;
      const tx = X(S[i].e), ty = Y(S[i].n);
      if (Math.hypot(tx - lastTx, ty - lastTy) < 34 || Math.hypot(tx - nowX, ty - nowY) < 28) continue;
      lastTx = tx; lastTy = ty;
      const hr = S[i].hdg * RAD;
      const px = Math.cos(hr), py = Math.sin(hr);
      ctx.strokeStyle = C.own; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(tx - px * 4, ty - py * 4); ctx.lineTo(tx + px * 4, ty + py * 4); ctx.stroke();
      ctx.globalAlpha = 1;
      const sec = bucket * tickS;
      const mm = Math.floor(sec / 60), hh = Math.floor(mm / 60);
      const stamp = hh > 0
        ? `${String(hh).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`
        : `${String(mm).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
      ctx.fillStyle = C.muted;
      ctx.textAlign = px >= 0 ? 'left' : 'right';
      ctx.fillText(stamp, tx + px * 7, ty + py * 7);
      const sw = ctx.measureText(stamp).width;
      placed.push({ x: px >= 0 ? tx + px * 7 : tx + px * 7 - sw, y: ty + py * 7 - LABEL_H / 2, w: sw, h: LABEL_H });
    }
  }

  // Ships at this moment, each with a muted trail and scaled hull symbol.
  if (now) {
    const idx = S.indexOf(now);
    gatherTrails(record, idx);
    ctx.font = LABEL_FONT;
    ctx.textBaseline = 'middle';
    const tr = now.traffic, xy = cache.trailXY, len = cache.trailLen;
    for (let i = 0; i < tr.length; i += 4) {
      const id = tr[i], e = tr[i + 1], n = tr[i + 2], h = tr[i + 3];
      const info = record.ships.get(id) ?? DEFAULT_SHIP;
      const q = i / 4, k0 = q * (TRAIL + 1) * 2;
      if (len[q] > 1) {
        ctx.beginPath();
        ctx.moveTo(X(xy[k0]), Y(xy[k0 + 1]));
        for (let m = 1; m < len[q]; m++) ctx.lineTo(X(xy[k0 + m * 2]), Y(xy[k0 + m * 2 + 1]));
        ctx.strokeStyle = C.ship; ctx.globalAlpha = 0.38; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1;
      }
      const sx = X(e), sy = Y(n);
      hull(ctx, sx, sy, h, info.L, info.B, C.shipFill, C.ship, 0.5, C.ship);
      if (Math.hypot(e - now.e, n - now.n) < 2.5 * NM && info.name) {
        const w = ctx.measureText(info.name).width, lx = sx + 9;
        // A name that would overlap text already drawn moves down, or is left out.
        const ly = freeRow(placed, lx, w, [sy - 8, sy + 8, sy + 22]);
        if (ly !== undefined) {
          placed.push({ x: lx, y: ly - LABEL_H / 2, w, h: LABEL_H });
          ctx.fillStyle = C.muted; ctx.textAlign = 'left';
          ctx.fillText(info.name, lx, ly);
        }
      }
    }
  }

  // Alert marks along own track up to now: small triangles in the alert colour.
  for (const ev of record.events) {
    if (ev.t > t || ev.t < record.start || ev.kind !== 'alert') continue;
    const p = record.at(ev.t);
    if (!p) continue;
    const x = X(p.e), y = Y(p.n);
    ctx.fillStyle = ev.level === 'alarm' ? C.alarm : ev.level === 'warning' ? C.warning : C.caution;
    ctx.strokeStyle = C.sea;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y - 5.5);
    ctx.lineTo(x + 5, y + 3.5);
    ctx.lineTo(x - 5, y + 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Own ship symbol drawn above track and alerts.
  if (now) hull(ctx, nowX, nowY, now.hdg, own?.L ?? 0, own?.B ?? 0, C.own, C.sea, 0.8, C.own);

  // Corner HUD: telemetry (top-left), north arrow (top-right), scale bar (bottom-left).
  if (lay.hud) {
    const { hud, hw } = lay;
    ctx.font = MONO_FONT;
    ctx.fillStyle = C.hudBg;
    ctx.fillRect(8.5, 8.5, hw, 20);
    ctx.strokeStyle = C.hudBorder; ctx.lineWidth = 1;
    ctx.strokeRect(8.5, 8.5, hw, 20);
    ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(hud, 15, 19);
  }

  // North arrow (top-right corner).
  const nBoxX = cw - 34.5, nBoxY = 8.5, nCx = cw - 21;
  ctx.fillStyle = C.hudBg; ctx.fillRect(nBoxX, nBoxY, 26, 38);
  ctx.strokeStyle = C.hudBorder; ctx.lineWidth = 1; ctx.strokeRect(nBoxX, nBoxY, 26, 38);
  ctx.fillStyle = C.text; ctx.font = '700 9.5px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText('N', nCx, 11);
  // Right half filled, left half outlined.
  ctx.beginPath(); ctx.moveTo(nCx, 22); ctx.lineTo(nCx + 5, 41); ctx.lineTo(nCx, 37.5); ctx.closePath();
  ctx.fillStyle = C.text; ctx.fill();
  ctx.beginPath(); ctx.moveTo(nCx, 22); ctx.lineTo(nCx - 5, 41); ctx.lineTo(nCx, 37.5); ctx.closePath();
  ctx.strokeStyle = C.muted; ctx.lineWidth = 1; ctx.stroke();

  // Scale bar in NM (bottom-left corner).
  const { scaleNm, barW, sLabel, sLabW, sBoxW } = lay;
  ctx.font = MONO_FONT;
  const sx0 = 14, sy0 = ch - 16;
  ctx.fillStyle = C.hudBg; ctx.fillRect(8.5, ch - 29.5, sBoxW, 21);
  ctx.strokeStyle = C.hudBorder; ctx.lineWidth = 1; ctx.strokeRect(8.5, ch - 29.5, sBoxW, 21);
  const halfW = barW / 2;
  ctx.fillStyle = C.text; ctx.fillRect(sx0, sy0 - 3, halfW, 3.5);
  ctx.strokeStyle = C.text; ctx.lineWidth = 1;
  ctx.strokeRect(sx0 + 0.5, sy0 - 3, barW, 3.5);
  ctx.beginPath();
  ctx.moveTo(sx0 + 0.5, sy0 - 6); ctx.lineTo(sx0 + 0.5, sy0 + 0.5);
  ctx.moveTo(sx0 + halfW + 0.5, sy0 - 5); ctx.lineTo(sx0 + halfW + 0.5, sy0 + 0.5);
  ctx.moveTo(sx0 + barW + 0.5, sy0 - 6); ctx.lineTo(sx0 + barW + 0.5, sy0 + 0.5);
  ctx.stroke();
  ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(sLabel, sx0 + barW + 7, sy0 - 2.5);

  return v;
}

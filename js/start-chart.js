/* ── Start screen chart ────────────────────────────────────────────────
   The New session dialog's area chooser, drawn as a chart-folio index: the
   Sea of Marmara with the Istanbul and Çanakkale charts framed where they
   lie, insets along its lower-left and upper-left corners for the Straits of
   Gibraltar, Dover and Singapore (as a chart sets a distant area in an inset), and beside it an "Open waters"
   column with the Mediterranean and the open sea of the Imazu cases. The frames themselves are radio
   inputs laid over the canvas (js/main.js); this module only lays out and
   draws. Data: data/areas/previews.json (scripts/build-previews.mjs). */

import { IMAZU_TABLE, imazuCaseNumber } from './colreg/imazu.js';
import { MED_VOYAGES } from './areas/med.js';

/** The chart's size in CSS pixels, and the share the Marmara overview takes. */
export const START_CHART = Object.freeze({ width: 680, height: 440, overview: 0.68, gap: 8, pad: 9, caption: 18, header: 20 });
/**
 * The chart across the whole of a wide dialog: a long, low folio, the overview wider than the compact
 * one's so the far insets and the straits have room side by side. Used from `minWidth` CSS px across.
 */
export const START_CHART_WIDE = Object.freeze({ width: 1120, height: 380, overview: 0.72, minWidth: 900 });
/** The same on a screen under `maxScreen` CSS px high (a 1366x768 laptop): her ship and the weather stay in sight below it. */
export const START_CHART_LOW = Object.freeze({ width: 1120, height: 330, overview: 0.72, maxScreen: 820 });

/** Minimum hit radius (CSS px) for picking a Mediterranean voyage start on the basin (diameter 26 px ≥ 24 px). */
export const MED_VOYAGE_HIT_RADIUS = 13;

/** Colours: an S-52 dusk-like palette on the dialog's dark sheet. */
export const START_COLOURS = Object.freeze({
  sea: '#0d1722', seaInset: '#0f1b28', land: '#1d2420', shore: '#3a4840',
  landBasin: '#27332c', shoreBasin: '#607a6b', passage: '#e080e0',
  voyageRoute: '#f290f2', voyageActive: '#7ccbf8', voyageDot: '#e8eef4',
  voyageRing: 'rgba(124, 203, 248, 0.24)', voyageFaint: 'rgba(124, 203, 248, 0.72)', voyageHover: '#a8defb',
  graticule: '#1a2836', graticuleLand: 'rgba(200, 220, 235, 0.045)', neatline: '#2d3d4e',
  water: '#66849e', label: '#8ea2b4', labelBg: 'rgba(11, 18, 26, 0.78)',
  column: '#3d4c5c', columnBg: '#0b121a', columnRule: '#23303d',
  tss: '#c864c8',
  ring: '#2d4156', own: '#e8eef4', target: '#7ccbf8', targetFill: 'rgba(124, 203, 248, 0.22)', vector: '#7ccbf8'
});

/** Dimmed S-52 night-like palette when the bridge is on night lighting. */
export const START_NIGHT_COLOURS = Object.freeze({
  sea: '#070c12', seaInset: '#080e16', land: '#121714', shore: '#26322b',
  landBasin: '#19231d', shoreBasin: '#3e5347', passage: '#aa5eaa',
  voyageRoute: '#b868b8', voyageActive: '#5095ba', voyageDot: '#a8bccb',
  voyageRing: 'rgba(80, 149, 186, 0.22)', voyageFaint: 'rgba(80, 149, 186, 0.62)', voyageHover: '#70b0d0',
  graticule: '#111b26', graticuleLand: 'rgba(160, 185, 205, 0.035)', neatline: '#1f2b38',
  water: '#40586d', label: '#637687', labelBg: 'rgba(7, 11, 16, 0.84)',
  column: '#283440', columnBg: '#060a0f', columnRule: '#19232d',
  tss: '#8f4a8f',
  ring: '#1d2b3a', own: '#bac6d1', target: '#4e91b5', targetFill: 'rgba(78, 145, 181, 0.18)', vector: '#4e91b5'
});

const COS = Math.cos(40.65 * Math.PI / 180);
const MARGIN_DEG = 0.32;
const MIN_FRAME = Object.freeze({ w: 50, h: 64 });
/**
 * The far insets' height on the overview (px), the least an inset is shrunk to where its row is short
 * (the Mediterranean's, as wide as two), their margin from its edge and the width kept clear for the scale bar.
 */
const FAR_INSET = Object.freeze({ h: 96, minH: 80, margin: 6, scaleBar: 120 });

/**
 * Where everything sits on a chart of w by h CSS pixels: the overview's projection, each
 * area's frame (x, y, w, h) and the insets of the open waters.
 */
export function startChartLayout(previews, w = START_CHART.width, h = START_CHART.height, overview = START_CHART.overview) {
  const { gap, pad, caption, header } = START_CHART;
  const ovW = Math.round(w * overview);
  const ov = { x: 0, y: 0, w: ovW, h };
  // The overview: both straits with a margin, widened to fill its box at its true aspect.
  const fr = Object.values(previews.frames);
  let w0 = Math.min(...fr.map((f) => f[0])) - MARGIN_DEG, e0 = Math.max(...fr.map((f) => f[2])) + MARGIN_DEG;
  let s0 = Math.min(...fr.map((f) => f[1])) - MARGIN_DEG, n0 = Math.max(...fr.map((f) => f[3])) + MARGIN_DEG;
  const k = Math.min(ov.w / ((e0 - w0) * COS), ov.h / (n0 - s0));
  const cx = (w0 + e0) / 2, cy = (s0 + n0) / 2;
  const halfLon = ov.w / k / COS / 2, halfLat = ov.h / k / 2;
  [w0, e0, s0, n0] = [cx - halfLon, cx + halfLon, cy - halfLat, cy + halfLat];
  const project = (lon, lat) => [ov.x + (lon - w0) * COS * k, ov.y + (n0 - lat) * k];
  const frames = {};
  for (const [id, [fw, fs, fe, fn]] of Object.entries(previews.frames)) {
    const [x0, y0] = project(fw, fn), [x1, y1] = project(fe, fs);
    // Keep narrow straits (Istanbul) a comfortable click target, centred on the strait.
    const fwPx = Math.max(x1 - x0, MIN_FRAME.w);
    const fhPx = Math.max(y1 - y0, MIN_FRAME.h);
    const fx = Math.max(ov.x + 2, Math.min(ov.x + ov.w - fwPx - 2, (x0 + x1 - fwPx) / 2));
    let fy = Math.max(ov.y + 2, Math.min(ov.y + ov.h - fhPx - 2, (y0 + y1 - fhPx) / 2));
    // A frame so stretched that it reaches over another's (the Gulf of Izmit's under Istanbul's) grows away from it.
    for (const o of Object.values(frames)) {
      if (fx >= o.x + o.w || o.x >= fx + fwPx || fy >= o.y + o.h || o.y >= fy + fhPx) continue;
      fy = o.y < fy ? Math.min(Math.max(fy, o.y + o.h + 2), y0) : Math.max(Math.min(fy, o.y - fhPx - 2), y1 - fhPx);
    }
    frames[id] = { x: fx, y: fy, w: fwPx, h: fhPx };
  }
  // Areas far off the overview: insets along its lower-left corner, each at its own true shape, clear
  // of the scale bar; those that do not fit there go along its upper-left corner, over Thrace.
  const rows = [ov.y + ov.h - FAR_INSET.h - FAR_INSET.margin, ov.y + FAR_INSET.margin];
  const straits = Object.values(frames);
  // A strait's frame in the way (on the long, low chart the lower row reaches under Çanakkale's): the inset
  // goes on past it.
  const inTheWay = (x, y, w, h) => straits.find((o) => x < o.x + o.w + 2 && o.x < x + w + 2 && y < o.y + o.h + 2 && o.y < y + h + 2);
  let fx = ov.x + FAR_INSET.margin, row = 0;
  for (const [id, inset] of Object.entries(previews.insets ?? {})) {
    // A basin (the Mediterranean, with its passages) is the open waters' column's, not the overview's.
    if (inset.passages?.length) continue;
    const [fw, fs, fe, fn] = inset.frame;
    const cos = Math.cos(((fs + fn) / 2) * Math.PI / 180);
    const aspect = ((fe - fw) * cos) / (fn - fs);
    let fh, fwPx;
    for (let tries = 0; tries < 8; tries++) {
      fh = FAR_INSET.h; fwPx = fh * aspect;
      if (row === 0 && fx > ov.x + FAR_INSET.margin && fx + fwPx > ov.x + ov.w - FAR_INSET.scaleBar) { row = 1; fx = ov.x + FAR_INSET.margin; }
      // The top row has no scale bar: an inset too wide for what is left of it is shrunk to fit.
      const room = ov.x + ov.w - FAR_INSET.margin - fx;
      if (row === 1 && fwPx > room) { fh = Math.max(FAR_INSET.minH, room / aspect); fwPx = fh * aspect; }
      const o = inTheWay(fx, rows[row], fwPx, fh);
      if (!o) break;
      fx = o.x + o.w + FAR_INSET.margin;
    }
    frames[id] = { x: fx, y: rows[row], w: fwPx, h: fh, far: true };
    fx += fwPx + FAR_INSET.margin;
  }
  // The open waters: a column under its header, the basin at its own true shape over the open sea of
  // the Imazu cases, which takes the rest; each under its tag line.
  const col = { x: ovW + gap, y: 0, w: w - ovW - gap, h };
  const iw = col.w - 2 * pad;
  let y = col.y + header + pad + caption;
  for (const [id, inset] of Object.entries(previews.insets ?? {})) {
    if (!inset.passages?.length) continue;
    const [fw, fs, fe, fn] = inset.frame;
    const ih = iw * (fn - fs) / ((fe - fw) * Math.cos(((fs + fn) / 2) * Math.PI / 180));
    frames[id] = { x: col.x + pad, y, w: iw, h: ih, column: true };
    y += ih + pad + caption;
  }
  frames.imazu = { x: col.x + pad, y, w: iw, h: col.y + col.h - pad - y };
  return { width: w, height: h, overview: { ...ov, bbox: [w0, s0, e0, n0], k, project }, column: col, frames };
}

/** Projects (lon, lat) in degrees to CSS pixels inside an inset frame `r`. */
export function insetProjector(inset, r) {
  const [fw, fs, fe, fn] = inset.frame;
  const cos = Math.cos(((fs + fn) / 2) * Math.PI / 180), k = r.h / (fn - fs);
  return (lon, lat) => [r.x + (lon - fw) * cos * k, r.y + (fn - lat) * k];
}

/** Samples points and travel angles at given length fractions along a projected polyline `[[x, y], …]`. */
function routeArrows(pts, fracs = [0.28, 0.68]) {
  if (pts.length < 2) return [];
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) { segs.push({ a: pts[i - 1], dx, dy, len, from: total }); total += len; }
  }
  if (total <= 1e-6) return [];
  const out = [];
  for (const f of fracs) {
    const d = f * total;
    const s = segs.find((g) => d <= g.from + g.len) ?? segs[segs.length - 1];
    const t = Math.max(0, Math.min(1, (d - s.from) / s.len));
    out.push({ x: s.a[0] + s.dx * t, y: s.a[1] + s.dy * t, angle: Math.atan2(s.dy, s.dx) });
  }
  return out;
}

/**
 * Projected geometry of every Mediterranean voyage on the start chart: its start `(x, y)`,
 * heading (degrees, clockwise from north), and for a passage its projected route polyline and
 * direction-of-travel arrows; for free sailing its short heading arrow endpoint.
 */
export function medVoyageGeometry(previews, L = startChartLayout(previews), voyages = MED_VOYAGES) {
  const inset = previews?.insets?.med, r = L?.frames?.med;
  if (!inset || !r) return [];
  const toXY = insetProjector(inset, r);
  const ARROW_LEN = 17;
  return voyages.map((v) => {
    const [lat, lon, heading] = v.start;
    const [x, y] = toXY(lon, lat);
    if (v.route?.length >= 2) {
      const route = v.route.map(([la, lo]) => toXY(lo, la));
      return {
        id: v.id, label: v.label, passage: true, x, y, heading,
        route, end: route[route.length - 1], arrows: routeArrows(route)
      };
    }
    const rad = heading * Math.PI / 180;
    const dx = Math.sin(rad), dy = -Math.cos(rad);
    return {
      id: v.id, label: v.label, passage: false, x, y, heading,
      route: null, tip: [x + dx * ARROW_LEN, y + dy * ARROW_LEN], angle: Math.atan2(dy, dx)
    };
  });
}

/**
 * Hit-tests `(x, y)` (chart CSS px) against the Mediterranean voyages' starts.
 * Returns the matched voyage geometry or `null`. When multiple voyages share the same start
 * (Gibraltar), `cycle: true` advances past `currentId` so repeated clicks step through them.
 */
export function hitMedVoyage(previews, L, x, y, { currentId = null, cycle = false, radius = MED_VOYAGE_HIT_RADIUS, voyages = MED_VOYAGES } = {}) {
  const items = medVoyageGeometry(previews, L, voyages);
  let best = null, bestD = radius;
  for (const item of items) {
    const d = Math.hypot(x - item.x, y - item.y);
    if (d <= bestD + 1e-6 && (!best || d < bestD - 1e-6)) { best = item; bestD = d; }
  }
  if (!best) return null;
  const group = items.filter((it) => Math.hypot(it.x - best.x, it.y - best.y) <= 1);
  if (group.length === 1) return best;
  const idx = currentId ? group.findIndex((it) => it.id === currentId) : -1;
  if (cycle) return idx >= 0 ? group[(idx + 1) % group.length] : group[0];
  return idx >= 0 ? group[idx] : group[0];
}

/* ── Drawing ── */

const path = (ctx, flat, toXY, close) => {
  ctx.beginPath();
  for (let i = 0; i < flat.length; i += 2) {
    const [x, y] = toXY(flat[i], flat[i + 1]);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  if (close) ctx.closePath();
};

function drawLabelChip(ctx, text, x, y, bg, fg, align = 'left', baseline = 'top') {
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  const tw = ctx.measureText(text).width;
  const px = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
  const py = baseline === 'middle' ? y - 5 : baseline === 'bottom' ? y - 10 : y - 1;
  ctx.fillStyle = bg;
  ctx.fillRect(px - 2, py, tw + 4, 11);
  ctx.fillStyle = fg;
  ctx.fillText(text, x, y);
}

function drawOverview(ctx, previews, L, C) {
  const ov = L.overview;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ov.x, ov.y, ov.w, ov.h);
  ctx.clip();
  ctx.fillStyle = C.sea;
  ctx.fillRect(ov.x, ov.y, ov.w, ov.h);
  // Graticule every half degree across the sea.
  const [w0, s0, e0, n0] = ov.bbox;
  const lons = [], lats = [];
  for (let lon = Math.ceil(w0 * 2) / 2; lon < e0; lon += 0.5) lons.push(lon);
  for (let lat = Math.ceil(s0 * 2) / 2; lat < n0; lat += 0.5) lats.push(lat);
  ctx.strokeStyle = C.graticule;
  ctx.lineWidth = 1;
  for (const lon of lons) {
    const x = Math.round(ov.project(lon, n0)[0]) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, ov.y); ctx.lineTo(x, ov.y + ov.h); ctx.stroke();
  }
  for (const lat of lats) {
    const y = Math.round(ov.project(w0, lat)[1]) + 0.5;
    ctx.beginPath(); ctx.moveTo(ov.x, y); ctx.lineTo(ov.x + ov.w, y); ctx.stroke();
  }
  // Land.
  ctx.fillStyle = C.land;
  ctx.strokeStyle = C.shore;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (const ring of previews.overview.land) {
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = ov.project(ring[i], ring[i + 1]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
  ctx.stroke();
  // Inside each strait's chart bounds, its own coastline: the narrows open as they are.
  for (const [id, rings] of Object.entries(previews.straits ?? {})) {
    const [fw, fs, fe, fn] = previews.frames[id];
    const [x0, y0] = ov.project(fw, fn), [x1, y1] = ov.project(fe, fs);
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    ctx.fillStyle = C.sea; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = C.land;
    ctx.beginPath();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const [x, y] = ov.project(ring[i], ring[i + 1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.stroke();
    ctx.restore();
  }
  // Faint graticule continuation over land so the chart reads as one sheet.
  ctx.strokeStyle = C.graticuleLand;
  ctx.lineWidth = 1;
  for (const lon of lons) {
    const x = Math.round(ov.project(lon, n0)[0]) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, ov.y); ctx.lineTo(x, ov.y + ov.h); ctx.stroke();
  }
  for (const lat of lats) {
    const y = Math.round(ov.project(w0, lat)[1]) + 0.5;
    ctx.beginPath(); ctx.moveTo(ov.x, y); ctx.lineTo(ov.x + ov.w, y); ctx.stroke();
  }
  // The seas' names, in the chart's italic for water.
  ctx.fillStyle = C.water;
  ctx.font = 'italic 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [name, lon, lat] of [['Sea of Marmara', 28.0, 40.72], ['Black Sea', 28.9, 41.64], ['Aegean Sea', 25.75, 40.1]]) {
    const [x, y] = ov.project(lon, lat);
    if (x > ov.x + 36 && x < ov.x + ov.w - 36 && y > ov.y + 22 && y < ov.y + ov.h - 14) ctx.fillText(name, x, y);
  }
  // Chart neatline, border ticks and graticule labels along the top and left edges (drawn over land).
  ctx.strokeStyle = C.neatline;
  ctx.lineWidth = 1;
  ctx.strokeRect(ov.x + 0.5, ov.y + 0.5, ov.w - 1, ov.h - 1);
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (const lon of lons) {
    const x = Math.round(ov.project(lon, n0)[0]) + 0.5;
    ctx.strokeStyle = C.neatline;
    ctx.beginPath(); ctx.moveTo(x, ov.y); ctx.lineTo(x, ov.y + 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, ov.y + ov.h - 4); ctx.lineTo(x, ov.y + ov.h); ctx.stroke();
    if (x > ov.x + 42 && x < ov.x + ov.w - 34) {
      drawLabelChip(ctx, `${lon.toFixed(1)}°E`, x + 3, ov.y + 5, C.labelBg, C.label, 'left', 'top');
    }
  }
  for (const lat of lats) {
    const y = Math.round(ov.project(w0, lat)[1]) + 0.5;
    ctx.strokeStyle = C.neatline;
    ctx.beginPath(); ctx.moveTo(ov.x, y); ctx.lineTo(ov.x + 4, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ov.x + ov.w - 4, y); ctx.lineTo(ov.x + ov.w, y); ctx.stroke();
    if (y > ov.y + 22 && y < ov.y + ov.h - 14) {
      drawLabelChip(ctx, `${lat.toFixed(1)}°N`, ov.x + 3, y, C.labelBg, C.label, 'left', 'middle');
    }
  }
  // Nautical-mile scale bar in the lower-right corner (1° latitude = 60 NM).
  const nm30 = (ov.k / 60) * 30;
  const sx1 = ov.x + ov.w - 14, sx0 = sx1 - nm30, sy = ov.y + ov.h - 11;
  ctx.fillStyle = C.labelBg;
  ctx.fillRect(sx0 - 5, sy - 12, nm30 + 16, 19);
  ctx.strokeStyle = C.label;
  ctx.fillStyle = C.label;
  ctx.lineWidth = 1;
  ctx.fillRect(sx0, sy, nm30 / 2, 2.5);
  ctx.strokeRect(sx0 + 0.5, sy + 0.5, nm30 - 1, 2);
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left'; ctx.fillText('0', sx0, sy - 2);
  ctx.textAlign = 'center'; ctx.fillText('15', sx0 + nm30 / 2, sy - 2);
  ctx.textAlign = 'right'; ctx.fillText('30 NM', sx1 + 6, sy - 2);
  ctx.restore();
}

/** An inset's sea; its name is the frame's tag over it (js/main.js). */
function insetBox(ctx, r, C) {
  ctx.fillStyle = C.seaInset;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

/**
 * A far area's inset on the overview (or the basin's in the open waters' column, `r.column`): its
 * coastline and traffic lanes, at its own scale, in a neatline.
 */
function drawFarInset(ctx, inset, r, C, medOpt = null) {
  const toXY = insetProjector(inset, r);
  const basin = !!inset.passages?.length;
  ctx.save();
  // A gap of the overview's sea round it, so it reads as laid on the sheet.
  if (!r.column) {
    ctx.fillStyle = C.sea;
    ctx.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  }
  insetBox(ctx, r, C);
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  // A canal framed wider than its chart: the land either side of it (Natural Earth's), unstroked so it
  // runs on into the chart's own coast.
  if (inset.pad?.length) {
    ctx.fillStyle = C.land;
    ctx.beginPath();
    for (const ring of inset.pad) {
      for (let i = 0; i < ring.length; i += 2) {
        const [x, y] = toXY(ring[i], ring[i + 1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
  ctx.fillStyle = basin ? (C.landBasin ?? C.land) : C.land;
  ctx.strokeStyle = basin ? (C.shoreBasin ?? C.shore) : C.shore;
  ctx.lineWidth = basin ? 1.0 : 0.8;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const ring of inset.land) {
    for (let i = 0; i < ring.length; i += 2) {
      const [x, y] = toXY(ring[i], ring[i + 1]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
  ctx.stroke();
  // The passages' tracks (the Mediterranean's), dashed; dimmed when a specific voyage is previewed.
  if (basin) {
    const activeVoyage = medOpt?.active ?? null;
    // Draw shared prefix segments once so overlapping western legs keep crisp, uniform dashes.
    const segs = [];
    const lead = inset.passages[0];
    for (let idx = 0; idx < inset.passages.length; idx++) {
      const p = inset.passages[idx];
      let start = 0;
      if (idx > 0) {
        let shared = 0;
        while (shared + 1 < p.length && shared + 1 < lead.length && p[shared] === lead[shared] && p[shared + 1] === lead[shared + 1]) shared += 2;
        if (shared >= 4) start = shared - 2;
      }
      segs.push(start > 0 ? p.slice(start) : p);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!activeVoyage) {
      // Subtle sea-coloured casing keeps the dashed tracks legible past islands at 80–96 px height.
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = C.seaInset;
      ctx.lineWidth = 2.6;
      for (const s of segs) path(ctx, s, toXY, false), ctx.stroke();
      ctx.restore();
    }
    const trackCol = C.passage ?? C.tss;
    ctx.save();
    if (activeVoyage) ctx.globalAlpha = 0.24;
    ctx.strokeStyle = trackCol;
    ctx.lineWidth = activeVoyage ? 1.0 : 1.3;
    ctx.setLineDash(activeVoyage ? [3.5, 3] : [4.5, 3]);
    for (const s of segs) path(ctx, s, toXY, false), ctx.stroke();
    ctx.setLineDash([]);
    if (!activeVoyage) {
      // Small terminal markers anchor the passages' ends (Gibraltar, Port Said, Çanakkale).
      ctx.fillStyle = trackCol;
      for (let idx = 0; idx < inset.passages.length; idx++) {
        const p = inset.passages[idx];
        if (p.length < 4) continue;
        const ends = idx === 0 ? [0, p.length - 2] : [p.length - 2];
        for (const o of ends) {
          const [x, y] = toXY(p[o], p[o + 1]);
          ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 2 * Math.PI); ctx.fill();
        }
      }
    }
    ctx.restore();
    if (medOpt?.voyages?.length) drawMedVoyages(ctx, medOpt.voyages, activeVoyage, medOpt.hovered ?? null, C);
  }
  // The traffic lanes, an arrow each way at mid-length.
  for (const lane of inset.lanes) {
    const p = lane.line, mid = Math.max(0, Math.floor(p.length / 4) - 1) * 2;
    if (p.length < 4) continue;
    const [x0, y0] = toXY(p[mid], p[mid + 1]), [x1, y1] = toXY(p[mid + 2], p[mid + 3]);
    arrow(ctx, (x0 + x1) / 2, (y0 + y1) / 2, Math.atan2(y1 - y0, x1 - x0), 15, C.tss);
  }
  // Framed wider than its chart: the chart's own bounds, dashed, so what lies round it reads as context.
  if (inset.area) {
    const [a, b] = toXY(inset.area[0], inset.area[3]), [c, d] = toXY(inset.area[2], inset.area[1]);
    ctx.strokeStyle = C.neatline; ctx.lineWidth = 0.8; ctx.setLineDash([3, 2]);
    ctx.strokeRect(Math.round(a) + 0.5, b, Math.round(c - a), d - b);
    ctx.setLineDash([]);
  }
  ctx.restore();
  ctx.strokeStyle = C.neatline; ctx.lineWidth = 1;
  ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
}

/** Draws a filled directional arrowhead centred at `(x, y)` pointing along `a` (radians). */
function drawArrowHead(ctx, x, y, a, size, fill, casing = null) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(size * 0.65, 0);
  ctx.lineTo(-size * 0.5, -size * 0.52);
  ctx.lineTo(-size * 0.22, 0);
  ctx.lineTo(-size * 0.5, size * 0.52);
  ctx.closePath();
  if (casing) {
    ctx.strokeStyle = casing;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

/**
 * Draws the Mediterranean voyages on its basin panel: every voyage start faintly (deduplicated at
 * shared starts), hover ring if any, and when the Mediterranean is chosen, the active passage
 * (route line, direction arrows, start and end) or free-sailing start (ring, point, heading arrow).
 */
function drawMedVoyages(ctx, voyages, active, hovered, C) {
  // Unique start spots so co-located starts (Gibraltar) do not stack alpha.
  const spots = [];
  for (const v of voyages) {
    if (!spots.some((s) => Math.hypot(s.x - v.x, s.y - v.y) <= 1)) spots.push(v);
  }
  for (const s of spots) {
    const isActiveSpot = active && Math.hypot(s.x - active.x, s.y - active.y) <= 1;
    const isHoveredSpot = hovered && Math.hypot(s.x - hovered.x, s.y - hovered.y) <= 1;
    if (!isActiveSpot) {
      ctx.save();
      ctx.globalAlpha = active ? 0.78 : 0.62;
      ctx.fillStyle = C.seaInset;
      ctx.beginPath(); ctx.arc(s.x, s.y, 3.4, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = C.voyageFaint ?? C.target;
      ctx.beginPath(); ctx.arc(s.x, s.y, 2.2, 0, 2 * Math.PI); ctx.fill();
      ctx.restore();
    }
    if (isHoveredSpot && !isActiveSpot) {
      ctx.save();
      ctx.strokeStyle = C.seaInset;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.75;
      ctx.beginPath(); ctx.arc(s.x, s.y, 5.4, 0, 2 * Math.PI); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = C.voyageHover ?? C.voyageActive ?? C.target;
      ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.arc(s.x, s.y, 5.4, 0, 2 * Math.PI); ctx.stroke();
      ctx.restore();
    }
  }
  if (!active) return;
  const activeCol = C.voyageActive ?? C.target;
  const dotCol = C.voyageDot ?? C.own;
  const routeCol = C.voyageRoute ?? C.passage;
  const ringFill = C.voyageRing ?? C.targetFill;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (active.passage && active.route?.length >= 2) {
    // Route casing + crisp route line.
    ctx.beginPath();
    ctx.moveTo(active.route[0][0], active.route[0][1]);
    for (let i = 1; i < active.route.length; i++) ctx.lineTo(active.route[i][0], active.route[i][1]);
    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.strokeStyle = C.seaInset;
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = routeCol;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Direction-of-travel arrows along the passage.
    for (const ar of active.arrows) drawArrowHead(ctx, ar.x, ar.y, ar.angle, 6.2, routeCol, C.seaInset);
    // Destination ring at the passage's end.
    const [ex, ey] = active.end;
    ctx.beginPath(); ctx.arc(ex, ey, 2.7, 0, 2 * Math.PI);
    ctx.fillStyle = C.seaInset; ctx.fill();
    ctx.strokeStyle = routeCol; ctx.lineWidth = 1.4; ctx.stroke();
    // Prominent start marker at Gibraltar.
    ctx.beginPath(); ctx.arc(active.x, active.y, 5.2, 0, 2 * Math.PI);
    ctx.fillStyle = ringFill; ctx.fill();
    ctx.strokeStyle = C.seaInset; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.strokeStyle = activeCol; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(active.x, active.y, 2.3, 0, 2 * Math.PI);
    ctx.fillStyle = dotCol; ctx.fill();
  } else {
    // Free sailing: small ring, short heading arrow, and crisp start dot.
    const [tx, ty] = active.tip;
    const dx = Math.cos(active.angle), dy = Math.sin(active.angle);
    // Ring around the start point.
    ctx.beginPath(); ctx.arc(active.x, active.y, 6.2, 0, 2 * Math.PI);
    ctx.fillStyle = ringFill; ctx.fill();
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = C.seaInset; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = activeCol; ctx.lineWidth = 1.35; ctx.stroke();
    // Heading arrow shaft (from start towards tip, cased for legibility).
    ctx.beginPath(); ctx.moveTo(active.x, active.y); ctx.lineTo(tx - dx * 3, ty - dy * 3);
    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.strokeStyle = C.seaInset; ctx.lineWidth = 3.2; ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = activeCol; ctx.lineWidth = 1.5; ctx.stroke();
    drawArrowHead(ctx, tx, ty, active.angle, 6.2, activeCol, C.seaInset);
    // Start point dot on top.
    ctx.beginPath(); ctx.arc(active.x, active.y, 2.4, 0, 2 * Math.PI);
    ctx.fillStyle = C.seaInset; ctx.fill();
    ctx.beginPath(); ctx.arc(active.x, active.y, 1.9, 0, 2 * Math.PI);
    ctx.fillStyle = dotCol; ctx.fill();
  }
  ctx.restore();
}

function arrow(ctx, x, y, a, len, colour) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1.25;
  ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2 - 4, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(len / 2, 0); ctx.lineTo(len / 2 - 5, -3); ctx.lineTo(len / 2 - 5, 3); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawImazu(ctx, r, caseNumber, C) {
  insetBox(ctx, r, C);
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2 + 4, R = Math.min(r.w, r.h) * 0.395, k = R / 6;
  // Meeting-point reticle and range rings at 2, 4 and 6 NM, with compass rose ticks.
  ctx.strokeStyle = C.ring; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 4, cy); ctx.lineTo(cx + 4, cy);
  ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  for (const nm of [2, 4, 6]) { ctx.beginPath(); ctx.arc(cx, cy, nm * k, 0, 2 * Math.PI); ctx.stroke(); }
  for (let d = 0; d < 360; d += 10) {
    const a = d * Math.PI / 180, r0 = 6 * k;
    const r1 = r0 + (d % 90 === 0 ? 6.5 : d % 30 === 0 ? 5 : 3);
    ctx.beginPath(); ctx.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); ctx.lineTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); ctx.stroke();
  }
  ctx.fillStyle = C.label; ctx.font = '700 8.5px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - 6 * k - 11);
  // Range-ring labels along the 315° (NW) radial, which is clear in all 22 Imazu cases.
  ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
  const nw = 315 * Math.PI / 180;
  for (const [nm, text] of [[2, '2'], [4, '4'], [6, '6 NM']]) {
    const lx = cx + Math.sin(nw) * nm * k, ly = cy - Math.cos(nw) * nm * k;
    drawLabelChip(ctx, text, lx - (nm === 6 ? 2 : 0), ly - (nm === 6 ? 2 : 0), C.seaInset, C.label, 'center', 'middle');
  }
  // Own ship 6 NM south heading north; each target where the table puts her, with her vector.
  const ship = (x, y, hdg, colour, fill) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(hdg * Math.PI / 180);
    ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.lineTo(3.8, 4.5); ctx.lineTo(-3.8, 4.5); ctx.closePath();
    ctx.strokeStyle = C.seaInset; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.fillStyle = C.seaInset; ctx.fill();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = colour; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();
  };
  const vector = (x, y, hdg, len, colour) => {
    const a = hdg * Math.PI / 180;
    const x1 = x + Math.sin(a) * len, y1 = y - Math.cos(a) * len;
    ctx.strokeStyle = colour; ctx.lineWidth = 1.25; ctx.setLineDash([4, 2.5]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(x1, y1, 1.5, 0, 2 * Math.PI); ctx.fill();
  };
  vector(cx, cy + 6 * k, 0, 3 * k, C.own);
  ship(cx, cy + 6 * k, 0, C.own, C.own);
  for (const [X, Y, psi] of IMAZU_TABLE[imazuCaseNumber(caseNumber) - 1]) {
    const x = cx + Y * k, y = cy - X * k, range = Math.hypot(X, Y);
    vector(x, y, psi, range / 2 * k, C.vector);
    ship(x, y, psi, C.target, C.targetFill);
  }
  ctx.fillStyle = C.label; ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.fillText(`Case ${caseNumber}`, r.x + r.w - 6, r.y + r.h - 5);
  ctx.restore();
}

/**
 * Draws the whole chart on a canvas sized w by h CSS pixels (backing store in device pixels).
 * @param {HTMLCanvasElement} canvas
 * @param {object} previews data/areas/previews.json
 * @param {{ imazuCase?: number, medVoyage?: string|null, hoveredMedVoyage?: string|null, night?: boolean }} o
 */
export function drawStartChart(canvas, previews, { imazuCase = 1, medVoyage = null, hoveredMedVoyage = null, night = false, size = START_CHART } = {}) {
  const w = size.width, h = size.height;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const C = night ? START_NIGHT_COLOURS : START_COLOURS;
  const L = startChartLayout(previews, w, h, size.overview ?? START_CHART.overview);
  drawOverview(ctx, previews, L, C);
  for (const [id, inset] of Object.entries(previews.insets ?? {})) if (L.frames[id] && !L.frames[id].column) drawFarInset(ctx, inset, L.frames[id], C);
  const col = L.column;
  ctx.save();
  ctx.fillStyle = C.columnBg;
  ctx.fillRect(col.x, col.y, col.w, col.h);
  ctx.strokeStyle = C.column; ctx.lineWidth = 1;
  ctx.strokeRect(col.x + 0.5, col.y + 0.5, col.w - 1, col.h - 1);
  ctx.strokeRect(col.x + 3.5, col.y + 3.5, col.w - 7, col.h - 7);
  ctx.strokeStyle = C.columnRule;
  ctx.beginPath();
  ctx.moveTo(col.x + 4, col.y + START_CHART.header + 0.5);
  ctx.lineTo(col.x + col.w - 4, col.y + START_CHART.header + 0.5);
  ctx.stroke();
  ctx.fillStyle = C.label;
  ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OPEN WATERS', col.x + col.w / 2, col.y + (START_CHART.header + 4) / 2);
  ctx.restore();
  const medGeom = previews.insets?.med ? medVoyageGeometry(previews, L) : [];
  const medOpt = {
    voyages: medGeom,
    active: medVoyage ? medGeom.find((v) => v.id === medVoyage) ?? null : null,
    hovered: hoveredMedVoyage ? medGeom.find((v) => v.id === hoveredMedVoyage) ?? null : null
  };
  for (const [id, inset] of Object.entries(previews.insets ?? {})) if (L.frames[id]?.column) drawFarInset(ctx, inset, L.frames[id], C, id === 'med' ? medOpt : null);
  drawImazu(ctx, L.frames.imazu, imazuCase, C);
  return L;
}

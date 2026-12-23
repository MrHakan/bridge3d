/* ==========================================================================
   Bridge 3D — ECDIS chart renderer (Canvas 2D)
   --------------------------------------------------------------------------
   Draws an area's chart in S-52 colours and display categories: depth areas
   in two or four shades about the safety contour, depth contours, the safety
   contour, land and coastline, soundings, traffic separation, anchorages,
   bridges, aids to navigation and lights; then own ship, her vectors and
   past track, AIS and tracked targets, VRM, EBL, the cursor, scale bar and north arrow.

   The symbols are drawn for this simulator after the S-52 / IEC 62288
   conventions (shape, colour token, size); no symbol artwork is copied.

   View: { ce, cn } is the world point at the canvas centre, `scale` metres
   per CSS pixel, `rot` the true direction that points up the screen.
   ========================================================================== */

import { PALETTES, paletteFor, layerVisible, scaminVisible, effectiveSafetyContour, depthToken, soundingToken, soundingParts, LIGHT_TOKEN } from './s52.js';
import { markColours, markPattern, markTopmark, topmarkColour, describeMark } from './iala.js';
import { chartLights, chartLabel, describeLight, drawnElevation } from './lights.js';
import { drawTargetSymbol } from '../target-symbols.js';
import { TOWER_RADIUS } from './geo.js';
import { drawCyclone } from './cyclone.js';
import { quayOf, bollardsOf, dredgedAt, ALONGSIDE_M } from '../berths.js';

const RAD = Math.PI / 180;
const NM = 1852;
// The search's dashes (drawSar): circles of probable error, the area, the pattern's track; set once, not each frame.
const SAR_DASH_E = [4, 4], SAR_DASH_AREA = [8, 5], SAR_DASH_TRACK = [3, 4], SAR_SOLID = [];
/** A position line run up for a running fix (js/coastal.js), and a solid one. */
const RUN_UP_DASH = [8, 4], NO_DASH = [];
const MM = 3.78;   // CSS px per millimetre at 96 dpi

export const RANGES_NM = Object.freeze([0.25, 0.5, 0.75, 1.5, 3, 6, 12, 24]);
/** The overview ranges beyond those, for a chart that is a whole sea (a rebasing area: the Mediterranean). */
export const SMALL_RANGES_NM = Object.freeze([48, 96, 192, 384, 768]);
const SEA_RANGES_NM = Object.freeze([...RANGES_NM, ...SMALL_RANGES_NM]);
/** The ranges an area's chart offers. */
export const rangesFor = (area) => (area?.scenario?.rebases ? SEA_RANGES_NM : RANGES_NM);
/** Past this range (NM) the chart is an overview: only the major lights, as flares (only a rebasing area's). */
export const OVERVIEW_NM = 24;
/** Past this one no lights at all: a sea's hundreds of them would hide its coasts. */
export const NO_LIGHTS_NM = 96;
/** The range (NM) a view shows: the ECDIS's own, else from its scale and the canvas (scaleForRange's inverse). */
const viewRangeNm = (view, w, h) => view.rangeNm ?? (view.scale * Math.min(w, h)) / 2 / NM;
const SCALE_BAR_NM = Object.freeze([10, 100, 500]);
const GRATICULE_MIN = Object.freeze([0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300]);
// The size (CSS px) a chart never laid out is drawn at: the 3D console display's chart area.
const HIDDEN_W = 694, HIDDEN_H = 506;
/** Compilation scale of the area data: the 25 m build grid reads like a 1:22 000 chart. */
export const COMPILATION_SCALE = 22000;

/** Scale (m per CSS px) that shows `rangeNm` from the centre to the nearer canvas edge. */
export const scaleForRange = (rangeNm, w, h) => (rangeNm * NM) / (Math.min(w, h) / 2);
/** Chart scale denominator at `scale` m/px (96 dpi). */
export const scaleRatio = (scale) => Math.round(scale * 1000 * MM);

export function worldToScreen(view, w, h, e, n) {
  const de = e - view.ce, dn = n - view.cn;
  const c = Math.cos(view.rot * RAD), s = Math.sin(view.rot * RAD);
  return [w / 2 + (de * c - dn * s) / view.scale, h / 2 - (de * s + dn * c) / view.scale];
}

export function screenToWorld(view, w, h, x, y) {
  const X = (x - w / 2) * view.scale, Y = (h / 2 - y) * view.scale;
  const c = Math.cos(view.rot * RAD), s = Math.sin(view.rot * RAD);
  return [view.ce + X * c + Y * s, view.cn - X * s + Y * c];
}

function ringsPath(rings) {
  const p = new Path2D();
  for (const r of rings) {
    if (r.length < 6) continue;
    p.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
    p.closePath();
  }
  return p;
}

function linePath(lines) {
  const p = new Path2D();
  for (const l of lines) {
    if (l.length < 4) continue;
    p.moveTo(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
  }
  return p;
}

/**
 * A berth's dredged water (js/berths.js) as paths: the pocket off the quay, the basin and the channel
 * each its own (filled one by one, their union drawn), the quay's face apart.
 */
function berthPaths(b) {
  const q = quayOf(b), shapes = [];
  const rect = (ae, an, ue, un, L, w0, w1) => {
    const p = new Path2D(), we = un, wn = -ue;
    p.moveTo(ae + we * w0, an + wn * w0); p.lineTo(ae + ue * L + we * w0, an + un * L + wn * w0);
    p.lineTo(ae + ue * L + we * w1, an + un * L + wn * w1); p.lineTo(ae + we * w1, an + wn * w1); p.closePath();
    return p;
  };
  shapes.push(rect(q.ae, q.an, q.ue, q.un, q.L, 0, ALONGSIDE_M));
  if (b.basin) { const p = new Path2D(); p.arc(b.basin.e, b.basin.n, b.basin.r, 0, Math.PI * 2); shapes.push(p); }
  const l = b.approach?.line ?? [];
  for (let k = 0; k + 3 < l.length; k += 2) {
    const L = Math.hypot(l[k + 2] - l[k], l[k + 3] - l[k + 1]);
    shapes.push(rect(l[k], l[k + 1], (l[k + 2] - l[k]) / L, (l[k + 3] - l[k + 1]) / L, L, -b.approach.width / 2, b.approach.width / 2));
  }
  const quay = new Path2D();
  quay.moveTo(q.ae, q.an); quay.lineTo(q.be, q.bn);
  return { berth: b, shapes, quay, bollards: bollardsOf(b), };
}

/** Cached Path2D objects for one area (world coordinates). */
function preparePaths(chart) {
  const levels = Object.keys(chart.contours).map(Number).sort((a, b) => a - b);
  const contour = Object.fromEntries(levels.map((l) => [l, ringsPath(chart.contours[l])]));
  // A chart in tiles (js/areas/med.js) has its areas' rings closed along the tiles' edges: it gives the
  // lines to stroke (the contours and the coast) apart, and `rev` counts its rebuilds.
  const contourLine = chart.contourLines ? Object.fromEntries(levels.map((l) => [l, linePath(chart.contourLines[l] ?? [])])) : contour;
  const tss = chart.tss ?? {};
  return {
    levels, contour, contourLine, rev: chart.rev,
    land: ringsPath(chart.land),
    coast: chart.coast ? linePath(chart.coast) : null,
    // A chart in tiles: what it does not cover (painted as no data).
    noData: chart.noData?.length ? ringsPath(chart.noData) : null,
    tssZones: ringsPath(tss.zones ?? []),
    tssBoundaries: linePath(tss.boundaries ?? []),
    tssLines: linePath(tss.lines ?? []),
    anchorages: ringsPath((chart.anchorages ?? []).map((a) => a.ring)),
    cautions: ringsPath((chart.cautions ?? []).map((a) => a.ring)),
    berths: (chart.berths ?? []).map(berthPaths),
    // The soundings, but those in a berth's dredged water (deeper there now).
    soundings: chart.berths?.length ? chart.soundings.filter((s) => !chart.berths.some((b) => dredgedAt(b, s[0], s[1]))) : chart.soundings,
    // Chart objects from the seamarks (scripts/build-areas.mjs CHART_OBJECTS).
    ...Object.fromEntries(['cables', 'pipelines'].map((k) => [k, linePath((chart.objects?.[k] ?? []).map((o) => o.line))])),
    ...Object.fromEntries(['cableAreas', 'restricted', 'farms', 'dredged', 'fairways', 'itz'].map((k) => [k, ringsPath((chart.objects?.[k] ?? []).map((o) => o.ring))])),
    bridges: linePath((chart.bridges ?? []).map((b) => b.line)),
    towers: ringsPath((chart.bridges ?? []).flatMap((b) => (b.foundations ?? []).map(([e, n]) =>
      Array.from({ length: 16 }, (_, i) => [e + TOWER_RADIUS * Math.sin(i * Math.PI / 8), n + TOWER_RADIUS * Math.cos(i * Math.PI / 8)]).flat())))
  };
}

const COLOUR_TOKEN = { red: 'CHRED', green: 'CHGRN', yellow: 'CHYLW', black: 'CHBLK', white: 'CHWHT', orange: 'CHYLW', blue: 'RESBL' };

export function createChartRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let chart = null, paths = null, area = null, litAids = [];
  // A whole sea's chart on the overview ranges: beyond its window, the sea's coarse chart (`area.wideChart`),
  // drawn under it with its own paths and major lights.
  let wide = null, widePaths = null, wideAids = [];
  // The frame positions are in: the area's, until a passage moves it with her (js/rebase.js).
  let frame = null;
  // A rebasing area's chart is the whole sea: its box is the view's, wherever the frame is. One drawn round
  // her as she goes, in tiles (its `noData`): within the window drawn now (its bounds); beyond, no data.
  const seaBox = { e0: 0, n0: 0, e1: 0, n1: 0 }, ALL = { e0: -Infinity, n0: -Infinity, e1: Infinity, n1: Infinity };
  const boxOf = (view) => {
    if (!area.scenario?.rebases) return chart.bounds;
    const half = Math.hypot(w, h) * 0.5 * view.scale + 1, B = chart.noData ? chart.bounds : ALL;
    seaBox.e0 = Math.max(B.e0, view.ce - half); seaBox.e1 = Math.max(seaBox.e0, Math.min(B.e1, view.ce + half));
    seaBox.n0 = Math.max(B.n0, view.cn - half); seaBox.n1 = Math.max(seaBox.n0, Math.min(B.n1, view.cn + half));
    return seaBox;
  };
  // The view's box within the wide chart's bounds (the graticule's, on the overview ranges).
  const wideBox = (view) => {
    const half = Math.hypot(w, h) * 0.5 * view.scale + 1, B = wide.bounds;
    seaBox.e0 = Math.max(B.e0, view.ce - half); seaBox.e1 = Math.max(seaBox.e0, Math.min(B.e1, view.ce + half));
    seaBox.n0 = Math.max(B.n0, view.cn - half); seaBox.n1 = Math.max(seaBox.n0, Math.min(B.n1, view.cn + half));
    return seaBox;
  };
  let w = 0, h = 0, dpr = 1;

  /** A chart's depth areas, contours, no data, land and coast within the box `b` (world transform, clipped). */
  function drawAreas(pp, b, P, S, view, show) {
    const k = view.scale;
    // Depth areas: deepest first, each shallower contour painted over it (over the wide chart's deep water,
    // when it is under this one: no box of its own, whose antialiased edge would show).
    const levels = pp.levels;
    const safety = effectiveSafetyContour(S.safetyContour, levels);
    ctx.fillStyle = P[depthToken(levels[levels.length - 1], S, safety)];
    if (b) ctx.fillRect(b.e0, b.n0, b.e1 - b.e0, b.n1 - b.n0);
    for (let k = levels.length - 1; k >= 0; k--) {
      const drval1 = k > 0 ? levels[k - 1] : 0;
      ctx.fillStyle = P[depthToken(drval1, S, safety)];
      ctx.fill(pp.contour[levels[k]], 'evenodd');
    }
    if (S.shallowPattern) {
      // Shallow-water pattern (DIAMOND1-like): a diagonal hatch over water shallower than the safety contour.
      ctx.save();
      ctx.clip(pp.contour[safety], 'evenodd');
      screen();
      ctx.strokeStyle = P.CHGRF; ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (let x = -h; x < w; x += 14) { ctx.moveTo(x, h); ctx.lineTo(x + h, 0); }
      ctx.stroke();
      ctx.restore();
      worldTransform(view);
    }
    // Contours (Other / ALL), then the safety contour (Base).
    if (show('contours')) {
      ctx.strokeStyle = P.DEPCN; ctx.lineWidth = 0.8 * k;
      for (const l of levels) if (l !== safety) ctx.stroke(pp.contourLine[l]);
    }
    if (show('safetyContour')) {
      ctx.strokeStyle = P.DEPSC; ctx.lineWidth = 2 * k;
      ctx.stroke(pp.contourLine[safety]);
    }
    // Outside the chart's coverage: no data (its land drawn over it).
    if (pp.noData) {
      ctx.fillStyle = P.NODTA;
      ctx.fill(pp.noData, 'evenodd');
    }
    // Land and coastline.
    ctx.fillStyle = P.LANDA;
    ctx.fill(pp.land, 'evenodd');
    ctx.strokeStyle = P.CSTLN; ctx.lineWidth = 1.2 * k;
    ctx.stroke(pp.coast ?? pp.land);
  }

  /**
   * The berths' dredged water (S-52 DRGARE): its depth area over the charted one, and its limit dotted
   * (stroked twice its width under the fill, so only its outer half shows round their union); the
   * quay's face (Base) over it.
   */
  function drawDredged(pp, P, S, view, show) {
    const k = view.scale, safety = effectiveSafetyContour(S.safetyContour, pp.levels);
    for (const bp of pp.berths) {
      if (show('routeing')) {
        ctx.strokeStyle = P.CHGRD; ctx.lineWidth = 2.4 * k; ctx.setLineDash([2 * k, 3 * k]);
        for (const s of bp.shapes) ctx.stroke(s);
        ctx.setLineDash([]);
      }
      ctx.fillStyle = P[depthToken(bp.berth.depth, S, safety)];
      for (const s of bp.shapes) ctx.fill(s);
      ctx.strokeStyle = P.CSTLN; ctx.lineWidth = 2.6 * k;
      ctx.stroke(bp.quay);
    }
  }

  /**
   * The berths' bollards (S-52 MORFAC, Other) along the quay, numbered from its A end where the chart
   * is close enough to read them (every fifth closer than that), its name and depth off the face.
   */
  function drawBerths(pp, P, ws, onScreen, view) {
    for (const bp of pp.berths) {
      const b = bp.berth, gap = b.bollards / view.scale;
      if (gap < 4) continue;
      const q = quayOf(b);
      // The land side of the face on the screen: its numbers there.
      const [x0, y0] = ws(q.ae, q.an), [x1, y1] = ws(q.ae - q.we * 10, q.an - q.wn * 10);
      const d = Math.hypot(x1 - x0, y1 - y0) || 1, lx = (x1 - x0) / d, ly = (y1 - y0) / d;
      const every = gap >= 16 ? 1 : gap >= 6 ? 5 : 0;
      ctx.fillStyle = P.CHBLK;
      for (const bo of bp.bollards) {
        const p = ws(bo.e, bo.n);
        if (!onScreen(p)) continue;
        ctx.beginPath(); ctx.arc(p[0], p[1], 2.2, 0, Math.PI * 2); ctx.fill();
        if (every && (every === 1 || bo.no === 1 || bo.no % every === 0)) text(String(bo.no), p[0] + lx * 10, p[1] + ly * 10, P.CHBLK, { size: 9, align: 'center', base: 'middle' });
      }
      // Its name and depth off the middle of the face, clear of the bollards.
      const [mx, my] = ws((q.ae + q.be) / 2, (q.an + q.bn) / 2), off = Math.max(ALONGSIDE_M / 2 / view.scale, 34);
      const p = [mx - lx * off, my - ly * off];
      if (view.scale < 15 && onScreen(p)) {
        text(b.name, p[0], p[1] - 6, P.CHBLK, { size: 10, align: 'center', base: 'middle', weight: 'italic' });
        text(`dredged to ${b.depth} m`, p[0], p[1] + 7, P.CHGRD, { size: 9, align: 'center', base: 'middle' });
      }
    }
  }

  /**
   * Lit aids' symbols: on the overview ranges the major lights only, each a flare (25 mm sectors would cover the sea);
   * a minor light goes with its aid's SCAMIN (`keep`).
   */
  function drawLights(aids, P, view, ws, onScreen, overview, describe, keep) {
    for (const l of aids) {
      if (!l.major && (overview || !keep(l))) continue;
      const p = ws(l.e, l.n);
      const sectors = !overview && l.light.sectors.length;
      if (!onScreen(p, sectors ? 25 * MM : 30)) continue;
      if (sectors) sectorLight(p[0], p[1], l.light, P, view);
      else lightFlare(p[0], p[1], LIGHT_TOKEN[l.light.colour] ?? 'CHMGD', P);
      if (describe) text(l.label, p[0] + 12, p[1] + 18, P.CHBLK, { size: 10 });
    }
  }

  function resize() {
    dpr = Math.min(2, (canvas.ownerDocument.defaultView ?? globalThis).devicePixelRatio || 1);
    // A hidden chart (drawn for the 3D console's display) keeps its last size, or takes a landscape one.
    if (canvas.clientWidth === 0 || canvas.clientHeight === 0) {
      // (Its pixels still go by the screen's ratio, which a zoom or another display changes while it is hidden.)
      if (!(w > 1 && h > 1)) { w = HIDDEN_W; h = HIDDEN_H; }
    } else {
      w = canvas.clientWidth || canvas.width || 1;
      h = canvas.clientHeight || canvas.height || 1;
    }
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  }

  function setArea(a) {
    area = a;
    chart = a.chart;
    frame = a.projection;
    paths = preparePaths(chart);
    // One light record per lit aid (js/chart/lights.js), with its INT 1 label.
    litAids = chartLights(chart).map((l) => ({ ...l, label: chartLabel(l.light) }));
    // A new area (a new session's, whose wide chart's rev starts again): none of the last one's.
    wide = null; widePaths = null; wideAids = [];
  }

  function worldTransform(view) {
    const c = Math.cos(view.rot * RAD), s = Math.sin(view.rot * RAD), k = 1 / view.scale;
    const a = c * k, cc = -s * k, b = -s * k, d = -c * k;
    const tx = w / 2 - (a * view.ce + cc * view.cn), ty = h / 2 - (b * view.ce + d * view.cn);
    ctx.setTransform(a * dpr, b * dpr, cc * dpr, d * dpr, tx * dpr, ty * dpr);
  }
  const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  /* ── Symbols (screen space, px) ─────────────────────────────────────── */

  function lightFlare(x, y, token, P, angle = 135) {
    // S-52 teardrop flare offset slightly from the light's position, 135° from north unless angled.
    const s1 = Math.abs(ctx.getTransform().a / dpr - 1) < 0.05;
    const px = s1 ? Math.round(x) + 0.5 : x, py = s1 ? Math.round(y) + 0.5 : y;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((angle - 180) * RAD);
    ctx.beginPath();
    ctx.moveTo(0, 2.5);
    ctx.bezierCurveTo(-4.8, 10.2, -3.3, 17.6, 0, 18.2);
    ctx.bezierCurveTo(3.3, 17.6, 4.8, 10.2, 0, 2.5);
    ctx.closePath();
    ctx.fillStyle = P[token] ?? P.CHMGD;
    ctx.fill();
    ctx.strokeStyle = P.CHBLK;
    ctx.lineWidth = 0.85;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  /** Topmark above (x, y) in the mark's frame: the charted shape, else the IALA one. */
  function topmark(x, y, aid, P) {
    const shape = markTopmark(aid);
    if (!shape) return;
    const fill = P[COLOUR_TOKEN[topmarkColour(aid)] ?? 'CHBLK'];
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = P.CHBLK;
    ctx.lineWidth = 0.85;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Short mounting stem joining the topmark to the body crown.
    ctx.beginPath();
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x, y - 0.5);
    ctx.stroke();
    const up = (cy) => { ctx.beginPath(); ctx.moveTo(x - 3.4, cy + 2.6); ctx.lineTo(x + 3.4, cy + 2.6); ctx.lineTo(x, cy - 2.9); ctx.closePath(); ctx.fill(); ctx.stroke(); };
    const down = (cy) => { ctx.beginPath(); ctx.moveTo(x - 3.4, cy - 2.6); ctx.lineTo(x + 3.4, cy - 2.6); ctx.lineTo(x, cy + 2.9); ctx.closePath(); ctx.fill(); ctx.stroke(); };
    const ball = (cy, r = 2.45) => { ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); };
    if (shape === '2 cones up') { up(y - 9.8); up(y - 3.0); }
    else if (shape === '2 cones down') { down(y - 9.8); down(y - 3.0); }
    else if (shape === '2 cones base together') { up(y - 8.6); down(y - 3.0); }
    else if (shape === '2 cones point together') { down(y - 8.6); up(y - 3.0); }
    else if (shape === '2 spheres') { ball(y - 9.0, 2.35); ball(y - 2.8, 2.35); }
    else if (shape === 'sphere') ball(y - 3.2, 2.9);
    else if (shape === 'cylinder') { ctx.fillRect(x - 2.8, y - 6.6, 5.6, 6.2); ctx.strokeRect(x - 2.8, y - 6.6, 5.6, 6.2); }
    else if (/^cone/.test(shape)) up(y - 3.0);
    else if (shape === 'x-shape' || shape === 'cross') {
      ctx.beginPath();
      if (shape === 'cross') { ctx.moveTo(x, y - 8.2); ctx.lineTo(x, y - 0.6); ctx.moveTo(x - 3.6, y - 4.8); ctx.lineTo(x + 3.6, y - 4.8); }
      else { ctx.moveTo(x - 3.1, y - 7.1); ctx.lineTo(x + 3.1, y - 0.9); ctx.moveTo(x + 3.1, y - 7.1); ctx.lineTo(x - 3.1, y - 0.9); }
      // Dark casing keeps yellow special/emergency-wreck topmarks crisp against bright day water.
      ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 3.0; ctx.stroke();
      ctx.strokeStyle = fill; ctx.lineWidth = 1.6; ctx.stroke();
    }
    ctx.restore();
  }

  /** Body outline of a buoy shape in the leaning frame (base at 0, up is −y); returns its height. */
  function buoyOutline(shape) {
    ctx.beginPath();
    if (shape === 'can' || shape === 'barrel') { ctx.rect(-4.5, -9, 9, 9); return 9; }
    if (shape === 'conical') { ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(0, -11); ctx.closePath(); return 11; }
    if (shape === 'spherical') { ctx.moveTo(-5.5, 0); ctx.arc(0, 0, 5.5, Math.PI, 0); ctx.closePath(); return 5.5; }
    if (shape === 'spar') { ctx.rect(-1.5, -16, 3, 16); return 16; }
    if (shape === 'super-buoy') { ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.lineTo(4, -9); ctx.lineTo(-4, -9); ctx.closePath(); return 9; }
    ctx.moveTo(-3.5, 0); ctx.lineTo(3.5, 0); ctx.lineTo(1.75, -15); ctx.lineTo(-1.75, -15); ctx.closePath(); return 15;   // pillar
  }

  /** Paints the current path in the mark's colours: horizontal bands top first, or vertical stripes. */
  function paintBands(colours, pattern, H, W, P) {
    ctx.save();
    ctx.clip();
    if (pattern === 'vertical' && colours.length > 1) {
      const n = 4, step = W / n;
      for (let i = 0; i < n; i++) { ctx.fillStyle = P[COLOUR_TOKEN[colours[i % colours.length]] ?? 'CHYLW']; ctx.fillRect(-W / 2 + i * step, -H - 1, step + 0.3, H + 2); }
    } else {
      const band = H / colours.length;
      colours.forEach((c, i) => { ctx.fillStyle = P[COLOUR_TOKEN[c] ?? 'CHYLW']; ctx.fillRect(-W, -H + i * band - 0.3, W * 2, band + 0.6); });
    }
    ctx.restore();
  }

  function buoySymbol(x, y, b, P) {
    // Buoy body by shape, leaning 20°, in its colours; topmark above; waterline baseline and hollow position circle.
    const s1 = Math.abs(ctx.getTransform().a / dpr - 1) < 0.05;
    const px = s1 ? Math.round(x) + 0.5 : x, py = s1 ? Math.round(y) + 0.5 : y;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(20 * RAD);
    const shape = b.shape ?? 'pillar';
    const H = buoyOutline(shape);
    paintBands(markColours(b), markPattern(b), H, shape === 'super-buoy' ? 16 : 11, P);
    buoyOutline(shape);
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.95; ctx.lineJoin = 'round'; ctx.stroke();
    topmark(0, -H - 1.8, b, P);
    ctx.restore();
    // INT 1 waterline baseline with hollow position circle at the base.
    ctx.save();
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 1; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px - 6.5, py); ctx.lineTo(px - 2.1, py);
    ctx.moveTo(px + 2.1, py); ctx.lineTo(px + 6.5, py);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(px, py, 2.1, 0, Math.PI * 2);
    ctx.fillStyle = P.DEPDW; ctx.fill();
    ctx.lineWidth = 1.05; ctx.stroke();
    ctx.restore();
  }

  function beaconSymbol(x, y, b, P) {
    // Upright beacon: a stake for piles and stakes, a tapering tower for towers; solid base dot on baseline.
    const s1 = Math.abs(ctx.getTransform().a / dpr - 1) < 0.05;
    const px = s1 ? Math.round(x) + 0.5 : x, py = s1 ? Math.round(y) + 0.5 : y;
    ctx.save();
    ctx.translate(px, py);
    const tower = b.shape === 'tower' || b.shape === 'lattice';
    const H = tower ? 14.5 : 14, W = tower ? 6.8 : 2.8;
    const trace = () => {
      ctx.beginPath();
      if (tower) { ctx.moveTo(-3.4, 0); ctx.lineTo(3.4, 0); ctx.lineTo(1.6, -H); ctx.lineTo(-1.6, -H); ctx.closePath(); }
      else ctx.rect(-1.4, -H, 2.8, H);
    };
    trace();
    paintBands(markColours(b), markPattern(b), H, W, P);
    trace();
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.95; ctx.lineJoin = 'round'; ctx.stroke();
    if (b.shape === 'lattice') {
      ctx.beginPath();
      ctx.moveTo(-2.7, -3); ctx.lineTo(2.1, -9); ctx.moveTo(2.7, -3); ctx.lineTo(-2.1, -9);
      ctx.lineWidth = 0.65; ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 1.65, 0, Math.PI * 2); ctx.fillStyle = P.CHBLK; ctx.fill();
    topmark(0, -H - 1.8, b, P);
    ctx.restore();
  }

  /**
   * Sector light: the two sector limits as dashed legs and the sector as a
   * coloured arc around the light (S-52 style). Sector bearings are from
   * seaward, so the lit side of the light faces the reverse direction.
   */
  function sectorLight(x, y, light, P, view, k = 1) {
    const s1 = Math.abs(ctx.getTransform().a / dpr - 1) < 0.05;
    const px = s1 ? Math.round(x) + 0.5 : x, py = s1 ? Math.round(y) + 0.5 : y;
    const leg = 25 * MM * k, arcR = 20 * MM * k, clearR = 3.2 * k;
    const canvasAngle = (bearingFromLight) => (bearingFromLight - view.rot - 90) * RAD;
    ctx.save();
    // Deduplicate shared sector limit bearings so dashed legs do not double-stamp.
    const legAngles = [];
    const addLeg = (a) => {
      const norm = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (!legAngles.some((u) => Math.abs(u - norm) < 1e-3 || Math.abs(Math.abs(u - norm) - Math.PI * 2) < 1e-3)) legAngles.push(norm);
    };
    const arcs = light.sectors.map((s) => {
      const a0 = canvasAngle(s.from + 180);
      let a1 = canvasAngle(s.to + 180);
      if (a1 <= a0) a1 += Math.PI * 2;
      addLeg(a0); addLeg(a1);
      return { a0, a1, colour: s.colour };
    });
    ctx.setLineDash([4, 3]); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.85; ctx.lineCap = 'butt';
    ctx.beginPath();
    for (const a of legAngles) {
      ctx.moveTo(px + Math.cos(a) * clearR, py + Math.sin(a) * clearR);
      ctx.lineTo(px + Math.cos(a) * leg, py + Math.sin(a) * leg);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (const { a0, a1, colour } of arcs) {
      ctx.beginPath(); ctx.arc(px, py, arcR, a0, a1); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 4.2; ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, arcR, a0, a1); ctx.strokeStyle = P[LIGHT_TOKEN[colour] ?? 'CHMGD']; ctx.lineWidth = 2.6; ctx.stroke();
    }
    // Crisp radial separator ticks on the arc at sector transitions.
    if (legAngles.length > 1) {
      ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const a of legAngles) {
        ctx.moveTo(px + Math.cos(a) * (arcR - 2.6), py + Math.sin(a) * (arcR - 2.6));
        ctx.lineTo(px + Math.cos(a) * (arcR + 2.6), py + Math.sin(a) * (arcR + 2.6));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function wreckSymbol(x, y, P) {
    // Dangerous wreck: hull line with three masts inside a dotted danger ring.
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y);
    for (const dx of [-4, 0, 4]) { ctx.moveTo(x + dx, y - 4); ctx.lineTo(x + dx, y + 4); }
    ctx.stroke();
    ctx.setLineDash([1.5, 2.5]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(x, y, 13, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }

  function anchorSymbol(x, y, P, size = 1) {
    ctx.strokeStyle = P.CHMGF; ctx.lineWidth = 1.4;
    const s = 6 * size;
    ctx.beginPath();
    ctx.arc(x, y - s * 1.25, s * 0.28, 0, Math.PI * 2);
    ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
    ctx.moveTo(x - s * 0.6, y - s * 0.55); ctx.lineTo(x + s * 0.6, y - s * 0.55);
    ctx.moveTo(x - s, y + s * 0.2); ctx.quadraticCurveTo(x - s * 0.8, y + s * 1.05, x, y + s);
    ctx.quadraticCurveTo(x + s * 0.8, y + s * 1.05, x + s, y + s * 0.2);
    ctx.stroke();
  }

  function landmarkSymbol(x, y, P) {
    ctx.strokeStyle = P.LANDF; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.moveTo(x, y - 3.5); ctx.lineTo(x, y - 14); ctx.stroke();
  }

  /**
   * A traffic lane's direction (INT 1 M10, S-52 TSSLPT51): an established direction is a solid
   * outline, not the dashed one of a recommended direction (M11). 34 px long, a fixed size on screen.
   */
  function laneArrow(x, y, angleDeg, P) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * RAD);
    const s = 8 / 7;
    ctx.beginPath();
    ctx.moveTo(0, -16 * s); ctx.lineTo(7 * s, -3 * s); ctx.lineTo(2.6 * s, -3 * s); ctx.lineTo(2.6 * s, 14 * s);
    ctx.lineTo(-2.6 * s, 14 * s); ctx.lineTo(-2.6 * s, -3 * s); ctx.lineTo(-7 * s, -3 * s); ctx.closePath();
    ctx.globalAlpha = 0.35; ctx.fillStyle = P.TRFCF; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = P.TRFCD; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineJoin = 'miter';
    ctx.restore();
  }

  // INT 1 M27. The lane already has direction arrows. Put the DW arrows to
  // their starboard side, clear of the monitored track and its waypoints.
  function deepWaterRoute(dw, ws, view, P) {
    ctx.save();
    ctx.strokeStyle = P.TRFCD; ctx.fillStyle = P.TRFCD; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < dw.limits.length; i += 2) {
      const [x, y] = ws(dw.limits[i], dw.limits[i + 1]);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath(); ctx.setLineDash([10, 4, 2, 4]); ctx.stroke(); ctx.setLineDash([]);
    const line = dw.line, spacing = 220 * view.scale;
    let next = Math.min(2200, spacing / 2);
    for (let i = 2; i < line.length; i += 2) {
      const e = line[i - 2], n = line[i - 1], de = line[i] - e, dn = line[i + 1] - n;
      const len = Math.hypot(de, dn);
      for (; next < len; next += spacing) {
        const off = Math.min(650, view.scale * 34);
        const [x, y] = ws(e + (next * de + off * dn) / len, n + (next * dn - off * de) / len);
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(de, dn) - view.rot * RAD);
        ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -19); ctx.moveTo(-6, -9); ctx.lineTo(0, -19); ctx.lineTo(6, -9); ctx.stroke();
        text('DW', 0, 18, P.TRFCD, { size: 14, weight: 'bold', align: 'center' });
        ctx.restore();
      }
      next -= len;
    }
    ctx.restore();
  }

  function text(str, x, y, colour, { size = 11, align = 'left', base = 'alphabetic', weight = '' } = {}) {
    ctx.font = `${weight} ${size}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    ctx.fillStyle = colour;
    ctx.textAlign = align;
    ctx.textBaseline = base;
    ctx.fillText(str, x, y);
  }

  /* ── Draw ──────────────────────────────────────────────────────────── */

  /**
   * @param {object} st { settings, view, own?, track?, targets?, vrm?, ebl?, cursor?, vectorMin? }
   */
  function draw(st) {
    resize();
    if (!chart) return;
    if (chart.rev !== paths.rev) {
      paths = preparePaths(chart);
      litAids = chartLights(chart).map((l) => ({ ...l, label: chartLabel(l.light) }));
    }
    const S = st.settings, view = st.view;
    const P = paletteFor(S);
    // A layer by its display category and its class's SCAMIN; a point object also by its own (`at`).
    const ratio = scaleRatio(view.scale);
    const at = (layer, o) => scaminVisible(layer, ratio, S, o?.scamin);
    const cat = (layer) => layerVisible(layer, S), show = (layer) => cat(layer) && at(layer);
    const ws = (e, n) => worldToScreen(view, w, h, e, n);
    const onScreen = ([x, y], m = 30) => x > -m && y > -m && x < w + m && y < h + m;
    const px = (v) => v * view.scale;   // CSS px → world units under the world transform

    screen();
    ctx.fillStyle = P.NODTA;
    ctx.fillRect(0, 0, w, h);

    worldTransform(view);
    // The overview ranges of a whole sea: its coarse chart beyond the window, under the window's own.
    // As far from the frame's origin as the view's farthest corner (panned, or ahead of her head-up).
    wide = area.scenario?.rebases && area.wideChart ? area.wideChart(Math.hypot(view.ce, view.cn) + Math.hypot(w, h) * 0.5 * view.scale) : null;
    if (wide) {
      if (widePaths?.rev !== wide.rev) {
        widePaths = preparePaths(wide);
        wideAids = chartLights(wide).map((l) => ({ ...l, label: chartLabel(l.light) }));
      }
      const B = wide.bounds;
      ctx.save();
      ctx.beginPath();
      ctx.rect(B.e0, B.n0, B.e1 - B.e0, B.n1 - B.n0);
      ctx.clip();
      drawAreas(widePaths, B, P, S, view, show);
      ctx.restore();
    }
    // The window's chart: in its box, or over the wide chart (which holds it) with no box of its own.
    const b = wide ? wideBox(view) : boxOf(view);
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.e0, b.n0, b.e1 - b.e0, b.n1 - b.n0);
    ctx.clip();
    drawAreas(paths, wide ? null : b, P, S, view, show);
    if (paths.berths.length) drawDredged(paths, P, S, view, show);
    // Traffic separation (Base). The separation line is S-52's 4 units wide (1.3 mm, 5 px), over a
    // thin dark core so it holds on the pale water; the zone gets a thin edge; the boundary a bolder dash.
    if (show('tss')) {
      ctx.globalAlpha = 0.45; ctx.fillStyle = P.TRFCF; ctx.fill(paths.tssZones, 'evenodd'); ctx.globalAlpha = 1;
      ctx.strokeStyle = P.TRFCD; ctx.lineWidth = px(1); ctx.stroke(paths.tssZones);
      ctx.strokeStyle = P.TRFCF; ctx.lineWidth = px(5); ctx.stroke(paths.tssLines);
      ctx.strokeStyle = P.TRFCD; ctx.lineWidth = px(1.2); ctx.stroke(paths.tssLines);
      ctx.strokeStyle = P.TRFCD; ctx.lineWidth = px(2); ctx.setLineDash([px(10), px(6)]); ctx.stroke(paths.tssBoundaries); ctx.setLineDash([]);
    }
    if (show('anchorages')) {
      ctx.strokeStyle = P.CHMGF; ctx.lineWidth = px(1.3); ctx.setLineDash([px(9), px(4)]); ctx.stroke(paths.anchorages); ctx.setLineDash([]);
    }
    // Caution areas (S-52 CTNARE): a dashed magenta boundary.
    if (show('cautions')) {
      ctx.strokeStyle = P.CHMGD; ctx.lineWidth = px(1.3); ctx.setLineDash([px(10), px(3), px(2), px(3)]); ctx.stroke(paths.cautions); ctx.setLineDash([]);
    }
    // Limits of fairways and dredged channels, inshore traffic zones (Standard).
    if (show('routeing')) {
      ctx.lineWidth = px(1.2);
      ctx.strokeStyle = P.CHGRD; ctx.setLineDash([px(10), px(5)]); ctx.stroke(paths.fairways);
      ctx.setLineDash([px(2), px(3)]); ctx.stroke(paths.dredged);
      ctx.strokeStyle = P.TRFCD; ctx.setLineDash([px(8), px(5)]); ctx.stroke(paths.itz);
      ctx.setLineDash([]);
    }
    // Restricted areas and marine farms: a magenta boundary with ticks inward read as a short dash here.
    if (show('restricted')) {
      ctx.strokeStyle = P.CHMGD; ctx.lineWidth = px(1.3); ctx.setLineDash([px(6), px(3)]);
      ctx.stroke(paths.restricted); ctx.stroke(paths.farms); ctx.setLineDash([]);
    }
    // Submarine cables (a magenta dash-dot), pipelines (a long magenta dash) and cable areas (Other).
    if (show('cables')) {
      ctx.strokeStyle = P.CHMGD; ctx.lineWidth = px(1.2);
      ctx.setLineDash([px(7), px(2), px(1.5), px(2)]); ctx.stroke(paths.cables);
      ctx.setLineDash([px(12), px(4)]); ctx.stroke(paths.pipelines);
      ctx.setLineDash([px(10), px(3), px(1.5), px(3)]); ctx.stroke(paths.cableAreas);
      ctx.setLineDash([]);
    }
    if (show('bridges')) {
      ctx.strokeStyle = P.CHGRD; ctx.lineWidth = px(4); ctx.lineCap = 'round'; ctx.stroke(paths.bridges); ctx.lineCap = 'butt';
      // Suspension towers in the water: their foundations, filled like land and outlined as an obstruction.
      if (paths.towers) { ctx.fillStyle = P.LANDA; ctx.fill(paths.towers); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = px(1.2); ctx.stroke(paths.towers); }
    }
    ctx.restore();

    /* Screen-space layers. */
    screen();
    if (st.radar?.canvas) {
      // Radar overlay: the PPI picture, own-ship centred, turned from its display-up to the chart's.
      const r = st.radar, half = r.canvas.width / 2;
      const [ox, oy] = ws(r.e, r.n);
      const k = r.rangeM / half / view.scale;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate((r.up - view.rot) * RAD);
      ctx.scale(k, k);
      ctx.globalAlpha = 0.9;
      ctx.drawImage(r.canvas, -half, -half);
      ctx.restore();
    }
    const tss = chart.tss ?? {};
    if (show('tss')) {
      const spacing = 260 * view.scale;
      const lanes = tss.lanes ?? [];
      for (let li = 0; li < lanes.length; li++) {
        const L = lanes[li].line;
        let acc = spacing / 2;
        for (let i = 2; i < L.length; i += 2) {
          const ae = L[i - 2], an = L[i - 1], be = L[i], bn = L[i + 1];
          const seg = Math.hypot(be - ae, bn - an);
          while (acc < seg) {
            const t = acc / seg, p = ws(ae + (be - ae) * t, an + (bn - an) * t);
            if (onScreen(p)) laneArrow(p[0], p[1], Math.atan2(be - ae, bn - an) / RAD - view.rot, P);
            acc += spacing;
          }
          acc -= seg;
        }
      }
    }
    if (tss.deepWater && show('tss')) deepWaterRoute(tss.deepWater, ws, view, P);
    if (cat('anchorages')) {
      for (const a of chart.anchorages ?? []) {
        if (!at('anchorages', a)) continue;
        const r = a.ring; let se = 0, sn = 0;
        for (let i = 0; i < r.length; i += 2) { se += r[i]; sn += r[i + 1]; }
        const p = ws(se / (r.length / 2), sn / (r.length / 2));
        if (onScreen(p)) anchorSymbol(p[0], p[1], P, 1.3);
      }
    }
    // A caution area's '!' at its centre, and its name when the chart is close enough to read it.
    if (cat('cautions')) {
      for (const c of chart.cautions ?? []) {
        if (!at('cautions', c)) continue;
        const r = c.ring; let se = 0, sn = 0;
        for (let i = 0; i < r.length; i += 2) { se += r[i]; sn += r[i + 1]; }
        const p = ws(se / (r.length / 2), sn / (r.length / 2));
        if (!onScreen(p)) continue;
        text('!', p[0], p[1], P.CHMGD, { size: 15, align: 'center', base: 'middle', weight: 'bold' });
        if (view.scale < 60) text(c.name, p[0], p[1] + 14, P.CHMGD, { size: 10, align: 'center', base: 'top' });
      }
    }
    const objects = chart.objects;
    if (objects && cat('restricted') && view.scale < 60) {
      for (const a of objects.restricted ?? []) {
        if (!at('restricted', a)) continue;
        const r = a.ring; let se = 0, sn = 0;
        for (let i = 0; i < r.length; i += 2) { se += r[i]; sn += r[i + 1]; }
        const p = ws(se / (r.length / 2), sn / (r.length / 2));
        if (onScreen(p)) text(a.name ?? 'Restricted area', p[0], p[1], P.CHMGD, { size: 10, align: 'center', base: 'middle' });
      }
    }
    // Pilot boarding places: a magenta circle round a P.
    if (objects && cat('pilots')) {
      for (const o of objects.pilots ?? []) {
        const p = ws(o.e, o.n);
        if (!onScreen(p) || !at('pilots', o)) continue;
        ctx.strokeStyle = P.CHMGD; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(p[0], p[1], 8, 0, Math.PI * 2); ctx.stroke();
        text('P', p[0], p[1] + 0.5, P.CHMGD, { size: 10, align: 'center', base: 'middle', weight: 'bold' });
        if (view.scale < 40 && o.name) text(o.name, p[0] + 11, p[1] + 4, P.CHMGD, { size: 10 });
      }
    }
    // Obstructions: a dotted danger line round the spot, its depth inside where it is charted.
    if (objects && cat('obstructions')) {
      for (const o of objects.obstructions ?? []) {
        const p = ws(o.e, o.n);
        if (!onScreen(p) || !at('obstructions', o)) continue;
        ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 1.2; ctx.setLineDash([1.5, 2.5]);
        ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        text(o.depth != null ? String(Math.round(o.depth)) : 'Obstn', p[0], p[1], P.CHBLK, { size: o.depth != null ? 10 : 8, align: 'center', base: 'middle' });
      }
    }
    if (show('berths') && paths.berths.length) drawBerths(paths, P, ws, onScreen, view);
    if (show('bridges') && view.scale < 40) {
      for (const br of chart.bridges ?? []) {
        const L = br.line, m = Math.floor(L.length / 4) * 2;
        const p = ws(L[m], L[m + 1]);
        if (onScreen(p)) text(br.opening ? 'opening bridge' : `vert clr ${br.clearance} m`, p[0] + 8, p[1] - 6, P.CHBLK, { size: 10 });
      }
    }
    // Soundings (Other / ALL): thinned by scale.
    if (show('soundings')) {
      const need = [300, 600, 1200, 2400].find((sp) => sp >= view.scale * 55) ?? Infinity;
      if (need !== Infinity) {
        // Culled by the world's bounds first (a circle round the view's centre holding the screen): only those
        // near enough projected.
        const R = (Math.hypot(w, h) * 0.5 + 10) * view.scale;
        for (const s of paths.soundings) {
          if (s[3] < need || Math.abs(s[0] - view.ce) > R || Math.abs(s[1] - view.cn) > R) continue;
          const p = ws(s[0], s[1]);
          if (!onScreen(p, 10)) continue;
          const { whole, tenth } = soundingParts(s[2]);
          const col = P[soundingToken(s[2], S)];
          text(whole, p[0], p[1] + 4, col, { size: 11, align: tenth ? 'right' : 'center' });
          if (tenth) text(tenth, p[0] + 0.5, p[1] + 7, col, { size: 8 });
        }
      }
    }
    if (show('dangers')) {
      for (const wk of chart.wrecks ?? []) { const p = ws(wk.e, wk.n); if (onScreen(p)) wreckSymbol(p[0], p[1], P); }
    }
    if (cat('aids')) {
      for (const bc of chart.beacons ?? []) { const p = ws(bc.e, bc.n); if (onScreen(p) && at('aids', bc)) beaconSymbol(p[0], p[1], bc, P); }
      for (const bu of chart.buoys ?? []) { const p = ws(bu.e, bu.n); if (onScreen(p) && at('aids', bu)) buoySymbol(p[0], p[1], bu, P); }
      for (const lm of chart.landmarks ?? []) { const p = ws(lm.e, lm.n); if (onScreen(p) && at('aids', lm)) landmarkSymbol(p[0], p[1], P); }
    }
    const rangeNm = viewRangeNm(view, w, h);
    if (show('lights') && rangeNm <= NO_LIGHTS_NM + 1e-6) {
      const describe = show('lightDescriptions') && view.scale < 25;
      const overview = rangeNm > OVERVIEW_NM + 1e-6;
      const keep = (l) => at('aids', l);
      if (wide) drawLights(wideAids, P, view, ws, onScreen, overview, describe, keep);
      drawLights(litAids, P, view, ws, onScreen, overview, describe, keep);
    }
    if (show('names') && view.scale < 30) {
      for (const l of chart.lights ?? []) {
        if (!l.major || !l.name) continue;
        const p = ws(l.e, l.n);
        if (onScreen(p)) text(l.name, p[0] + 12, p[1] + 6, P.CHBLK, { size: 10, weight: 'italic' });
      }
    }
    if (S.graticule) drawGraticule(P, ws);

    // Mariner's objects under the route; route, targets, own ship, track and tools.
    if (st.objects?.length || st.objDraft) drawObjects(st.objects ?? [], st.objDraft, P, ws, view);
    if (st.sar?.lkp) drawSar(st.sar, P, ws, view);
    if (st.cyclone) drawCyclone(ctx, st.cyclone, P, view, w, h);
    if (st.sar?.assigned) drawAssigned(st.sar.assigned, P, ws);
    if (st.route) drawRoute(st.route, P, ws, view);
    if (st.track?.length && st.pastTrack !== false) drawTrack(st.track, P, ws, st.time);
    if (st.targets) {
      // AIS and tracked radar targets with true vectors (target-symbols.js).
      const opts = { toScreen: ws, up: view.rot, pxPerM: 1 / view.scale, vectorMin: st.vectorMin ?? 6, colours: { normal: P.ARPAT, danger: P.DNGHL } };
      for (const t of st.targets) {
        const p = ws(t.e, t.n);
        if (p[0] < -60 || p[1] < -60 || p[0] > w + 60 || p[1] > h + 60) continue;
        drawTargetSymbol(ctx, t, { ...opts, selected: t.id === st.selected, blink: st.blink?.has(t.id), label: t.kind === 'tt' });
      }
    }
    if (st.mob) drawMobMark(st.mob, st.own, P, ws);
    if (st.celestial) drawCelestial(st.celestial, P, ws);
    if (st.coastal) drawCelestial(st.coastal, P, ws);
    if (st.anchor) drawAnchor(st.anchor, P, ws);
    if (st.own) drawOwnShip(st.own, P, ws, view, st.vectorMin ?? 6);
    if (st.own && st.vrm?.on) {
      const c = ws(st.own.e, st.own.n);
      ctx.strokeStyle = P.CURSR; ctx.lineWidth = 1.2; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.arc(c[0], c[1], st.vrm.range / view.scale, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (st.own && st.ebl?.on) {
      const c = ws(st.own.e, st.own.n);
      const a = (st.ebl.bearing - view.rot) * RAD, L = Math.hypot(w, h);
      ctx.strokeStyle = P.CURSR; ctx.lineWidth = 1.2; ctx.setLineDash([10, 4, 2, 4]);
      ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(c[0] + Math.sin(a) * L, c[1] - Math.cos(a) * L); ctx.stroke(); ctx.setLineDash([]);
    }
    drawScaleBar(P, view);
    drawNorthArrow(P, view);
    if (st.cursor) {
      const [x, y] = st.cursor;
      ctx.strokeStyle = P.CURSR; ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 4, y + dy * 4); ctx.lineTo(x + dx * 16, y + dy * 16); }
      ctx.stroke();
    }
  }

  function drawGraticule(P, ws) {
    const proj = frame, view = lastView, box = wide ? wideBox(view) : boxOf(view);
    const mPerMin = NM;
    const step = GRATICULE_MIN.find((m) => (m * mPerMin) / view.scale > 110) ?? 600;   // minutes
    const [la0, lo0] = proj.toLatLon(box.e0, box.n0), [la1, lo1] = proj.toLatLon(box.e1, box.n1);
    ctx.strokeStyle = P.UINFF; ctx.lineWidth = 0.6; ctx.setLineDash([2, 4]);
    ctx.beginPath();
    for (let m = Math.ceil(la0 * 60 / step) * step; m <= la1 * 60; m += step) {
      const a = ws(...proj.toEN(m / 60, lo0)), b = ws(...proj.toEN(m / 60, lo1));
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    for (let m = Math.ceil(lo0 * 60 / step) * step; m <= lo1 * 60; m += step) {
      const a = ws(...proj.toEN(la0, m / 60)), b = ws(...proj.toEN(la1, m / 60));
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke(); ctx.setLineDash([]);
  }

  const ROUTE_DASH_XTD = [4, 4];
  const ROUTE_DASH_PLAN = [9, 5];
  const ROUTE_DASH_NEXT = [8, 4];
  const ROUTE_DASH_TANGENT = [2, 3];
  const ROUTE_DASH_NONE = [];
  const routeLabelBoxes = new Float32Array(256); // up to 64 labels: [x0, y0, x1, y1]
  let routeLabelCount = 0;

  /** Draws a route label if it fits on screen and does not collide with an earlier label. */
  function routeTryLabel(str, x, y, align, base, size, bold, colour, halo) {
    const bw = str.length * size * 0.62;
    const bh = size * 1.15;
    const x0 = align === 'center' ? x - bw * 0.5 : align === 'right' ? x - bw : x;
    const y0 = base === 'middle' ? y - bh * 0.5 : base === 'bottom' ? y - bh : y;
    const x1 = x0 + bw, y1 = y0 + bh;
    if (x1 < 2 || x0 > w - 2 || y1 < 2 || y0 > h - 2) return false;
    const px0 = x0 - 3, py0 = y0 - 2, px1 = x1 + 3, py1 = y1 + 2;
    for (let k = 0; k < routeLabelCount; k++) {
      const o = k * 4;
      if (px0 < routeLabelBoxes[o + 2] && px1 > routeLabelBoxes[o] && py0 < routeLabelBoxes[o + 3] && py1 > routeLabelBoxes[o + 1]) return false;
    }
    if (routeLabelCount < 64) {
      const o = routeLabelCount * 4;
      routeLabelBoxes[o] = px0; routeLabelBoxes[o + 1] = py0; routeLabelBoxes[o + 2] = px1; routeLabelBoxes[o + 3] = py1;
      routeLabelCount++;
    }
    ctx.font = `${bold ? '700' : '600'} ${size}px "Arial Narrow", Arial, Helvetica, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = base;
    ctx.strokeStyle = halo;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(str, x, y);
    return true;
  }

  /** Draws a single waypoint label offset to the convex exterior of its legs. */
  function routeWpLabel(i, bold, waypoints, legs, editing, selected, selCol, colour, halo, ce, cn, cRot, sRot, invS, hw, hh) {
    const wp = waypoints[i];
    const x = hw + ((wp.e - ce) * cRot - (wp.n - cn) * sRot) * invS;
    const y = hh - ((wp.e - ce) * sRot + (wp.n - cn) * cRot) * invS;
    if (x < -40 || x > w + 40 || y < -40 || y > h + 40) return;
    let ox = 1, oy = -0.6;
    const hasIn = i > 0 && i - 1 < legs.length;
    const hasOut = i < legs.length;
    if (hasIn && hasOut) {
      const L0 = legs[i - 1], L1 = legs[i];
      const inDx = L0.ue * cRot - L0.un * sRot, inDy = -(L0.ue * sRot + L0.un * cRot);
      const outDx = L1.ue * cRot - L1.un * sRot, outDy = -(L1.ue * sRot + L1.un * cRot);
      // Point toward the convex exterior of the turn so the label clears both legs and arc.
      ox = inDx - outDx; oy = inDy - outDy;
      if (Math.hypot(ox, oy) < 0.28) { ox = -outDy; oy = outDx; }
    } else if (hasOut) {
      const L1 = legs[i];
      const outDx = L1.ue * cRot - L1.un * sRot, outDy = -(L1.ue * sRot + L1.un * cRot);
      ox = -outDy; oy = outDx;
    } else if (hasIn) {
      const L0 = legs[i - 1];
      const inDx = L0.ue * cRot - L0.un * sRot, inDy = -(L0.ue * sRot + L0.un * cRot);
      ox = -inDy; oy = inDx;
    }
    const ol = Math.hypot(ox, oy) || 1;
    ox /= ol; oy /= ol;
    const dist = bold ? 14 : 11;
    const align = ox > 0.28 ? 'left' : ox < -0.28 ? 'right' : 'center';
    const base = oy > 0.28 ? 'top' : oy < -0.28 ? 'bottom' : 'middle';
    const col = editing && i === selected ? selCol : colour;
    routeTryLabel(wp.name, x + ox * dist, y + oy * dist, align, base, bold ? 11 : 10, bold, col, halo);
  }

  /** Mid-leg directional arrowhead along screen unit vector (dx, dy). */
  function routeArrow(mx, my, dx, dy, mode, size) {
    const px = -dy, py = dx;
    const tipX = mx + dx * size * 0.62, tipY = my + dy * size * 0.62;
    const backX = mx - dx * size * 0.52, backY = my - dy * size * 0.52;
    const hw = size * 0.48;
    ctx.beginPath();
    if (mode === 2) {
      // Filled dart for the active monitored leg.
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(backX + px * hw, backY + py * hw);
      ctx.lineTo(mx - dx * size * 0.22, my - dy * size * 0.22);
      ctx.lineTo(backX - px * hw, backY - py * hw);
      ctx.closePath();
      ctx.fill();
    } else if (mode === 1) {
      // S-52 double open chevron for upcoming monitored legs.
      ctx.moveTo(backX + px * hw, backY + py * hw);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(backX - px * hw, backY - py * hw);
      const off = size * 0.44;
      ctx.moveTo(backX - dx * off + px * hw * 0.88, backY - dy * off + py * hw * 0.88);
      ctx.lineTo(tipX - dx * off, tipY - dy * off);
      ctx.lineTo(backX - dx * off - px * hw * 0.88, backY - dy * off - py * hw * 0.88);
      ctx.stroke();
    } else {
      // Single open chevron for planned / editing legs.
      ctx.moveTo(backX + px * hw, backY + py * hw);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(backX - px * hw, backY - py * hw);
      ctx.stroke();
    }
  }

  /**
   * Planned & monitored route (S-52 / IEC 62288 style): distinct planned
   * (APLRT dashed) vs monitored (PLRTE solid active leg, dashed upcoming),
   * faint active-leg XTD corridor fill, dashed XTD boundaries, true circular
   * turn arcs with radius guides, mid-leg direction arrows, wheel-over lines
   * with an active-leg time-to-WOP tick, editing drag handles, non-overlapping
   * collision-culled labels, and route-check finding markers.
   * @param {{route:object, samples:object[], active?:number, selected?:number, editing?:boolean, checks?:object[]}} r
   */
  function drawRoute(r, P, ws, view) {
    void ws;
    const { route, samples } = r;
    const waypoints = route.waypoints;
    const legs = route.legs;
    const turns = route.turns;
    const elements = route.elements;
    const monitored = !r.editing && r.active >= 0;
    const activeLeg = monitored && r.active > 0 ? r.active - 1 : -1;
    const colour = monitored ? (P.PLRTE ?? '#dc4025') : (P.APLRT ?? P.PLRTE ?? '#eb7d36');
    const halo = P.DEPDW;
    const ce = view.ce, cn = view.cn, invS = 1 / view.scale;
    const cRot = Math.cos(view.rot * RAD), sRot = Math.sin(view.rot * RAD);
    const hw = w * 0.5, hh = h * 0.5;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';

    // 1. Very faint XTD corridor fill on the leg own ship is currently on.
    if (monitored && activeLeg >= 0 && elements) {
      ctx.fillStyle = colour;
      ctx.globalAlpha = 0.085;
      for (let k = 0; k < elements.length; k++) {
        const el = elements[k];
        if (el.leg !== activeLeg) continue;
        if (el.type === 'leg') {
          const nx = el.un * el.xtdM, ny = -el.ue * el.xtdM;
          const e0 = el.a.e - nx, n0 = el.a.n - ny;
          const e1 = el.b.e - nx, n1 = el.b.n - ny;
          const e2 = el.b.e + nx, n2 = el.b.n + ny;
          const e3 = el.a.e + nx, n3 = el.a.n + ny;
          ctx.beginPath();
          ctx.moveTo(hw + ((e0 - ce) * cRot - (n0 - cn) * sRot) * invS, hh - ((e0 - ce) * sRot + (n0 - cn) * cRot) * invS);
          ctx.lineTo(hw + ((e1 - ce) * cRot - (n1 - cn) * sRot) * invS, hh - ((e1 - ce) * sRot + (n1 - cn) * cRot) * invS);
          ctx.lineTo(hw + ((e2 - ce) * cRot - (n2 - cn) * sRot) * invS, hh - ((e2 - ce) * sRot + (n2 - cn) * cRot) * invS);
          ctx.lineTo(hw + ((e3 - ce) * cRot - (n3 - cn) * sRot) * invS, hh - ((e3 - ce) * sRot + (n3 - cn) * cRot) * invS);
          ctx.closePath();
          ctx.fill();
        } else if (el.type === 'arc' && el.turn.r > 0) {
          const t = el.turn;
          const cx = hw + ((t.centre.e - ce) * cRot - (t.centre.n - cn) * sRot) * invS;
          const cy = hh - ((t.centre.e - ce) * sRot + (t.centre.n - cn) * cRot) * invS;
          const sx0 = hw + ((t.start.e - ce) * cRot - (t.start.n - cn) * sRot) * invS;
          const sy0 = hh - ((t.start.e - ce) * sRot + (t.start.n - cn) * cRot) * invS;
          const sx1 = hw + ((t.end.e - ce) * cRot - (t.end.n - cn) * sRot) * invS;
          const sy1 = hh - ((t.end.e - ce) * sRot + (t.end.n - cn) * cRot) * invS;
          const a0 = Math.atan2(sy0 - cy, sx0 - cx);
          const a1 = Math.atan2(sy1 - cy, sx1 - cx);
          const rOut = (t.r + el.xtdM) * invS;
          const rIn = Math.max(0, t.r - el.xtdM) * invS;
          const ccw = t.dir < 0;
          ctx.beginPath();
          ctx.arc(cx, cy, rOut, a0, a1, ccw);
          ctx.arc(cx, cy, rIn, a1, a0, !ccw);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 2. XTD corridor boundary lines (thin dashed along port & starboard limits).
    if (samples.length > 1) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 0.85;
      ctx.setLineDash(ROUTE_DASH_XTD);
      ctx.globalAlpha = monitored ? 0.65 : 0.55;
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        for (let i = 0; i < samples.length; i++) {
          const p = samples[i];
          const c = p.c * RAD, o = side * p.xtd;
          const pe = p.e + Math.cos(c) * o, pn = p.n - Math.sin(c) * o;
          const x = hw + ((pe - ce) * cRot - (pn - cn) * sRot) * invS;
          const y = hh - ((pe - ce) * sRot + (pn - cn) * cRot) * invS;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
      // Subtle corridor end-caps at start and end of route.
      ctx.beginPath();
      for (let end = 0; end < 2; end++) {
        const p = samples[end === 0 ? 0 : samples.length - 1];
        const c = p.c * RAD, ox = Math.cos(c) * p.xtd, oy = -Math.sin(c) * p.xtd;
        const e0 = p.e - ox, n0 = p.n - oy, e1 = p.e + ox, n1 = p.n + oy;
        ctx.moveTo(hw + ((e0 - ce) * cRot - (n0 - cn) * sRot) * invS, hh - ((e0 - ce) * sRot + (n0 - cn) * cRot) * invS);
        ctx.lineTo(hw + ((e1 - ce) * cRot - (n1 - cn) * sRot) * invS, hh - ((e1 - ce) * sRot + (n1 - cn) * cRot) * invS);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.setLineDash(ROUTE_DASH_NONE);
    }

    // 3. Turn tangent construction lines (WOP -> WP -> arc end) and radius guides.
    ctx.strokeStyle = colour;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (!(t.r > 0)) continue;
      const wp = waypoints[t.at];
      const wx = hw + ((wp.e - ce) * cRot - (wp.n - cn) * sRot) * invS;
      const wy = hh - ((wp.e - ce) * sRot + (wp.n - cn) * cRot) * invS;
      const sx0 = hw + ((t.start.e - ce) * cRot - (t.start.n - cn) * sRot) * invS;
      const sy0 = hh - ((t.start.e - ce) * sRot + (t.start.n - cn) * cRot) * invS;
      const sx1 = hw + ((t.end.e - ce) * cRot - (t.end.n - cn) * sRot) * invS;
      const sy1 = hh - ((t.end.e - ce) * sRot + (t.end.n - cn) * cRot) * invS;
      const radPx = t.r * invS;
      const woPx = t.wo * invS;
      if (woPx > 7) {
        ctx.lineWidth = 0.8;
        ctx.globalAlpha = 0.36;
        ctx.setLineDash(ROUTE_DASH_TANGENT);
        ctx.beginPath();
        ctx.moveTo(sx0, sy0); ctx.lineTo(wx, wy); ctx.lineTo(sx1, sy1);
        ctx.stroke();
      }
      if (radPx >= 18) {
        const cx = hw + ((t.centre.e - ce) * cRot - (t.centre.n - cn) * sRot) * invS;
        const cy = hh - ((t.centre.e - ce) * sRot + (t.centre.n - cn) * cRot) * invS;
        if (cx > -radPx - 20 && cx < w + radPx + 20 && cy > -radPx - 20 && cy < h + radPx + 20) {
          ctx.globalAlpha = 0.42;
          ctx.lineWidth = 0.9;
          ctx.setLineDash(ROUTE_DASH_NONE);
          ctx.beginPath();
          ctx.moveTo(cx - 3.5, cy); ctx.lineTo(cx + 3.5, cy);
          ctx.moveTo(cx, cy - 3.5); ctx.lineTo(cx, cy + 3.5);
          ctx.stroke();
          if (radPx >= 24) {
            const a0 = Math.atan2(sy0 - cy, sx0 - cx);
            const midAngle = a0 + t.dir * Math.abs(t.delta) * RAD * 0.5;
            const amx = cx + Math.cos(midAngle) * radPx;
            const amy = cy + Math.sin(midAngle) * radPx;
            ctx.globalAlpha = 0.32;
            ctx.setLineDash(ROUTE_DASH_TANGENT);
            ctx.beginPath();
            ctx.moveTo(cx, cy); ctx.lineTo(amx, amy);
            ctx.stroke();
          }
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash(ROUTE_DASH_NONE);

    // 4. Route track: straight legs joined by exact circular turn arcs.
    if (elements && elements.length) {
      ctx.strokeStyle = colour;
      for (let k = 0; k < elements.length; k++) {
        const el = elements[k];
        const isActiveEl = monitored && el.leg === activeLeg;
        const isPassedEl = monitored && activeLeg >= 0 && el.leg < activeLeg;
        if (!monitored) {
          ctx.lineWidth = 1.9;
          ctx.setLineDash(ROUTE_DASH_PLAN);
          ctx.globalAlpha = 0.95;
        } else if (isActiveEl) {
          ctx.lineWidth = 2.6;
          ctx.setLineDash(ROUTE_DASH_NONE);
          ctx.globalAlpha = 1;
        } else if (isPassedEl) {
          ctx.lineWidth = 1.3;
          ctx.setLineDash(ROUTE_DASH_NONE);
          ctx.globalAlpha = 0.4;
        } else {
          ctx.lineWidth = 1.9;
          ctx.setLineDash(ROUTE_DASH_NEXT);
          ctx.globalAlpha = 0.92;
        }
        ctx.beginPath();
        if (el.type === 'leg') {
          const ax = hw + ((el.a.e - ce) * cRot - (el.a.n - cn) * sRot) * invS;
          const ay = hh - ((el.a.e - ce) * sRot + (el.a.n - cn) * cRot) * invS;
          const bx = hw + ((el.b.e - ce) * cRot - (el.b.n - cn) * sRot) * invS;
          const by = hh - ((el.b.e - ce) * sRot + (el.b.n - cn) * cRot) * invS;
          ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
        } else if (el.type === 'arc' && el.turn.r > 0) {
          const t = el.turn;
          const cx = hw + ((t.centre.e - ce) * cRot - (t.centre.n - cn) * sRot) * invS;
          const cy = hh - ((t.centre.e - ce) * sRot + (t.centre.n - cn) * cRot) * invS;
          const sx0 = hw + ((t.start.e - ce) * cRot - (t.start.n - cn) * sRot) * invS;
          const sy0 = hh - ((t.start.e - ce) * sRot + (t.start.n - cn) * cRot) * invS;
          const sx1 = hw + ((t.end.e - ce) * cRot - (t.end.n - cn) * sRot) * invS;
          const sy1 = hh - ((t.end.e - ce) * sRot + (t.end.n - cn) * cRot) * invS;
          ctx.arc(cx, cy, t.r * invS, Math.atan2(sy0 - cy, sx0 - cx), Math.atan2(sy1 - cy, sx1 - cx), t.dir < 0);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.setLineDash(ROUTE_DASH_NONE);
    }

    // 5. Mid-leg direction arrows on each straight leg segment.
    if (elements) {
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      for (let k = 0; k < elements.length; k++) {
        const el = elements[k];
        if (el.type !== 'leg') continue;
        const ax = hw + ((el.a.e - ce) * cRot - (el.a.n - cn) * sRot) * invS;
        const ay = hh - ((el.a.e - ce) * sRot + (el.a.n - cn) * cRot) * invS;
        const bx = hw + ((el.b.e - ce) * cRot - (el.b.n - cn) * sRot) * invS;
        const by = hh - ((el.b.e - ce) * sRot + (el.b.n - cn) * cRot) * invS;
        const segPx = Math.hypot(bx - ax, by - ay);
        if (segPx < 24) continue;
        const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
        if (mx < -20 || mx > w + 20 || my < -20 || my > h + 20) continue;
        const dx = (bx - ax) / segPx, dy = (by - ay) / segPx;
        const isActiveEl = monitored && el.leg === activeLeg;
        const isPassedEl = monitored && activeLeg >= 0 && el.leg < activeLeg;
        ctx.globalAlpha = isPassedEl ? 0.45 : 1;
        ctx.lineWidth = isActiveEl ? 1.8 : 1.5;
        const mode = isActiveEl ? 2 : monitored ? 1 : 0;
        routeArrow(mx, my, dx, dy, mode, isActiveEl ? 9.5 : 8);
      }
      ctx.globalAlpha = 1;
    }

    // 6. Wheel-over lines across the leg at each WOP, plus active-leg time-to-WOP tick.
    ctx.strokeStyle = colour;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (!(t.r > 0)) continue;
      const legIdx = t.at - 1;
      const inLeg = legs[legIdx];
      const wx = hw + ((t.start.e - ce) * cRot - (t.start.n - cn) * sRot) * invS;
      const wy = hh - ((t.start.e - ce) * sRot + (t.start.n - cn) * cRot) * invS;
      if (wx < -30 || wx > w + 30 || wy < -30 || wy > h + 30) continue;
      const dx = inLeg.ue * cRot - inLeg.un * sRot;
      const dy = -(inLeg.ue * sRot + inLeg.un * cRot);
      const px = -dy, py = dx;
      const isActiveWop = monitored && legIdx === activeLeg;
      const isPassed = monitored && activeLeg >= 0 && legIdx < activeLeg;
      const xtdHalf = inLeg.xtdM * invS * 0.45;
      const half = Math.min(Math.max(isActiveWop ? 12 : 8.5, xtdHalf), isActiveWop ? 20 : 14);
      ctx.globalAlpha = isPassed ? 0.42 : 1;
      ctx.lineWidth = isActiveWop ? 2.1 : 1.5;
      ctx.beginPath();
      // Main wheel-over bar across the track with short forward serifs.
      const x0 = wx - px * half, y0 = wy - py * half;
      const x1 = wx + px * half, y1 = wy + py * half;
      ctx.moveTo(x0 + dx * 3, y0 + dy * 3);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1 + dx * 3, y1 + dy * 3);
      if (isActiveWop) {
        // Time-to-WOP approach tick on the active leg upstream of the wheel-over bar.
        const tx = wx - dx * 7, ty = wy - dy * 7;
        const tickHalf = Math.max(5, half * 0.46);
        ctx.moveTo(tx - px * tickHalf, ty - py * tickHalf);
        ctx.lineTo(tx + px * tickHalf, ty + py * tickHalf);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 7. Waypoints, active highlight, editing drag handles & selected waypoint highlight.
    const selCol = P.PLRTE ?? colour;
    const caseCol = P.UINFD ?? P.CHBLK;
    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      const x = hw + ((wp.e - ce) * cRot - (wp.n - cn) * sRot) * invS;
      const y = hh - ((wp.e - ce) * sRot + (wp.n - cn) * cRot) * invS;
      if (x < -40 || x > w + 40 || y < -40 || y > h + 40) continue;
      const isActive = monitored && i === r.active;
      const isPassed = monitored && r.active > 0 && i < r.active - 1;
      const isSelected = !!r.editing && i === r.selected;
      ctx.globalAlpha = isPassed && !r.editing ? 0.5 : 1;

      if (r.editing) {
        // Editing mode drag handle ticks at cardinal offsets around every waypoint.
        ctx.strokeStyle = colour;
        ctx.lineWidth = isSelected ? 1.5 : 1.1;
        ctx.globalAlpha = isSelected ? 1 : 0.72;
        ctx.beginPath();
        ctx.moveTo(x - 10, y); ctx.lineTo(x - 6.8, y);
        ctx.moveTo(x + 6.8, y); ctx.lineTo(x + 10, y);
        ctx.moveTo(x, y - 10); ctx.lineTo(x, y - 6.8);
        ctx.moveTo(x, y + 6.8); ctx.lineTo(x, y + 10);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (isSelected) {
        // Highlighted selection reticle for the active PLAN editing waypoint.
        const s = 10.5, arm = 4;
        ctx.strokeStyle = caseCol;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x - s, y - s + arm); ctx.lineTo(x - s, y - s); ctx.lineTo(x - s + arm, y - s);
        ctx.moveTo(x + s - arm, y - s); ctx.lineTo(x + s, y - s); ctx.lineTo(x + s, y - s + arm);
        ctx.moveTo(x + s, y + s - arm); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s - arm, y + s);
        ctx.moveTo(x - s + arm, y + s); ctx.lineTo(x - s, y + s); ctx.lineTo(x - s, y + s - arm);
        ctx.stroke();
        ctx.strokeStyle = selCol;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Waypoint circle with clean S-52 centre dot.
      const rad = isActive ? 6.5 : 5.2;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();
      ctx.strokeStyle = isSelected ? selCol : colour;
      ctx.lineWidth = isActive ? 2.2 : 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, isActive ? 2.7 : isSelected ? 2.3 : 1.35, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? selCol : colour;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 8. Labels (priority ordered + collision avoidance, offset away from legs).
    routeLabelCount = 0;

    // Priority 1: active WP, selected WP, start and end WPs.
    if (monitored && r.active >= 0 && r.active < waypoints.length) {
      routeWpLabel(r.active, true, waypoints, legs, r.editing, r.selected, selCol, colour, halo, ce, cn, cRot, sRot, invS, hw, hh);
    }
    if (r.editing && r.selected >= 0 && r.selected < waypoints.length && r.selected !== r.active) {
      routeWpLabel(r.selected, true, waypoints, legs, r.editing, r.selected, selCol, colour, halo, ce, cn, cRot, sRot, invS, hw, hh);
    }
    if (waypoints.length > 0 && r.active !== 0 && !(r.editing && r.selected === 0)) {
      routeWpLabel(0, false, waypoints, legs, r.editing, r.selected, selCol, colour, halo, ce, cn, cRot, sRot, invS, hw, hh);
    }
    const lastIdx = waypoints.length - 1;
    if (lastIdx > 0 && r.active !== lastIdx && !(r.editing && r.selected === lastIdx)) {
      routeWpLabel(lastIdx, false, waypoints, legs, r.editing, r.selected, selCol, colour, halo, ce, cn, cRot, sRot, invS, hw, hh);
    }

    // Priority 2: active-leg WOP callout.
    if (monitored && activeLeg >= 0) {
      for (let i = 0; i < turns.length; i++) {
        const t = turns[i];
        if (t.at - 1 !== activeLeg || !(t.r > 0)) continue;
        const inLeg = legs[activeLeg];
        const wx = hw + ((t.start.e - ce) * cRot - (t.start.n - cn) * sRot) * invS;
        const wy = hh - ((t.start.e - ce) * sRot + (t.start.n - cn) * cRot) * invS;
        const dx = inLeg.ue * cRot - inLeg.un * sRot;
        const dy = -(inLeg.ue * sRot + inLeg.un * cRot);
        // Place WOP tag on the outside of the turn.
        const ox = dy * t.dir, oy = -dx * t.dir;
        const align = ox > 0.25 ? 'left' : ox < -0.25 ? 'right' : 'center';
        const base = oy > 0.25 ? 'top' : oy < -0.25 ? 'bottom' : 'middle';
        routeTryLabel('WOP', wx + ox * 16, wy + oy * 16, align, base, 9.5, true, colour, halo);
      }
    }

    // Priority 3: remaining waypoint names.
    for (let i = 1; i < lastIdx; i++) {
      if (i === r.active || (r.editing && i === r.selected)) continue;
      routeWpLabel(i, false, waypoints, legs, r.editing, r.selected, selCol, colour, halo, ce, cn, cRot, sRot, invS, hw, hh);
    }

    // Priority 4: mid-leg course labels, offset clear of the leg and arrow.
    if (view.scale < 50 && elements) {
      for (let k = 0; k < elements.length; k++) {
        const el = elements[k];
        if (el.type !== 'leg') continue;
        const ax = hw + ((el.a.e - ce) * cRot - (el.a.n - cn) * sRot) * invS;
        const ay = hh - ((el.a.e - ce) * sRot + (el.a.n - cn) * cRot) * invS;
        const bx = hw + ((el.b.e - ce) * cRot - (el.b.n - cn) * sRot) * invS;
        const by = hh - ((el.b.e - ce) * sRot + (el.b.n - cn) * cRot) * invS;
        const segPx = Math.hypot(bx - ax, by - ay);
        if (segPx < 68) continue;
        const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
        const dx = (bx - ax) / segPx, dy = (by - ay) / segPx;
        const ox = -dy, oy = dx;
        const align = ox > 0.25 ? 'left' : ox < -0.25 ? 'right' : 'center';
        const base = oy > 0.25 ? 'top' : oy < -0.25 ? 'bottom' : 'middle';
        const L = legs[el.leg];
        const crsStr = `${String(Math.round(L.course) % 360).padStart(3, '0')}°`;
        const isActiveEl = monitored && el.leg === activeLeg;
        routeTryLabel(crsStr, mx + ox * 10, my + oy * 10, align, base, 10, isActiveEl, colour, halo);
      }
    }

    // Priority 5: turn radius labels when zoomed in enough to read cleanly.
    if (view.scale < 35) {
      for (let i = 0; i < turns.length; i++) {
        const t = turns[i];
        if (!(t.r > 0) || t.r * invS < 28) continue;
        const cx = hw + ((t.centre.e - ce) * cRot - (t.centre.n - cn) * sRot) * invS;
        const cy = hh - ((t.centre.e - ce) * sRot + (t.centre.n - cn) * cRot) * invS;
        const radStr = `R${Math.round(t.r)}m`;
        routeTryLabel(radStr, cx + 6, cy, 'left', 'middle', 9.5, false, colour, halo);
      }
    }

    // 9. Route-check findings.
    const checks = r.checks;
    if (checks && checks.length) {
      for (let i = 0; i < checks.length; i++) {
        const f = checks[i];
        const x = hw + ((f.e - ce) * cRot - (f.n - cn) * sRot) * invS;
        const y = hh - ((f.e - ce) * sRot + (f.n - cn) * cRot) * invS;
        if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
        const col = f.kind === 'zone' ? (P.CHYLW ?? P.UINFO) : (P.DNGHL ?? P.CHMGD);
        ctx.beginPath();
        if (f.kind === 'zone') {
          ctx.moveTo(x, y - 9); ctx.lineTo(x + 9, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 9, y); ctx.closePath();
        } else {
          ctx.moveTo(x, y - 10); ctx.lineTo(x + 9.5, y + 7.5); ctx.lineTo(x - 9.5, y + 7.5); ctx.closePath();
        }
        ctx.fillStyle = halo;
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = '700 10.5px "Arial Narrow", Arial, Helvetica, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = col;
        ctx.fillText('!', x, f.kind === 'zone' ? y + 0.5 : y + 1.5);
      }
    }

    ctx.restore();
  }

  /**
   * Mariner's objects (js/passage.js): a no-go area outlined and hatched, an abort point as a ringed bar
   * across the track, a clearing bearing as a dashed line from its light with ticks on the danger side
   * and NMT/NLT and the bearing by the light. AUTO's are drawn thinner. Being drawn: the corners so far
   * and the light picked.
   */
  function drawObjects(objs, draft, P, ws, view) {
    ctx.save();
    ctx.lineJoin = 'round';
    for (const o of objs) {
      const thin = o.auto ? 0.75 : 1;
      if (o.kind === 'nogo') {
        ctx.beginPath();
        for (let i = 0; i < o.ring.length; i++) { const [x, y] = ws(o.ring[i][0], o.ring[i][1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.closePath();
        ctx.strokeStyle = P.DNGHL; ctx.lineWidth = 1.6 * thin; ctx.setLineDash([]);
        ctx.stroke();
        // Hatched inside, lines 9 px apart across its box on the screen; zoomed out, the outline only.
        if (view.scale > 60) continue;
        ctx.save();
        ctx.clip();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const q of o.ring) { const [x, y] = ws(q[0], q[1]); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        ctx.beginPath();
        for (let d = x0 - (y1 - y0); d < x1; d += 9) { ctx.moveTo(d, y1); ctx.lineTo(d + (y1 - y0), y0); }
        ctx.lineWidth = 0.8 * thin; ctx.stroke();
        ctx.restore();
        if (!o.auto && view.scale < 80) {
          const [x, y] = ws(o.ring[0][0], o.ring[0][1]);
          text(o.id, x + 4, y - 4, P.DNGHL, { size: 10, weight: 'bold' });
        }
      } else if (o.kind === 'abort') {
        const [x, y] = ws(o.e, o.n);
        ctx.strokeStyle = P.DNGHL; ctx.lineWidth = 2 * thin; ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - 13, y); ctx.lineTo(x + 13, y); ctx.moveTo(x, y - 13); ctx.lineTo(x, y + 13); ctx.stroke();
        text(o.name, x + 11, y - 9, P.DNGHL, { size: 10, weight: 'bold' });
      } else if (o.kind === 'clearing') {
        const [mx, my] = ws(o.mark.e, o.mark.n);
        // The line runs from the light towards where it is seen from: the bearing's reciprocal.
        const L = o.len ?? 2 * NM, back = (o.brg + 180) * RAD;
        const [ex, ey] = ws(o.mark.e + Math.sin(back) * L, o.mark.n + Math.cos(back) * L);
        ctx.strokeStyle = P.CHMGD; ctx.lineWidth = 1.5 * thin; ctx.setLineDash([10, 5]);
        ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]);
        // Ticks on the danger side: NMT, the side bearing more (to port of the line seen from the ship).
        const dl = Math.hypot(ex - mx, ey - my) || 1, ux = (ex - mx) / dl, uy = (ey - my) / dl;
        const sgn = o.sense === 'NMT' ? 1 : -1;
        const tx = -uy * sgn * 6, ty = ux * sgn * 6;
        ctx.beginPath();
        for (let d = 24; d < dl; d += 18) { const px = mx + ux * d, py = my + uy * d; ctx.moveTo(px, py); ctx.lineTo(px + tx, py + ty); }
        ctx.lineWidth = 1 * thin; ctx.stroke();
        const lx = mx + ux * 30 - tx * 2.2, ly = my + uy * 30 - ty * 2.2;
        if (view.scale < 60) text(`${o.sense} ${String(Math.round(o.brg) % 360).padStart(3, '0')}°`, lx, ly, P.CHMGD, { size: 10, align: 'center', base: 'middle', weight: 'bold' });
      } else if (o.kind === 'pindex') {
        // Parallel index line (js/pindex.js): dashed, parallel to its leg through the reference, a ring on
        // the reference, its cross-index range across to the track, and the wheel-over mark as a bar
        // across the line abreast of the wheel-over position.
        const [ax, ay] = ws(o.line.a.e, o.line.a.n), [bx, by] = ws(o.line.b.e, o.line.b.n);
        const [rx, ry] = ws(o.ref.e, o.ref.n), [fx, fy] = ws(o.abeam.e, o.abeam.n);
        ctx.strokeStyle = P.CHMGD; ctx.lineWidth = 1.3 * thin; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.moveTo(rx, ry); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(rx, ry, 6, 0, Math.PI * 2); ctx.stroke();
        if (o.wo?.big) {
          const [wx, wy] = ws(o.wo.e + (o.ref.e - o.abeam.e), o.wo.n + (o.ref.n - o.abeam.n));
          const dl = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / dl * 7, ny = (bx - ax) / dl * 7;
          ctx.lineWidth = 2 * thin;
          ctx.beginPath(); ctx.moveTo(wx - nx, wy - ny); ctx.lineTo(wx + nx, wy + ny); ctx.stroke();
          if (view.scale < 40) text('WO', wx + nx * 1.6, wy + ny * 1.6, P.CHMGD, { size: 9, align: 'center', base: 'middle', weight: 'bold' });
        }
        if (view.scale < 60) text(`${o.id} ${(o.cir / NM).toFixed(2)}`, (rx + fx) / 2 + 4, (ry + fy) / 2 - 4, P.CHMGD, { size: 10, weight: 'bold' });
      }
    }
    if (draft) {
      ctx.strokeStyle = P.DNGHL; ctx.fillStyle = P.DNGHL; ctx.lineWidth = 1.4; ctx.setLineDash([5, 4]);
      if (draft.draft.length) {
        ctx.beginPath();
        draft.draft.forEach(([e, n], i) => { const [x, y] = ws(e, n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.stroke();
        ctx.setLineDash([]);
        for (const [e, n] of draft.draft) { const [x, y] = ws(e, n); ctx.fillRect(x - 3, y - 3, 6, 6); }
      }
      if (draft.mark) {
        const [x, y] = ws(draft.mark.e, draft.mark.n);
        ctx.setLineDash([]); ctx.strokeStyle = P.CHMGD;
        ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /**
   * The search (js/sar.js): the last known position (a square), the two datums with their circles of
   * probable error, the area to search dashed round them, and the pattern's track until it is loaded
   * as the route. Mariner's colour.
   */
  function drawSar(sar, P, ws, view) {
    const p = sar.plan;
    const [lx, ly] = ws(sar.lkp.e, sar.lkp.n);
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = P.CHMGD;
    ctx.lineWidth = 1.5; ctx.setLineDash(SAR_SOLID);
    ctx.strokeRect(lx - 5, ly - 5, 10, 10);
    text('LKP', lx + 9, ly - 8, P.CHMGD, { size: 10, weight: 'bold' });
    if (p) {
      const rPx = (p.E * NM) / view.scale;
      for (const d of [p.drift.left, p.drift.right]) {
        const [x, y] = ws(d.e, d.n);
        ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.setLineDash(SAR_DASH_E); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, rPx, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash(SAR_SOLID);
      }
      const [dx, dy] = ws(p.drift.datum.e, p.drift.datum.n);
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(dx - 7, dy); ctx.lineTo(dx + 7, dy); ctx.moveTo(dx, dy - 7); ctx.lineTo(dx, dy + 7); ctx.stroke();
      text('DATUM', dx + 9, dy + 12, P.CHMGD, { size: 10, weight: 'bold' });
      ctx.setLineDash(SAR_DASH_AREA); ctx.lineWidth = 1.2;
      ctx.beginPath();
      p.area.corners.forEach((c, i) => { const [x, y] = ws(c.e, c.n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath(); ctx.stroke();
      ctx.setLineDash(SAR_DASH_TRACK); ctx.lineWidth = 1;
      ctx.beginPath();
      p.waypoints.forEach((w, i) => { const [x, y] = ws(w.e, w.n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
      ctx.setLineDash(SAR_SOLID);
      if (p.waypoints.length) {
        const [cx, cy] = ws(p.waypoints[0].e, p.waypoints[0].n);
        text('CSP', cx - 9, cy - 8, P.CHMGD, { size: 10, weight: 'bold', align: 'right' });
      }
    }
    ctx.restore();
  }

  /**
   * The On-Scene Coordinator's assignment (#121 step 5): every ship's sub-area, named, hers drawn solid
   * with its sweep; the OSC's plot of them all.
   */
  function drawAssigned(a, P, ws) {
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = P.CHMGD;
    for (const s of a.subs) {
      ctx.setLineDash(s.mine ? SAR_SOLID : SAR_DASH_AREA); ctx.lineWidth = s.mine ? 1.6 : 1;
      ctx.beginPath();
      s.area.corners.forEach((c, i) => { const [x, y] = ws(c.e, c.n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath(); ctx.stroke();
      const [cx, cy] = ws(s.area.centre.e, s.area.centre.n);
      text(s.name, cx, cy, P.CHMGD, { size: 10, weight: s.mine ? 'bold' : '', align: 'center', base: 'middle' });
      if (s.mine && s.sweep?.length > 1) {
        ctx.setLineDash(SAR_DASH_TRACK); ctx.lineWidth = 1;
        ctx.beginPath();
        s.sweep.forEach((w, i) => { const [x, y] = ws(w.e, w.n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.stroke();
      }
    }
    ctx.setLineDash(SAR_SOLID);
    ctx.restore();
  }

  function drawTrack(track, P, ws, now) {
    ctx.strokeStyle = P.PSTRK; ctx.lineWidth = 2;
    ctx.beginPath();
    track.forEach((p, i) => { const [x, y] = ws(p.e, p.n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
    // Time marks every six minutes.
    ctx.fillStyle = P.PSTRK;
    for (const p of track) {
      if (Math.round(p.t) % 360 !== 0 || p.t === 0) continue;
      const [x, y] = ws(p.e, p.n);
      ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    void now;
  }

  /** The MOB mark: a ringed cross with its label, and a dashed line to it from own ship. */
  /**
   * Celestial navigation (js/celestial-drill.js): each sight's position line, 4 nm either side of its
   * intercept's foot square to the body's azimuth and named for it, and the fix they gave (a circle round a dot).
   * Coastal navigation (js/coastal.js) draws its fix the same way: a bearing's line `half` either side, a
   * radar range's arc (`pts`), and a line run up for a running fix dashed.
   */
  function drawCelestial(cel, P, ws) {
    const half = 4 * 1852;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = P.UINFO ?? P.CHMGD;
    ctx.lineWidth = 1.5;
    ctx.font = '11px ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'middle';
    for (const l of cel.lines) {
      let bx, by;
      ctx.setLineDash(l.moved ? RUN_UP_DASH : NO_DASH);
      ctx.beginPath();
      if (l.pts) {
        for (let i = 0; i < l.pts.length; i++) { const [x, y] = ws(l.pts[i][0], l.pts[i][1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); bx = x; by = y; }
      } else {
        const h = l.half ?? half, z = l.zn * Math.PI / 180, ue = Math.cos(z), un = -Math.sin(z);
        const [ax, ay] = ws(l.e - ue * h, l.n - un * h);
        [bx, by] = ws(l.e + ue * h, l.n + un * h);
        ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      }
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillText(l.label, bx + 4, by);
    }
    ctx.setLineDash(NO_DASH);
    const [x, y] = ws(cel.fix.e, cel.fix.n);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillText(cel.fix.label, x + 12, y - 10);
    ctx.restore();
  }

  function drawMobMark(mob, own, P, ws) {
    const [x, y] = ws(mob.e, mob.n);
    ctx.save();
    ctx.strokeStyle = P.DNGHL; ctx.fillStyle = P.DNGHL; ctx.lineWidth = 2;
    if (own) {
      const [ox, oy] = ws(own.e, own.n);
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]); ctx.lineWidth = 2;
    }
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
    ctx.font = 'bold 11px ui-monospace, Menlo, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('MOB', x + 13, y);
    ctx.restore();
  }

  /**
   * The anchoring: the drill's berth (a dashed circle), each anchor on the bottom (the anchor symbol)
   * and the swinging circle the anchor watch keeps her in.
   */
  function drawAnchor(an, P, ws) {
    const px = (e, n, r) => { const [a, b] = ws(e, n), [c, d] = ws(e + r, n); return Math.hypot(c - a, d - b); };
    ctx.save();
    ctx.lineWidth = 1.5;
    if (an.berth) {
      const [x, y] = ws(an.berth.e, an.berth.n);
      ctx.strokeStyle = P.CHMGD; ctx.fillStyle = P.CHMGD;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.arc(x, y, Math.max(4, px(an.berth.e, an.berth.n, an.berth.r)), 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    }
    if (an.watch) {
      const [x, y] = ws(an.watch.e, an.watch.n);
      ctx.strokeStyle = an.dragging ? P.DNGHL : P.SHIPS;
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.arc(x, y, Math.max(4, px(an.watch.e, an.watch.n, an.watch.r)), 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const a of an.down) {
      const [x, y] = ws(a.e, a.n);
      ctx.strokeStyle = an.dragging ? P.DNGHL : P.SHIPS;
      ctx.lineWidth = 1.5;
      // The anchor symbol: ring, shank, stock and arms.
      ctx.beginPath();
      ctx.arc(x, y - 7, 2, 0, Math.PI * 2);
      ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 6);
      ctx.moveTo(x - 4, y - 3); ctx.lineTo(x + 4, y - 3);
      ctx.moveTo(x - 6, y + 2); ctx.quadraticCurveTo(x - 5, y + 7, x, y + 6); ctx.quadraticCurveTo(x + 5, y + 7, x + 6, y + 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Sleeping AIS target: an isosceles triangle along the heading (a hull outline at large scale). */
  function drawOwnShip(own, P, ws, view, vectorMin) {
    const [x, y] = ws(own.e, own.n);
    const hd = (own.heading - view.rot) * RAD;
    // Heading line to the display edge.
    ctx.strokeStyle = P.SHIPS; ctx.lineWidth = 1;
    const L = Math.hypot(w, h);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(hd) * L, y - Math.cos(hd) * L); ctx.stroke();
    // Ground-stabilised course/speed vector with one-minute marks and a double arrowhead.
    const cog = (own.cog - view.rot) * RAD;
    const len = (own.sog * 0.514444 * 60 * vectorMin) / view.scale;
    if (len > 4) {
      const ex = x + Math.sin(cog) * len, ey = y - Math.cos(cog) * len;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.lineWidth = 1.2;
      for (let m = 1; m < vectorMin; m++) {
        const k = (m / vectorMin) * len, mx = x + Math.sin(cog) * k, my = y - Math.cos(cog) * k;
        ctx.beginPath(); ctx.moveTo(mx - Math.cos(cog) * 4, my - Math.sin(cog) * 4); ctx.lineTo(mx + Math.cos(cog) * 4, my + Math.sin(cog) * 4); ctx.stroke();
      }
      for (const back of [0, 6]) {
        const bx = ex - Math.sin(cog) * back, by = ey + Math.cos(cog) * back;
        ctx.beginPath();
        ctx.moveTo(bx - Math.sin(cog - 0.45) * 8, by + Math.cos(cog - 0.45) * 8); ctx.lineTo(bx, by);
        ctx.lineTo(bx - Math.sin(cog + 0.45) * 8, by + Math.cos(cog + 0.45) * 8);
        ctx.stroke();
      }
    }
    // Hull to scale when it is larger than 6 mm; otherwise the two circles.
    const Ls = own.spec.L / view.scale, Bs = own.spec.B / view.scale;
    ctx.strokeStyle = P.SHIPS; ctx.lineWidth = 1.6;
    if (Ls > 6 * MM) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(hd);
      ctx.beginPath();
      ctx.moveTo(0, -Ls / 2); ctx.quadraticCurveTo(Bs / 2, -Ls / 2 + Bs * 0.6, Bs / 2, -Ls / 2 + Bs * 1.4);
      ctx.lineTo(Bs / 2, Ls / 2); ctx.lineTo(-Bs / 2, Ls / 2); ctx.lineTo(-Bs / 2, -Ls / 2 + Bs * 1.4);
      ctx.quadraticCurveTo(-Bs / 2, -Ls / 2 + Bs * 0.6, 0, -Ls / 2);
      ctx.stroke(); ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(x, y, 3 * MM, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 1.5 * MM, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawScaleBar(P, view) {
    // One nautical mile in tenths (or ten miles) up the left edge.
    let span = NM, ticks = 10, label = '1 NM';
    if (span / view.scale > h * 0.6) { span = NM / 10; ticks = 10; label = '0.1 NM'; }
    // Ten, then a hundred, then five hundred miles on the overview ranges.
    for (const nm of SCALE_BAR_NM) if (span / view.scale < 30) { span = nm * NM; ticks = 10; label = `${nm} NM`; }
    const len = span / view.scale, x = 10, y1 = h - 24, y0 = y1 - len;
    for (let i = 0; i < ticks; i++) {
      ctx.fillStyle = i % 2 ? P.SCLBR : P.CHWHT;
      ctx.fillRect(x, y0 + (i * len) / ticks, 4, len / ticks);
    }
    ctx.strokeStyle = P.SCLBR; ctx.lineWidth = 1; ctx.strokeRect(x, y0, 4, len);
    text(label, x, y1 + 14, P.SCLBR, { size: 10 });
  }

  function drawNorthArrow(P, view) {
    const x = w - 26, y = 30;
    const a = -view.rot * RAD;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.strokeStyle = P.CHBLK; ctx.fillStyle = P.CHBLK; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(0, -14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-5, -6); ctx.lineTo(5, -6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  let lastView = null;
  const drawWithView = (st) => { lastView = st.view; draw(st); };

  /** Chart objects under a screen point, nearest first; plus the depth area there. */
  function pick(view, x, y) {
    if (!chart) return [];
    const ws = (e, n) => worldToScreen(view, w, h, e, n);
    const out = [];
    const near = (e, n, r = 14) => { const p = ws(e, n); const d = Math.hypot(p[0] - x, p[1] - y); return d < r ? d : null; };
    const add = (d, item) => { if (d !== null) out.push({ d, ...item }); };
    const lightOf = new Map(litAids.filter((l) => l.aid).map((l) => [l.aid, l]));
    // The lights drawn at this range: none past NO_LIGHTS_NM, only the major ones (the wide chart's too) past OVERVIEW_NM.
    const rangeNm = viewRangeNm(view, w, h), overview = rangeNm > OVERVIEW_NM + 1e-6;
    if (rangeNm <= NO_LIGHTS_NM + 1e-6) {
      for (const l of wide ? [...wideAids, ...litAids] : litAids) {
        if (l.kind !== 'light' || (overview && !l.major)) continue;
        const off = l.src && drawnElevation.get(l.src);
        const note = off ? `; elevation charted ${off.charted} m, drawn ${Math.round(off.drawn)} m up on the modelled ground (${Math.round(off.ground)} m), so check the source` : '';
        add(near(l.e, l.n, 16), { kind: 'Light', name: l.name ?? 'Light', detail: `${l.label} — ${describeLight(l.light)}${note}` });
      }
    }
    const markDetail = (b, platform) => {
      const l = lightOf.get(b);
      const parts = [describeMark(b, platform), `colours ${markColours(b).join('-')}`];
      if (l) parts.push(`light ${l.label} — ${describeLight(l.light)}`);
      if (b.racon) parts.push(`racon ${b.racon}`);
      if (b.notes) parts.push(...b.notes);
      return parts.join('; ');
    };
    for (const b of chart.buoys ?? []) add(near(b.e, b.n), { kind: 'Buoy', name: b.name ?? '', detail: markDetail(b, 'buoy') });
    for (const b of chart.beacons ?? []) add(near(b.e, b.n), { kind: 'Beacon', name: b.name ?? '', detail: markDetail(b, 'beacon') });
    for (const wk of chart.wrecks ?? []) add(near(wk.e, wk.n), { kind: 'Wreck', name: 'Dangerous wreck', detail: wk.category });
    for (const lm of chart.landmarks ?? []) add(near(lm.e, lm.n), { kind: 'Landmark', name: lm.name, detail: lm.kind });
    // Chart objects: the points by their symbol, the lines within a few pixels, the areas the point is in.
    const objects = chart.objects ?? {};
    const join = (o, ...more) => [...more, ...(o.category ?? []), ...(o.product ?? []), ...(o.restriction ?? []),
      o.depth != null ? `depth ${o.depth} m` : '', o.channel ? `VHF ${o.channel}` : ''].filter(Boolean).join('; ');
    for (const o of objects.pilots ?? []) add(near(o.e, o.n, 12), { kind: 'Pilot boarding place', name: o.name ?? '', detail: join(o) });
    for (const o of objects.obstructions ?? []) add(near(o.e, o.n, 12), { kind: 'Obstruction', name: o.name ?? '', detail: join(o) });
    const nearLine = (L, r = 8) => {
      let best = null, [ax, ay] = ws(L[0], L[1]);
      for (let i = 2; i < L.length; i += 2) {
        const [bx, by] = ws(L[i], L[i + 1]), dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d < r && (best === null || d < best)) best = d;
        ax = bx; ay = by;
      }
      return best;
    };
    for (const o of objects.cables ?? []) add(nearLine(o.line), { kind: 'Submarine cable', name: o.name ?? '', detail: join(o) });
    for (const o of objects.pipelines ?? []) add(nearLine(o.line), { kind: 'Submarine pipeline', name: o.name ?? '', detail: join(o) });
    const [pe, pn] = screenToWorld(view, w, h, x, y);
    const within = (r) => {
      let inside = false;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if ((r[i + 1] > pn) !== (r[j + 1] > pn) && pe < ((r[j] - r[i]) * (pn - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
      }
      return inside;
    };
    // An area the point is in: after what is near it.
    for (const [key, kind] of [['restricted', 'Restricted area'], ['farms', 'Marine farm'], ['cableAreas', 'Cable area'], ['itz', 'Inshore traffic zone'],
      ['fairways', 'Fairway'], ['dredged', 'Dredged area']]) {
      for (const o of objects[key] ?? []) if (within(o.ring)) add(15, { kind, name: o.name ?? '', detail: join(o) });
    }
    // A berth: its quay within a few pixels, its dredged water the point is in.
    for (const b of chart.berths ?? []) {
      const n = bollardsOf(b).length;
      add(nearLine(b.quay), { kind: 'Berth', name: b.name, detail: [`quay ${Math.round(quayOf(b).L)} m`, `bollards 1–${n}`, `${b.depth} m alongside`, b.info].filter(Boolean).join('; ') });
      if (dredgedAt(b, pe, pn)) add(15, { kind: 'Dredged area', name: b.name, detail: `dredged to ${b.depth} m` });
    }
    // Soundings only where they are drawn (thinned by scale, none past the sparsest).
    if (view.scale * 55 <= 2400) for (const s of paths.soundings) add(near(s[0], s[1], 9), { kind: 'Sounding', name: `${s[2]} m`, detail: '' });
    out.sort((a, b) => a.d - b.d);
    // Five at most, so the depth or land area under the point is always said.
    out.length = Math.min(out.length, 5);
    const [e, n] = screenToWorld(view, w, h, x, y);
    const depth = Math.max(-area.sample(e, n), ...(chart.berths ?? []).map((b) => dredgedAt(b, e, n)));
    const levels = paths.levels;
    if (area.covers && !area.covers(e, n)) out.push({ kind: 'No chart data', name: '', detail: 'outside the chart coverage' });
    else if (depth > 0) {
      const lo = [0, ...levels].filter((l) => l <= depth).pop(), hi = levels.find((l) => l > depth);
      out.push({ kind: 'Depth area', name: `${lo}–${hi ?? '∞'} m`, detail: `about ${depth.toFixed(1)} m here` });
    } else out.push({ kind: 'Land area', name: '', detail: '' });
    return out.slice(0, 6);
  }

  /* ── Chart 1 symbol browser ────────────────────────────────────────── */

  /**
   * One Chart 1 entry (chart/chart1.js) centred in this canvas with the same
   * drawing code the chart uses: buoy or beacon with its light flare, or a
   * light with its sector legs.
   */
  function drawSymbol(entry, paletteId = 'day') {
    resize();
    const P = PALETTES[paletteId] ?? PALETTES.day;
    screen();
    ctx.fillStyle = P.DEPDW;
    ctx.fillRect(0, 0, w, h);
    // Faint inset chart crosshair (kept clear of pixel 0,0 so the tile background sample stays clean).
    const cx0 = Math.round(w / 2) + 0.5, cy0 = Math.round(h / 2) + 0.5;
    ctx.save();
    ctx.strokeStyle = P.DEPCN;
    ctx.globalAlpha = paletteId === 'night' ? 0.24 : 0.2;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx0, 5); ctx.lineTo(cx0, h - 5);
    ctx.moveTo(5, cy0); ctx.lineTo(w - 5, cy0);
    ctx.stroke();
    ctx.restore();
    // Drawn larger than on the chart (k ×) so bands, topmarks and flares read cleanly inside the tile.
    const mark = entry.draw !== 'light';
    const rec = entry.record;
    const sectored = !!rec?.sectors.length;
    const k = Math.max(1, Math.min(w, h) / (mark ? 46 : sectored ? 44 : 32));
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    const x = (mark ? (rec ? w * 0.39 : w * 0.45) : sectored ? w * 0.5 : w * 0.36) / k;
    const y = (mark ? (rec ? h * 0.67 : h * 0.77) : sectored ? h * 0.5 : h * 0.34) / k;
    if (entry.draw === 'buoy') buoySymbol(x, y, entry.aid, P);
    else if (entry.draw === 'beacon') beaconSymbol(x, y, entry.aid, P);
    if (sectored) {
      sectorLight(x, y, rec, P, { rot: 0 }, (Math.min(w, h) * 0.35) / (20 * MM * k));
      ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fillStyle = P.CHBLK; ctx.fill();
    } else if (rec) {
      if (!mark) {
        // Light star dot at the charted position for standalone light character entries.
        ctx.beginPath(); ctx.arc(x, y, 2.0, 0, Math.PI * 2); ctx.fillStyle = P.CHBLK; ctx.fill();
      }
      lightFlare(x, y, LIGHT_TOKEN[rec.colour] ?? 'CHMGD', P);
    }
    screen();
  }

  /**
   * One cycle of a light's rhythm on a 1 s grid, with a cursor at time t. The
   * grid and the lit steps are drawn once per palette and size and reused;
   * each call adds only the active step and the cursor.
   */
  let rhythmCache = null;
  function drawRhythm(character, paletteId = 'day', t = null) {
    resize();
    screen();
    const pad = 2;
    const span = Math.max(1, w - pad * 2);
    const cycle = character.cycle || 1, k = span / cycle;
    const phase = t !== null ? (((t % cycle) + cycle) % cycle) : -1;
    const barH = Math.max(4, h - 6);
    const key = `${paletteId}|${canvas.width}x${canvas.height}|${character.text}|${cycle}`;
    if (rhythmCache?.key === key) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(rhythmCache.image, 0, 0);
      ctx.restore();
    } else {
      drawRhythmBase(character, paletteId, pad, k, cycle, barH);
      const image = rhythmCache?.image ?? document.createElement('canvas');
      image.width = canvas.width; image.height = canvas.height;
      image.getContext('2d').drawImage(canvas, 0, 0);
      rhythmCache = { key, image };
    }
    if (t === null) return;
    // The step lit now gets a brighter top edge.
    let acc = 0;
    for (const s of character.steps) {
      if (s.on && phase >= acc && phase < acc + s.d) {
        ctx.fillStyle = paletteId === 'night' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.42)';
        ctx.fillRect(pad + acc * k, 2, Math.max(1.5, s.d * k), 1);
      }
      acc += s.d;
    }
    const cx = Math.round(pad + phase * k) + 0.5;
    const curInk = paletteId === 'night' ? 'rgba(150,196,225,0.72)' : paletteId === 'dusk' ? 'rgba(200,228,248,0.88)' : '#f2f9ff';
    ctx.strokeStyle = curInk; ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke();
    ctx.fillStyle = curInk;
    ctx.beginPath(); ctx.moveTo(cx - 2.5, 0); ctx.lineTo(cx + 2.5, 0); ctx.lineTo(cx, 3); ctx.closePath(); ctx.fill();
  }

  function drawRhythmBase(character, paletteId, pad, k, cycle, barH) {
    const P = PALETTES[paletteId] ?? PALETTES.day;
    // Palette-tuned instrument well: eclipses stay dark while lit steps take the palette's S-52 colours.
    ctx.fillStyle = paletteId === 'night' ? '#04070b' : paletteId === 'dusk' ? '#080e16' : '#0c1520';
    ctx.fillRect(0, 0, w, h);
    // Subtle 1 s vertical grid (5 s when cycle > 24 s) with emphasized 5 s major rules.
    const step = cycle > 24 ? 5 : 1;
    const minorGrid = paletteId === 'night' ? 'rgba(130,160,190,0.09)' : paletteId === 'dusk' ? 'rgba(155,185,215,0.12)' : 'rgba(175,205,235,0.16)';
    const majorGrid = paletteId === 'night' ? 'rgba(145,175,205,0.20)' : paletteId === 'dusk' ? 'rgba(175,205,235,0.26)' : 'rgba(195,222,248,0.34)';
    ctx.lineWidth = 1;
    for (let s = 0; s <= cycle + 1e-6; s += step) {
      const sx = Math.round(pad + s * k) + 0.5;
      const major = s === 0 || Math.abs(s % 5) < 1e-6 || Math.abs(s - cycle) < 1e-6;
      ctx.strokeStyle = major ? majorGrid : minorGrid;
      ctx.beginPath(); ctx.moveTo(sx, 1); ctx.lineTo(sx, h - 1); ctx.stroke();
    }
    // Subtle baseline rail across eclipse intervals.
    const railY = Math.round(h - 3.5) + 0.5;
    ctx.strokeStyle = minorGrid;
    ctx.beginPath(); ctx.moveTo(pad, railY); ctx.lineTo(w - pad, railY); ctx.stroke();
    // Lit steps in the active palette's colours.
    let acc = 0;
    for (const s of character.steps) {
      if (s.on) {
        const x0 = pad + acc * k;
        const bw = Math.max(1.5, s.d * k);
        ctx.fillStyle = P[COLOUR_TOKEN[s.colour] ?? 'CHMGD'];
        ctx.globalAlpha = s.level ?? 1;
        ctx.fillRect(x0, 2, bw, barH);
        ctx.globalAlpha = 1;
        ctx.fillStyle = paletteId === 'night' ? 'rgba(255,255,255,0.08)' : paletteId === 'dusk' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.28)';
        ctx.fillRect(x0, 2, bw, 1);
      }
      acc += s.d;
    }
    // Bottom second ticks along the scale edge.
    const tickInk = paletteId === 'night' ? 'rgba(155,180,205,0.35)' : paletteId === 'dusk' ? 'rgba(190,212,232,0.55)' : 'rgba(215,232,248,0.72)';
    ctx.strokeStyle = tickInk; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let s = 0; s <= cycle + 1e-6; s += step) {
      const sx = Math.round(pad + s * k) + 0.5;
      const major = s === 0 || Math.abs(s % 5) < 1e-6;
      ctx.moveTo(sx, h - (major ? 4 : 2.5)); ctx.lineTo(sx, h);
    }
    ctx.stroke();
  }

  return {
    setArea, draw: drawWithView, pick, resize, drawSymbol, drawRhythm,
    /** The frame the session's positions are now in (js/rebase.js): the graticule follows it. */
    setFrame(P) { frame = P; },
    get size() { return { w, h }; },
    toWorld: (view, x, y) => screenToWorld(view, w, h, x, y),
    toScreen: (view, e, n) => worldToScreen(view, w, h, e, n)
  };
}

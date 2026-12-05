/* ==========================================================================
   Bridge 3D — ECDIS chart renderer (Canvas 2D)
   --------------------------------------------------------------------------
   Draws an area's chart in S-52 colours and display categories: depth areas
   in two or four shades about the safety contour, depth contours, the safety
   contour, land and coastline, soundings, traffic separation, anchorages,
   bridges, aids to navigation and lights; then own ship, her vectors and
   past track, AIS targets, VRM, EBL, the cursor, scale bar and north arrow.

   The symbols are drawn for this simulator after the S-52 / IEC 62288
   conventions (shape, colour token, size); no symbol artwork is copied.

   View: { ce, cn } is the world point at the canvas centre, `scale` metres
   per CSS pixel, `rot` the true direction that points up the screen.
   ========================================================================== */

import { PALETTES, layerVisible, effectiveSafetyContour, depthToken, soundingToken, soundingParts, LIGHT_TOKEN } from './s52.js';
import { markColours, markPattern, markTopmark, topmarkColour, describeMark } from './iala.js';
import { chartLights, chartLabel, describeLight } from './lights.js';

const RAD = Math.PI / 180;
const NM = 1852;
const MM = 3.78;   // CSS px per millimetre at 96 dpi

export const RANGES_NM = Object.freeze([0.25, 0.5, 0.75, 1.5, 3, 6, 12, 24]);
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

/** Cached Path2D objects for one area (world coordinates). */
function preparePaths(chart) {
  const levels = Object.keys(chart.contours).map(Number).sort((a, b) => a - b);
  const contour = Object.fromEntries(levels.map((l) => [l, ringsPath(chart.contours[l])]));
  const tss = chart.tss ?? {};
  return {
    levels, contour,
    land: ringsPath(chart.land),
    tssZones: ringsPath(tss.zones ?? []),
    tssBoundaries: linePath(tss.boundaries ?? []),
    tssLines: linePath(tss.lines ?? []),
    anchorages: ringsPath((chart.anchorages ?? []).map((a) => a.ring)),
    bridges: linePath((chart.bridges ?? []).map((b) => b.line))
  };
}

const COLOUR_TOKEN = { red: 'CHRED', green: 'CHGRN', yellow: 'CHYLW', black: 'CHBLK', white: 'CHWHT', orange: 'CHYLW', blue: 'RESBL' };

export function createChartRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let chart = null, paths = null, area = null, litAids = [];
  let w = 0, h = 0, dpr = 1;

  function resize() {
    dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    w = canvas.clientWidth || canvas.width || 1;
    h = canvas.clientHeight || canvas.height || 1;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  }

  function setArea(a) {
    area = a;
    chart = a.chart;
    paths = preparePaths(chart);
    // One light record per lit aid (js/chart/lights.js), with its INT 1 label.
    litAids = chartLights(chart).map((l) => ({ ...l, label: chartLabel(l.light) }));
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
    // A teardrop from the light's position, 135° from north unless offset.
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((angle - 180) * RAD);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-5, 9, 0, 17);
    ctx.quadraticCurveTo(5, 9, 0, 0);
    ctx.fillStyle = P[token];
    ctx.fill();
    ctx.strokeStyle = P.CHBLK;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  /** Topmark above (x, y) in the mark's frame: the charted shape, else the IALA one. */
  function topmark(x, y, aid, P) {
    const shape = markTopmark(aid);
    if (!shape) return;
    const fill = P[COLOUR_TOKEN[topmarkColour(aid)] ?? 'CHBLK'];
    ctx.fillStyle = fill;
    ctx.strokeStyle = P.CHBLK;
    ctx.lineWidth = 0.8;
    const up = (cy) => { ctx.beginPath(); ctx.moveTo(x - 3.5, cy + 3); ctx.lineTo(x + 3.5, cy + 3); ctx.lineTo(x, cy - 3); ctx.closePath(); ctx.fill(); ctx.stroke(); };
    const down = (cy) => { ctx.beginPath(); ctx.moveTo(x - 3.5, cy - 3); ctx.lineTo(x + 3.5, cy - 3); ctx.lineTo(x, cy + 3); ctx.closePath(); ctx.fill(); ctx.stroke(); };
    const ball = (cy, r = 2.6) => { ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); };
    if (shape === '2 cones up') { up(y - 10); up(y - 3); }
    else if (shape === '2 cones down') { down(y - 10); down(y - 3); }
    else if (shape === '2 cones base together') { up(y - 10); down(y - 3); }
    else if (shape === '2 cones point together') { down(y - 10); up(y - 3); }
    else if (shape === '2 spheres') { ball(y - 9); ball(y - 2); }
    else if (shape === 'sphere') ball(y - 3, 3);
    else if (shape === 'cylinder') { ctx.fillRect(x - 3, y - 7, 6, 7); ctx.strokeRect(x - 3, y - 7, 6, 7); }
    else if (/^cone/.test(shape)) up(y - 3);
    else if (shape === 'x-shape' || shape === 'cross') {
      ctx.strokeStyle = fill; ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (shape === 'cross') { ctx.moveTo(x, y - 8); ctx.lineTo(x, y); ctx.moveTo(x - 3.5, y - 5); ctx.lineTo(x + 3.5, y - 5); }
      else { ctx.moveTo(x - 3, y - 7); ctx.lineTo(x + 3, y - 1); ctx.moveTo(x + 3, y - 7); ctx.lineTo(x - 3, y - 1); }
      ctx.stroke();
    }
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
    // Buoy body by shape, leaning 20°, in its colours; topmark above; position circle at the base.
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(20 * RAD);
    const shape = b.shape ?? 'pillar';
    const H = buoyOutline(shape);
    paintBands(markColours(b), markPattern(b), H, shape === 'super-buoy' ? 16 : 11, P);
    buoyOutline(shape);
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.9; ctx.stroke();
    topmark(0, -H - 2, b, P);
    ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 1; ctx.stroke();
  }

  function beaconSymbol(x, y, b, P) {
    // Upright beacon: a stake for piles and stakes, a tapering tower for towers; colours as charted.
    ctx.save();
    ctx.translate(x, y);
    const tower = b.shape === 'tower' || b.shape === 'lattice';
    const H = 14, W = tower ? 6 : 2.6;
    ctx.beginPath();
    if (tower) { ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.lineTo(1.5, -H); ctx.lineTo(-1.5, -H); ctx.closePath(); }
    else ctx.rect(-1.3, -H, 2.6, H);
    paintBands(markColours(b), markPattern(b), H, W, P);
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3.5, 0); ctx.lineTo(3.5, 0); ctx.lineWidth = 1; ctx.stroke();
    topmark(0, -H - 2, b, P);
    ctx.restore();
  }

  /**
   * Sector light: the two sector limits as dashed legs and the sector as a
   * coloured arc around the light (S-52 style). Sector bearings are from
   * seaward, so the lit side of the light faces the reverse direction.
   */
  function sectorLight(x, y, light, P, view, k = 1) {
    const leg = 25 * MM * k, arcR = 20 * MM * k;
    const canvasAngle = (bearingFromLight) => (bearingFromLight - view.rot - 90) * RAD;
    ctx.save();
    for (const s of light.sectors) {
      const a0 = canvasAngle(s.from + 180);
      let a1 = canvasAngle(s.to + 180);
      if (a1 <= a0) a1 += Math.PI * 2;
      ctx.setLineDash([3, 3]); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const a of [a0, a1]) { ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * leg, y + Math.sin(a) * leg); }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(x, y, arcR, a0, a1); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, arcR, a0, a1); ctx.strokeStyle = P[LIGHT_TOKEN[s.colour] ?? 'CHMGD']; ctx.lineWidth = 2.4; ctx.stroke();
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

  function laneArrow(x, y, angleDeg, P) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * RAD);
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(7, -4); ctx.lineTo(2.5, -4); ctx.lineTo(2.5, 14); ctx.lineTo(-2.5, 14); ctx.lineTo(-2.5, -4); ctx.lineTo(-7, -4); ctx.closePath();
    ctx.strokeStyle = P.TRFCD; ctx.lineWidth = 1.2; ctx.setLineDash([3, 2]); ctx.stroke(); ctx.setLineDash([]);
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
    const S = st.settings, view = st.view;
    const P = PALETTES[S.palette] ?? PALETTES.day;
    const show = (layer) => layerVisible(layer, S);
    const ws = (e, n) => worldToScreen(view, w, h, e, n);
    const onScreen = ([x, y], m = 30) => x > -m && y > -m && x < w + m && y < h + m;
    const px = (v) => v * view.scale;   // CSS px → world units under the world transform

    screen();
    ctx.fillStyle = P.NODTA;
    ctx.fillRect(0, 0, w, h);

    worldTransform(view);
    const b = chart.bounds;
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.e0, b.n0, b.e1 - b.e0, b.n1 - b.n0);
    ctx.clip();

    // Depth areas: deepest first, each shallower contour painted over it.
    const levels = paths.levels;
    const safety = effectiveSafetyContour(S.safetyContour, levels);
    ctx.fillStyle = P[depthToken(levels[levels.length - 1], S, safety)];
    ctx.fillRect(b.e0, b.n0, b.e1 - b.e0, b.n1 - b.n0);
    for (let k = levels.length - 1; k >= 0; k--) {
      const drval1 = k > 0 ? levels[k - 1] : 0;
      ctx.fillStyle = P[depthToken(drval1, S, safety)];
      ctx.fill(paths.contour[levels[k]], 'evenodd');
    }
    if (S.shallowPattern) {
      // Shallow-water pattern (DIAMOND1-like): a diagonal hatch over water shallower than the safety contour.
      ctx.save();
      ctx.clip(paths.contour[safety], 'evenodd');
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
      ctx.strokeStyle = P.DEPCN; ctx.lineWidth = px(0.8);
      for (const l of levels) if (l !== safety) ctx.stroke(paths.contour[l]);
    }
    if (show('safetyContour')) {
      ctx.strokeStyle = P.DEPSC; ctx.lineWidth = px(2);
      ctx.stroke(paths.contour[safety]);
    }
    // Land and coastline.
    ctx.fillStyle = P.LANDA;
    ctx.fill(paths.land, 'evenodd');
    ctx.strokeStyle = P.CSTLN; ctx.lineWidth = px(1.2);
    ctx.stroke(paths.land);
    // Traffic separation (Base).
    if (show('tss')) {
      ctx.globalAlpha = 0.45; ctx.fillStyle = P.TRFCF; ctx.fill(paths.tssZones, 'evenodd'); ctx.globalAlpha = 1;
      ctx.strokeStyle = P.TRFCF; ctx.lineWidth = px(3); ctx.stroke(paths.tssLines);
      ctx.strokeStyle = P.TRFCD; ctx.lineWidth = px(1.4); ctx.setLineDash([px(8), px(5)]); ctx.stroke(paths.tssBoundaries); ctx.setLineDash([]);
    }
    if (show('anchorages')) {
      ctx.strokeStyle = P.CHMGF; ctx.lineWidth = px(1.3); ctx.setLineDash([px(9), px(4)]); ctx.stroke(paths.anchorages); ctx.setLineDash([]);
    }
    if (show('bridges')) {
      ctx.strokeStyle = P.CHGRD; ctx.lineWidth = px(4); ctx.lineCap = 'round'; ctx.stroke(paths.bridges); ctx.lineCap = 'butt';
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
      for (const lane of tss.lanes ?? []) {
        const L = lane.line;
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
    if (show('anchorages')) {
      for (const a of chart.anchorages ?? []) {
        const r = a.ring; let se = 0, sn = 0;
        for (let i = 0; i < r.length; i += 2) { se += r[i]; sn += r[i + 1]; }
        const p = ws(se / (r.length / 2), sn / (r.length / 2));
        if (onScreen(p)) anchorSymbol(p[0], p[1], P, 1.3);
      }
    }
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
        for (const s of chart.soundings) {
          if (s[3] < need) continue;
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
    if (show('aids')) {
      for (const bc of chart.beacons ?? []) { const p = ws(bc.e, bc.n); if (onScreen(p)) beaconSymbol(p[0], p[1], bc, P); }
      for (const bu of chart.buoys ?? []) { const p = ws(bu.e, bu.n); if (onScreen(p)) buoySymbol(p[0], p[1], bu, P); }
      for (const lm of chart.landmarks ?? []) { const p = ws(lm.e, lm.n); if (onScreen(p)) landmarkSymbol(p[0], p[1], P); }
    }
    if (show('lights')) {
      const describe = show('lightDescriptions') && view.scale < 25;
      for (const l of litAids) {
        const p = ws(l.e, l.n);
        if (!onScreen(p, l.light.sectors.length ? 25 * MM : 30)) continue;
        if (l.light.sectors.length) sectorLight(p[0], p[1], l.light, P, view);
        else lightFlare(p[0], p[1], LIGHT_TOKEN[l.light.colour] ?? 'CHMGD', P);
        if (describe) text(l.label, p[0] + 12, p[1] + 18, P.CHBLK, { size: 10 });
      }
    }
    if (show('names') && view.scale < 30) {
      for (const l of chart.lights ?? []) {
        if (!l.major || !l.name) continue;
        const p = ws(l.e, l.n);
        if (onScreen(p)) text(l.name, p[0] + 12, p[1] + 6, P.CHBLK, { size: 10, weight: 'italic' });
      }
    }
    if (S.graticule) drawGraticule(P, ws);

    // Route, targets, own ship, track and tools.
    if (st.route) drawRoute(st.route, P, ws, view);
    if (st.track?.length && st.pastTrack !== false) drawTrack(st.track, P, ws, st.time);
    if (st.targets) for (const t of st.targets) drawTarget(t, P, ws, view);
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
    const proj = area.projection, view = lastView;
    const steps = [0.25, 0.5, 1, 2, 5, 10, 30];   // minutes
    const mPerMin = NM;
    const step = steps.find((m) => (m * mPerMin) / view.scale > 110) ?? 60;
    const [la0, lo0] = proj.toLatLon(chart.bounds.e0, chart.bounds.n0), [la1, lo1] = proj.toLatLon(chart.bounds.e1, chart.bounds.n1);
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

  /**
   * Planned route (IEC 62288 look): XTD corridor as thin dashed lines, the
   * track solid when monitored and dashed while edited, waypoints as circles
   * with names, wheel-over marks across the track, leg courses at mid-leg and
   * route-check findings ringed.
   * @param {{route:object, samples:object[], active?:number, selected?:number, editing?:boolean, checks?:object[]}} r
   */
  function drawRoute(r, P, ws, view) {
    const { route, samples } = r;
    const colour = P.PLRTE;
    const rot = view.rot * RAD;
    // Corridor.
    ctx.strokeStyle = colour; ctx.lineWidth = 0.8; ctx.setLineDash([4, 4]); ctx.globalAlpha = 0.75;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      samples.forEach((p, i) => {
        const c = p.c * RAD, o = side * p.xtd;
        const [x, y] = ws(p.e + Math.cos(c) * o, p.n - Math.sin(c) * o);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Track.
    ctx.lineWidth = 2; ctx.setLineDash(r.editing ? [10, 5] : []);
    ctx.beginPath();
    samples.forEach((p, i) => { const [x, y] = ws(p.e, p.n); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
    // Wheel-over marks: a bar across the track where the turn begins.
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const t of route.turns) {
      if (!(t.r > 0)) continue;
      const c = route.legs[t.at - 1].course * RAD - rot;
      const [x, y] = ws(t.start.e, t.start.n);
      ctx.moveTo(x - Math.cos(c) * 9, y - Math.sin(c) * 9); ctx.lineTo(x + Math.cos(c) * 9, y + Math.sin(c) * 9);
    }
    ctx.stroke();
    // Leg courses at mid-leg.
    if (view.scale < 40) {
      route.legs.forEach((L, i) => {
        const a = route.waypoints[i], b = route.waypoints[i + 1];
        const [x, y] = ws((a.e + b.e) / 2, (a.n + b.n) / 2);
        if (L.length / view.scale > 90) text(`${String(Math.round(L.course) % 360).padStart(3, '0')}°`, x + 8, y - 6, colour, { size: 10 });
      });
    }
    // Waypoints.
    route.waypoints.forEach((wp, i) => {
      const [x, y] = ws(wp.e, wp.n);
      ctx.strokeStyle = colour; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
      if (i === r.active) { ctx.fillStyle = colour; ctx.fill(); }
      ctx.stroke();
      if (i === r.selected && r.editing) { ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke(); }
      if (view.scale < 60 || i === r.active) text(wp.name, x + 8, y + 12, colour, { size: 10 });
    });
    // Route-check findings.
    for (const f of r.checks ?? []) {
      const [x, y] = ws(f.e, f.n);
      ctx.strokeStyle = P.CHMGD; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
      text('!', x, y + 4, P.CHMGD, { size: 11, align: 'center', weight: 'bold' });
    }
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

  /** Sleeping AIS target: an isosceles triangle along the heading (a hull outline at large scale). */
  function drawTarget(t, P, ws, view) {
    const [x, y] = ws(t.e, t.n);
    if (x < -40 || y < -40 || x > w + 40 || y > h + 40) return;
    const a = (t.heading - view.rot) * RAD;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const L = t.ship.spec.L / view.scale, B = t.ship.spec.B / view.scale;
    ctx.strokeStyle = P.ARPAT; ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (L > 18) {
      ctx.moveTo(0, -L / 2); ctx.lineTo(B / 2, -L / 2 + B * 0.9); ctx.lineTo(B / 2, L / 2); ctx.lineTo(-B / 2, L / 2); ctx.lineTo(-B / 2, -L / 2 + B * 0.9); ctx.closePath();
    } else {
      ctx.moveTo(0, -11); ctx.lineTo(6, 8); ctx.lineTo(-6, 8); ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
  }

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
    if (span / view.scale < 30) { span = 10 * NM; ticks = 10; label = '10 NM'; }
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
    for (const l of litAids) if (l.kind === 'light') add(near(l.e, l.n, 16), { kind: 'Light', name: l.name ?? 'Light', detail: `${l.label} — ${describeLight(l.light)}` });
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
    for (const s of chart.soundings) add(near(s[0], s[1], 9), { kind: 'Sounding', name: `${s[2]} m`, detail: '' });
    out.sort((a, b) => a.d - b.d);
    const [e, n] = screenToWorld(view, w, h, x, y);
    const depth = -area.sample(e, n);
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
    // Drawn larger than on the chart (k ×) so the bands and topmarks can be read.
    // A tall mark with its topmark reaches about 32 px above its position and its flare 12 px below.
    const mark = entry.draw !== 'light';
    const k = Math.max(1, Math.min(w, h) / (mark ? 48 : 36));
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    const x = (mark ? w * 0.42 : w / 2) / k, y = (mark ? h * 0.7 : h / 2) / k;
    if (entry.draw === 'buoy') buoySymbol(x, y, entry.aid, P);
    else if (entry.draw === 'beacon') beaconSymbol(x, y, entry.aid, P);
    const rec = entry.record;
    if (rec?.sectors.length) {
      sectorLight(x, y, rec, P, { rot: 0 }, Math.min(w, h) / k / (52 * MM));
      ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fillStyle = P.CHBLK; ctx.fill();
    } else if (rec) lightFlare(x, y, LIGHT_TOKEN[rec.colour] ?? 'CHMGD', P);
    screen();
  }

  /**
   * A light's rhythm over one full cycle as a strip: lit steps in their
   * colour, eclipses dark, with a mark every second; `t` (s) moves a cursor.
   */
  function drawRhythm(character, paletteId = 'day', t = null) {
    resize();
    const P = PALETTES[paletteId] ?? PALETTES.day;
    screen();
    // Eclipses dark in every palette; the lit steps take the palette's own (dimmed at night) colours.
    ctx.fillStyle = '#0b1118';
    ctx.fillRect(0, 0, w, h);
    const cycle = character.cycle || 1, k = (w - 2) / cycle;
    let x = 1;
    for (const s of character.steps) {
      if (s.on) { ctx.fillStyle = P[COLOUR_TOKEN[s.colour] ?? 'CHMGD']; ctx.fillRect(x, 2, Math.max(1, s.d * k), h - 6); }
      x += s.d * k;
    }
    const ink = paletteId === 'night' ? 'rgba(200,210,220,0.45)' : 'rgba(230,238,245,0.9)';
    ctx.strokeStyle = ink; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let s = 0; s <= cycle + 1e-6; s += cycle > 30 ? 5 : 1) { const sx = 1 + s * k; ctx.moveTo(sx, h - 3); ctx.lineTo(sx, h); }
    ctx.stroke();
    if (t !== null) {
      const cx = 1 + (((t % cycle) + cycle) % cycle) * k;
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke();
    }
  }

  return {
    setArea, draw: drawWithView, pick, resize, drawSymbol, drawRhythm,
    get size() { return { w, h }; },
    toWorld: (view, x, y) => screenToWorld(view, w, h, x, y),
    toScreen: (view, e, n) => worldToScreen(view, w, h, e, n)
  };
}

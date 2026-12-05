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
  let chart = null, paths = null, area = null;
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

  function topmark(x, y, kind, category, P) {
    ctx.fillStyle = P.CHBLK;
    ctx.strokeStyle = P.CHBLK;
    ctx.lineWidth = 1;
    const up = (cy) => { ctx.beginPath(); ctx.moveTo(x - 3.5, cy + 3); ctx.lineTo(x + 3.5, cy + 3); ctx.lineTo(x, cy - 3); ctx.closePath(); ctx.fill(); };
    const down = (cy) => { ctx.beginPath(); ctx.moveTo(x - 3.5, cy - 3); ctx.lineTo(x + 3.5, cy - 3); ctx.lineTo(x, cy + 3); ctx.closePath(); ctx.fill(); };
    if (kind === 'cardinal') {
      if (category === 'north') { up(y - 10); up(y - 3); }
      else if (category === 'south') { down(y - 10); down(y - 3); }
      else if (category === 'east') { up(y - 10); down(y - 3); }
      else { down(y - 10); up(y - 3); }
    } else if (kind === 'isolated_danger') {
      for (const cy of [y - 9, y - 2]) { ctx.beginPath(); ctx.arc(x, cy, 2.6, 0, Math.PI * 2); ctx.fill(); }
    } else if (kind === 'safe_water') {
      ctx.fillStyle = P.CHRED; ctx.beginPath(); ctx.arc(x, y - 3, 3, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'special_purpose' || kind === 'special') {
      ctx.strokeStyle = P.CHYLW; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x - 3, y - 7); ctx.lineTo(x + 3, y - 1); ctx.moveTo(x + 3, y - 7); ctx.lineTo(x - 3, y - 1); ctx.stroke();
    }
  }

  function buoySymbol(x, y, b, P) {
    // Pillar buoy, leaning, with its colours in horizontal bands; position circle at the base.
    const colours = String(b.colours ?? (b.kind === 'cardinal' ? 'black;yellow' : b.kind === 'lateral' ? (b.category === 'port' ? 'red' : 'green') : 'yellow')).split(';');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(20 * RAD);
    const H = 15, W0 = 7, W1 = 3.5;
    const band = H / colours.length;
    colours.forEach((c, i) => {
      const y0 = -i * band, y1 = -(i + 1) * band;
      const wa = W0 + (W1 - W0) * (i / colours.length), wb = W0 + (W1 - W0) * ((i + 1) / colours.length);
      ctx.beginPath();
      ctx.moveTo(-wa / 2, y0); ctx.lineTo(wa / 2, y0); ctx.lineTo(wb / 2, y1); ctx.lineTo(-wb / 2, y1); ctx.closePath();
      ctx.fillStyle = P[COLOUR_TOKEN[c] ?? 'CHYLW'];
      ctx.fill();
    });
    ctx.beginPath(); ctx.moveTo(-W0 / 2, 0); ctx.lineTo(W0 / 2, 0); ctx.lineTo(W1 / 2, -H); ctx.lineTo(-W1 / 2, -H); ctx.closePath();
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.9; ctx.stroke();
    ctx.translate(0, -H - 2);
    topmark(0, 0, b.kind, b.category, P);
    ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 1; ctx.stroke();
  }

  function beaconSymbol(x, y, b, P) {
    const colours = String(b.colours ?? 'yellow').split(';');
    ctx.strokeStyle = P[COLOUR_TOKEN[colours[0]] ?? 'CHBLK'];
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 14); ctx.stroke();
    ctx.strokeStyle = P.CHBLK; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.stroke();
    topmark(x, y - 16, b.kind, b.category, P);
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
      const lit = [...(chart.lights ?? []), ...(chart.buoys ?? []).filter((x) => x.light).map((x) => ({ ...x.light, e: x.e, n: x.n })),
        ...(chart.beacons ?? []).filter((x) => x.light).map((x) => ({ ...x.light, e: x.e, n: x.n }))];
      for (const l of lit) {
        const p = ws(l.e, l.n);
        if (!onScreen(p)) continue;
        lightFlare(p[0], p[1], LIGHT_TOKEN[l.colour] ?? 'CHMGD', P);
        if (describe) text(`${l.chart}${l.range ? ` ${l.range}M` : ''}`, p[0] + 12, p[1] + 18, P.CHBLK, { size: 10 });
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

    // Targets, own ship, track and tools.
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
    for (const l of chart.lights ?? []) add(near(l.e, l.n, 16), { kind: 'Light', name: l.name ?? 'Light', detail: `${l.chart}${l.range ? `, range ${l.range} M` : ''}${l.height ? `, height ${l.height} m` : ''}` });
    for (const b of chart.buoys ?? []) add(near(b.e, b.n), { kind: `Buoy, ${b.kind.replace('_', ' ')}${b.category ? ` (${b.category})` : ''}`, name: b.name ?? '', detail: `${b.colours ?? ''}${b.light ? `, ${b.light.chart}` : ''}` });
    for (const b of chart.beacons ?? []) add(near(b.e, b.n), { kind: `Beacon, ${b.kind.replace('_', ' ')}${b.category ? ` (${b.category})` : ''}`, name: b.name ?? '', detail: `${b.colours ?? ''}${b.light ? `, ${b.light.chart}` : ''}` });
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

  return {
    setArea, draw: drawWithView, pick, resize,
    get size() { return { w, h }; },
    toWorld: (view, x, y) => screenToWorld(view, w, h, x, y),
    toScreen: (view, e, n) => worldToScreen(view, w, h, e, n)
  };
}

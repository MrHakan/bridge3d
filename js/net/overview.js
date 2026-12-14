/**
 * The instructor's station (M15d): the overview of the exercise's area with every ship on it, and
 * what the panel beside it shows of each seat's ship (its card) and of each run's debrief.
 *
 * The overview draws the area as the debrief's replay does (js/replay.js: its view, its chart layer,
 * its hull symbol), from the host's cards (session.js `cards()`) and the host's traffic.
 */
import { paintStatic, drawHull, replayPalette } from '../replay.js';
import { TELEGRAPH } from '../colreg/sim-core.js';
import { STEER_MODES } from '../steering.js';

const NM = 1852;
const KN = 0.514444;
const RAD = Math.PI / 180;
/** A ship's vector: where she will be in this many seconds at her course and speed over the ground. */
export const VECTOR_S = 360;
/** The view moves once a ship comes within this share of its size from an edge. */
export const EDGE = 0.08;
/**
 * The view shows at least this much across (m), and this much water round the ships (m), or this
 * share of their spread if more (so a fresh fit always holds them clear of EDGE).
 */
export const MIN_SPAN_M = 2 * NM, MARGIN_M = 0.6 * NM, MARGIN_SHARE = 0.15;
/** A click this close to a ship (px) picks her. */
const PICK_PX = 18;
const DEFAULT_SIZE = Object.freeze({ L: 100, B: 16 });

/**
 * The world box that holds every point (`e`, `n`), with a margin, at the canvas's aspect (w × h px):
 * a replay view (js/replay.js `replayView`) for these ships.
 */
export function fitView(points, w, h, { margin = MARGIN_M, min = MIN_SPAN_M } = {}) {
  let e0 = Infinity, n0 = Infinity, e1 = -Infinity, n1 = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.e) || !Number.isFinite(p.n)) continue;
    if (p.e < e0) e0 = p.e; if (p.e > e1) e1 = p.e;
    if (p.n < n0) n0 = p.n; if (p.n > n1) n1 = p.n;
  }
  if (!Number.isFinite(e0)) { e0 = -NM; e1 = NM; n0 = -NM; n1 = NM; }
  const m = Math.max(margin, MARGIN_SHARE * Math.max(e1 - e0, n1 - n0));
  e0 -= m; e1 += m; n0 -= m; n1 += m;
  const ce = (e0 + e1) / 2, cn = (n0 + n1) / 2;
  let we = Math.max(e1 - e0, min), wn = Math.max(n1 - n0, min);
  const aspect = Math.max(1, w) / Math.max(1, h);
  if (we / wn > aspect) wn = we / aspect; else we = wn * aspect;
  return { e0: ce - we / 2, n0: cn - wn / 2, scale: Math.max(1, w) / we, w, h };
}

/** Whether `view` shows every point at least `edge` of its size in from its sides. */
export function holds(view, points, edge = EDGE) {
  if (!view) return false;
  const we = view.w / view.scale, wn = view.h / view.scale;
  for (const p of points) {
    if (!Number.isFinite(p.e) || !Number.isFinite(p.n)) continue;
    const x = (p.e - view.e0) / we, y = (p.n - view.n0) / wn;
    if (x < edge || x > 1 - edge || y < edge || y > 1 - edge) return false;
  }
  return true;
}

const deg = (v) => `${String(Math.round(((v % 360) + 360) % 360) % 360).padStart(3, '0')}°`;
const side = (v) => { const r = Math.round(v); return r > 0 ? `S ${r}°` : r < 0 ? `P ${-r}°` : 'MID'; };
const TELEGRAPH_LABEL = new Map(TELEGRAPH.map((t) => [t.order, t.short]));

/** A seat's state as the panel names it. */
export const SEAT_WORDS = Object.freeze({ human: 'On the bridge', bot: 'Steered by the host', out: 'Out of the exercise' });

/**
 * A card's readouts as the panel shows them (strings): heading, speed and course over the ground,
 * rudder, telegraph, steering, under-keel clearance and the seat's state. A card with no ship yet
 * (before the exercise starts) reads dashes.
 */
export function cardReadout(c) {
  const has = Number.isFinite(c?.e);
  const k = c?.controls ?? null;
  const steer = k?.steerMode ? STEER_MODES[k.steerMode]?.label ?? k.steerMode.toUpperCase() : null;
  return {
    hdg: has && Number.isFinite(c.heading) ? deg(c.heading) : '—',
    sog: has && Number.isFinite(c.sog) ? `${(c.sog / KN).toFixed(1)} kn` : '—',
    cog: has && Number.isFinite(c.cog) && c.sog > 0.05 ? deg(c.cog) : '—',
    rudder: k && Number.isFinite(k.rudder) ? side(k.rudder) : '—',
    telegraph: k && Number.isFinite(k.telegraph) ? TELEGRAPH_LABEL.get(Math.round(k.telegraph)) ?? String(k.telegraph) : '—',
    steering: steer ? (k.steerMode === 'auto' && Number.isFinite(k.setHeading) ? `${steer} ${deg(k.setHeading)}` : steer) : '—',
    ukc: has && Number.isFinite(c.ukc) ? `${(Math.abs(c.ukc) < 0.05 ? 0 : c.ukc).toFixed(1)} m` : '—',
    // Her passage made good (a voyage with a plan), whole per cent; complete once her run is.
    made: has && Number.isFinite(c.made) ? (c.made >= 1 || (c.over && c.made > 0.995) ? 'Complete' : `${Math.floor(c.made * 100)}%`) : '—',
    state: SEAT_WORDS[c?.state] ?? String(c?.state ?? '—')
  };
}

/** A man overboard can be called on her ship: on the bridge (the instructor's own, or a trainee's), in the run. */
export const canMob = (c, { run = true, ended = false } = {}) =>
  run && !ended && !!c && c.state === 'human' && !c.over && (c.mob ?? 'idle') === 'idle';

const clock = (t) => [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t) % 60].map((v) => String(v).padStart(2, '0')).join(':');
const RESULT_WORDS = Object.freeze({
  success: 'Completed', collision: 'Collision', grounding: 'Grounding', aground: 'Grounding', left: 'Left the area',
  ended: 'Ended', 'mob-lost': 'Person lost', 'anchor-lost': 'Anchor lost'
});

/**
 * The instructor's debrief table: a row for each seat that has a ship, in seat order, with her run's
 * result and summary once her debrief has come (`debriefs`: seat → {result, sum}, as session.js keeps
 * them); `own` is the instructor's own ship's, made in this page.
 */
export function debriefTable(seats, debriefs, own = null) {
  const rows = [];
  for (const seat of seats) {
    const d = seat.mine ? own : debriefs?.get?.(seat.seat) ?? null;
    const sum = d?.sum ?? null;
    const crit = sum?.rows ?? [];
    const judged = crit.filter((r) => r.pass !== null);
    rows.push({
      seat: seat.seat, name: seat.name, mine: !!seat.mine, state: seat.state,
      done: !!d,
      result: d ? RESULT_WORDS[d.result.kind] ?? d.result.kind : seat.state === 'out' ? 'Out' : 'Under way',
      kind: d?.result.kind ?? null,
      text: d?.result.text ?? '',
      time: sum && Number.isFinite(sum.time) ? clock(sum.time) : '—',
      distance: sum && Number.isFinite(sum.distance) ? `${(sum.distance / NM).toFixed(2)} NM` : '—',
      closest: sum && Number.isFinite(sum.closest) ? `${(sum.closest / NM).toFixed(2)} NM` : '—',
      minUkc: sum && Number.isFinite(sum.minUkc) ? `${(Math.abs(sum.minUkc) < 0.05 ? 0 : sum.minUkc).toFixed(1)} m` : '—',
      score: judged.length ? `${judged.filter((r) => r.pass).length}/${judged.length}` : '—',
      criteria: crit
    });
  }
  return rows;
}

const DASH_BOT = [5, 3];
const DASH_TARGET = [3, 3];
const DASH_NONE = [];
const FONT_LABEL = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT_OWN = '700 11px system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT_OUT = 'italic 10.5px system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT_TARGET = '600 10.5px system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT_HUD = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
/** Text widths (px) by font, then text: measured once, so a draw makes no TextMetrics. */
const WIDTHS = new Map();
function textWidth(ctx, font, text) {
  let m = WIDTHS.get(font);
  if (!m) WIDTHS.set(font, m = new Map());
  let w = m.get(text);
  if (w === undefined) {
    ctx.font = font;
    w = ctx.measureText(text).width;
    if (m.size > 256) m.clear();
    m.set(text, w);
  }
  return w;
}
const FONT_NORTH = '700 9px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const SCALE_NM = [0.25, 0.5, 1, 2, 5];
const SCALE_LABEL = ['0.25 NM', '0.5 NM', '1 NM', '2 NM', '5 NM'];
const LBL_OX = [13, 13, -13, -13, 0, 0];
const LBL_OY = [-11, 13, -11, 13, -22, 24];
const LBL_ALIGN = ['left', 'left', 'right', 'right', 'center', 'center'];
const LBL_H = 14;

/** Corner target gate brackets around an instructor-placed target ship. */
function traceTargetBrackets(ctx, x, y, r, arm) {
  ctx.beginPath();
  ctx.moveTo(x - r, y - r + arm); ctx.lineTo(x - r, y - r); ctx.lineTo(x - r + arm, y - r);
  ctx.moveTo(x + r - arm, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x + r, y - r + arm);
  ctx.moveTo(x + r, y + r - arm); ctx.lineTo(x + r, y + r); ctx.lineTo(x + r - arm, y + r);
  ctx.moveTo(x - r + arm, y + r); ctx.lineTo(x - r, y + r); ctx.lineTo(x - r, y + r - arm);
}

/**
 * Place and draw a haloed ship label, avoiding earlier labels, nearby ship symbols and the North HUD.
 * Reuses slots in `boxes` so steady-state draws allocate nothing.
 */
function drawPlacedLabel(ctx, font, text, x, y, colour, C, cw, ch, boxes, count, seats, seatN, tgts, tgtN, alpha = 1, pad = 0) {
  if (!text) return count;
  const tw = textWidth(ctx, font, text);
  ctx.font = font;
  let bestLx = x + 13 + pad, bestLy = y - 11 - pad, bestAlign = 'left';
  let bestX0 = bestLx - 2, bestY0 = bestLy - LBL_H / 2, bestX1 = bestLx + tw + 2, bestY1 = bestLy + LBL_H / 2;
  let bestScore = Infinity;

  for (let k = 0; k < LBL_OX.length; k++) {
    const align = LBL_ALIGN[k];
    const ox = LBL_OX[k];
    const oy = LBL_OY[k];
    let lx = x + (ox > 0 ? ox + pad : ox < 0 ? ox - pad : 0);
    let ly = y + (oy > 0 ? oy + pad : oy < 0 ? oy - pad : 0);
    if (ly < 14) ly = 14;
    if (ly > ch - 36) ly = ch - 36;
    let bx0, bx1;
    if (align === 'left') { bx0 = lx - 2; bx1 = lx + tw + 2; }
    else if (align === 'right') { bx0 = lx - tw - 2; bx1 = lx + 2; }
    else { bx0 = lx - tw / 2 - 2; bx1 = lx + tw / 2 + 2; }
    const by0 = ly - LBL_H / 2, by1 = ly + LBL_H / 2;

    let score = 0;
    if (bx0 < 6 || bx1 > cw - 6) score += 100;
    if (bx0 < 38 && by0 < 48) score += 50;
    for (let j = 0; j < count; j++) {
      const b = boxes[j];
      // Text over text is unreadable: worse than text over a few hulls.
      if (!(bx1 < b.x0 || bx0 > b.x1 || by1 < b.y0 || by0 > b.y1)) score += 50;
    }
    for (let j = 0; j < seatN; j++) {
      const s = seats[j];
      if (s.x === x && s.y === y) continue;
      if (bx1 > s.x - 10 && bx0 < s.x + 10 && by1 > s.y - 10 && by0 < s.y + 10) score += 10;
    }
    for (let j = 0; j < tgtN; j++) {
      const t = tgts[j];
      if (t.x === x && t.y === y) continue;
      if (bx1 > t.x - 10 && bx0 < t.x + 10 && by1 > t.y - 10 && by0 < t.y + 10) score += 10;
    }
    if (score < bestScore) {
      bestScore = score;
      bestLx = lx; bestLy = ly; bestAlign = align;
      bestX0 = bx0; bestY0 = by0; bestX1 = bx1; bestY1 = by1;
      if (score === 0) break;
    }
  }

  if (count < boxes.length) {
    const b = boxes[count]; b.x0 = bestX0; b.y0 = bestY0; b.x1 = bestX1; b.y1 = bestY1;
  } else boxes.push({ x0: bestX0, y0: bestY0, x1: bestX1, y1: bestY1 });

  ctx.textAlign = bestAlign;
  if (alpha !== 1) ctx.globalAlpha = alpha;
  ctx.strokeStyle = C.sea;
  ctx.lineWidth = 3.6;
  ctx.strokeText(text, bestLx, bestLy);
  ctx.fillStyle = colour;
  ctx.fillText(text, bestLx, bestLy);
  if (alpha !== 1) ctx.globalAlpha = 1;
  return count + 1;
}

/** Corner HUD on the overview: North arrow (top-left) and NM scale bar (bottom-right). */
function drawOverviewHud(ctx, C, v, cw, ch) {
  // North arrow (top-left, clear of VHF at top-right and coach at top-centre).
  const nBoxX = 8.5, nBoxY = 8.5, nCx = 20.5;
  ctx.fillStyle = C.hudBg;
  ctx.fillRect(nBoxX, nBoxY, 24, 34);
  ctx.strokeStyle = C.hudBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(nBoxX, nBoxY, 24, 34);
  ctx.fillStyle = C.text;
  ctx.font = FONT_NORTH;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('N', nCx, 10.5);
  ctx.beginPath();
  ctx.moveTo(nCx, 21); ctx.lineTo(nCx + 4.5, 38.5); ctx.lineTo(nCx, 35.5); ctx.closePath();
  ctx.fillStyle = C.text;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(nCx, 21); ctx.lineTo(nCx - 4.5, 38.5); ctx.lineTo(nCx, 35.5); ctx.closePath();
  ctx.strokeStyle = C.muted;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Scale bar (bottom-right, clear of .ov-note at bottom-left).
  const nmPx = NM * v.scale;
  const idx = nmPx > 260 ? 0 : nmPx > 130 ? 1 : nmPx > 55 ? 2 : nmPx > 26 ? 3 : 4;
  const barW = SCALE_NM[idx] * nmPx;
  const sLabel = SCALE_LABEL[idx];
  const sLabW = Math.ceil(textWidth(ctx, FONT_HUD, sLabel));
  ctx.font = FONT_HUD;
  const sBoxW = Math.round(barW) + sLabW + 20;
  if (sBoxW + 210 > cw) return;
  const bx = Math.round(cw - sBoxW - 8) + 0.5;
  const by = Math.round(ch - 27) + 0.5;
  ctx.fillStyle = C.hudBg;
  ctx.fillRect(bx, by, sBoxW, 19);
  ctx.strokeStyle = C.hudBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, sBoxW, 19);
  const sx0 = bx + 6, sy0 = by + 11.5;
  const halfW = barW / 2;
  ctx.fillStyle = C.text;
  ctx.fillRect(sx0, sy0 - 2.5, halfW, 3);
  ctx.strokeStyle = C.text;
  ctx.lineWidth = 1;
  ctx.strokeRect(sx0, sy0 - 2.5, barW, 3);
  ctx.beginPath();
  ctx.moveTo(sx0, sy0 - 5); ctx.lineTo(sx0, sy0 + 0.5);
  ctx.moveTo(sx0 + halfW, sy0 - 4); ctx.lineTo(sx0 + halfW, sy0 + 0.5);
  ctx.moveTo(sx0 + barW, sy0 - 5); ctx.lineTo(sx0 + barW, sy0 + 0.5);
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(sLabel, sx0 + barW + 6, by + 9.5);
}

/**
 * The overview on `canvas`: `draw` once a frame it is shown (it copies the chart's layer in, drawn
 * again only when the view, the size or the theme changes), and `pick` names the seat whose ship is
 * under a point of it.
 */
export function createOverview(canvas) {
  const doc = canvas.ownerDocument;
  let view = null, layer = null, palette = null, area = null, route = null;
  let w = 0, h = 0;
  const points = [];   // the seats' ships, reused each draw
  const fitPts = [];   // the seats' ships and the instructor's targets: the view holds them all
  const placed = [];   // where each seat's ship was drawn (px), for pick
  const placedTargets = []; // where each instructor target was drawn (px), for pass-2 labels
  const labelBoxes = [];    // placed label rects (px), reused each draw for de-collision
  let used = 0;
  let usedTargets = 0;
  const api = {
    drawn: 0,
    get view() { return view; },
    /** Forget the view: the next draw fits it to the ships again. */
    reset() { view = null; },
    /**
     * @param {{area:object, cards:object[], traffic?:object[], route?:object, selected?:number|null}} o
     *   traffic: the host's ships (those of the seats are drawn from their cards)
     */
    draw({ area: a, cards, traffic = [], targets = [], route: r = null, selected = null }) {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
      if (!cw || !ch) return false;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      }
      points.length = 0;
      for (const c of cards) if (Number.isFinite(c.e)) points.push(c);
      fitPts.length = 0;
      for (const c of points) fitPts.push(c);
      for (const t of targets) if (Number.isFinite(t.e)) fitPts.push(t);
      let fresh = false;
      if (!view || view.w !== cw || view.h !== ch || !holds(view, fitPts)) { view = fitView(fitPts, cw, ch); fresh = true; }
      const C = replayPalette();
      if (fresh || C !== palette || a !== area || r !== route || w !== canvas.width || h !== canvas.height || !layer) {
        palette = C; area = a; route = r; w = canvas.width; h = canvas.height;
        layer ??= doc.createElement('canvas');
        layer.width = w; layer.height = h;
        const lctx = layer.getContext('2d');
        lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintStatic(lctx, { C, v: view, cw, ch, area: a, route: r });
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layer, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const v = view;
      const X = (e) => (e - v.e0) * v.scale, Y = (n) => v.h - (n - v.n0) * v.scale;

      // The traffic: small and quiet, no names (the seats' ships and instructor's targets are drawn separately).
      ctx.globalAlpha = 0.5;
      for (const t of traffic) {
        if (t.seat !== undefined || t.target || t.alive === false || !Number.isFinite(t.e)) continue;
        const x = X(t.e), y = Y(t.n);
        if (x < -40 || y < -40 || x > cw + 40 || y > ch + 40) continue;
        drawHull(ctx, v, x, y, t.heading ?? 0, t.spec?.L ?? DEFAULT_SIZE.L, t.spec?.B ?? DEFAULT_SIZE.B, C.shipFill, C.ship);
      }
      ctx.globalAlpha = 1;

      // Pass 1a: the instructor's targets — cased dotted vector with chevron tip, corner target brackets, hollow hull.
      usedTargets = 0;
      for (const t of targets) {
        if (!Number.isFinite(t.e)) continue;
        const x = X(t.e), y = Y(t.n);
        const hr = (t.heading ?? 0) * RAD;
        if ((t.sog ?? 0) > 0.05) {
          const run = t.sog * KN * VECTOR_S * v.scale;
          const dx = Math.sin(hr), dy = -Math.cos(hr);
          const vx = x + dx * run, vy = y + dy * run;
          ctx.beginPath();
          ctx.moveTo(x, y); ctx.lineTo(vx, vy);
          ctx.strokeStyle = C.sea; ctx.lineWidth = 3.2; ctx.globalAlpha = 0.55;
          ctx.setLineDash(DASH_NONE);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x, y); ctx.lineTo(vx, vy);
          ctx.strokeStyle = C.caution; ctx.lineWidth = 1.45; ctx.globalAlpha = 0.9;
          ctx.setLineDash(DASH_TARGET);
          ctx.stroke();
          ctx.setLineDash(DASH_NONE);

          if (run >= 6) {
            const bx = -dx * 5.5, by = -dy * 5.5;
            const px = -dy * 3.1, py = dx * 3.1;
            ctx.beginPath();
            ctx.moveTo(vx + bx + px, vy + by + py);
            ctx.lineTo(vx, vy);
            ctx.lineTo(vx + bx - px, vy + by - py);
            ctx.strokeStyle = C.sea; ctx.lineWidth = 3; ctx.globalAlpha = 0.55; ctx.stroke();
            ctx.strokeStyle = C.caution; ctx.lineWidth = 1.4; ctx.globalAlpha = 0.95; ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }

        const hullLen = Math.max(10, Math.min(34, (t.L ?? DEFAULT_SIZE.L) * v.scale));
        const br = Math.max(9.5, Math.min(18, hullLen / 2 + 3.5));
        traceTargetBrackets(ctx, x, y, br, 3.8);
        ctx.strokeStyle = C.sea; ctx.lineWidth = 2.8; ctx.globalAlpha = 0.65; ctx.stroke();
        ctx.strokeStyle = C.caution; ctx.lineWidth = 1.25; ctx.globalAlpha = 0.92; ctx.stroke();
        ctx.globalAlpha = 1;

        drawHull(ctx, v, x, y, t.heading ?? 0, t.L ?? DEFAULT_SIZE.L, t.B ?? DEFAULT_SIZE.B, C.shipFill, C.caution);

        if (usedTargets < placedTargets.length) { const pt = placedTargets[usedTargets]; pt.x = x; pt.y = y; pt.r = br; pt.name = t.name ?? ''; }
        else placedTargets.push({ x, y, r: br, name: t.name ?? '' });
        usedTargets++;
      }

      // Pass 1: vectors, hulls, and state / selection markers for the exercise's ships.
      used = 0;
      for (const c of points) {
        const x = X(c.e), y = Y(c.n);
        const out = c.state === 'out';
        const bot = c.state === 'bot';
        const sel = c.seat === selected;
        const colour = out ? C.muted : c.mine ? C.own : bot ? C.caution : C.text;

        if (!out && c.sog > 0.05) {
          const d = c.sog * VECTOR_S;
          const vx = X(c.e + d * Math.sin(c.cog * RAD));
          const vy = Y(c.n + d * Math.cos(c.cog * RAD));
          // Subtle dark casing keeps vectors readable over land, contours and water.
          ctx.beginPath();
          ctx.moveTo(x, y); ctx.lineTo(vx, vy);
          ctx.strokeStyle = C.sea; ctx.lineWidth = 3.2; ctx.globalAlpha = 0.55;
          ctx.setLineDash(DASH_NONE);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x, y); ctx.lineTo(vx, vy);
          ctx.strokeStyle = colour; ctx.lineWidth = c.mine ? 1.65 : 1.45; ctx.globalAlpha = 0.88;
          ctx.setLineDash(bot ? DASH_BOT : DASH_NONE);
          ctx.stroke();
          ctx.setLineDash(DASH_NONE);

          // 6-minute tip marker (filled for human, open for host-steered bot).
          ctx.beginPath();
          ctx.arc(vx, vy, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = bot ? C.sea : colour;
          ctx.fill();
          if (bot) { ctx.strokeStyle = colour; ctx.lineWidth = 1.2; ctx.stroke(); }
          ctx.globalAlpha = 1;
        }

        if (c.mine && !out) {
          ctx.beginPath();
          ctx.arc(x, y, 10.5, 0, Math.PI * 2);
          ctx.strokeStyle = C.own; ctx.lineWidth = 1; ctx.globalAlpha = 0.45; ctx.stroke();
          ctx.globalAlpha = 1;
        }

        if (bot) {
          // Hollow diamond marker distinguishes host-steered ships by shape as well as colour.
          ctx.beginPath();
          ctx.moveTo(x, y - 11); ctx.lineTo(x + 11, y); ctx.lineTo(x, y + 11); ctx.lineTo(x - 11, y); ctx.closePath();
          ctx.strokeStyle = C.sea; ctx.lineWidth = 2.6; ctx.globalAlpha = 0.65; ctx.stroke();
          ctx.strokeStyle = C.caution; ctx.lineWidth = 1.15; ctx.globalAlpha = 0.85; ctx.stroke();
          ctx.globalAlpha = 1;
        }

        if (out) ctx.globalAlpha = 0.55;
        drawHull(ctx, v, x, y, c.heading ?? 0, c.L ?? DEFAULT_SIZE.L, c.B ?? DEFAULT_SIZE.B, out ? C.shipFill : colour, sel ? C.warning : out ? C.muted : C.sea);
        if (out) {
          ctx.beginPath();
          ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5);
          ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5);
          ctx.strokeStyle = C.muted; ctx.lineWidth = 1.25; ctx.stroke();
          ctx.globalAlpha = 1;
        }

        if (sel) {
          ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2);
          ctx.strokeStyle = C.sea; ctx.lineWidth = 3.6; ctx.globalAlpha = 0.75; ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2);
          ctx.strokeStyle = C.warning; ctx.lineWidth = 1.6; ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x, y - 19); ctx.lineTo(x, y - 15);
          ctx.moveTo(x, y + 15); ctx.lineTo(x, y + 19);
          ctx.moveTo(x - 19, y); ctx.lineTo(x - 15, y);
          ctx.moveTo(x + 15, y); ctx.lineTo(x + 19, y);
          ctx.lineWidth = 1.4; ctx.stroke();
        }

        if (used < placed.length) { const p = placed[used]; p.seat = c.seat; p.x = x; p.y = y; }
        else placed.push({ seat: c.seat, x, y });
        used++;
      }

      // Pass 2: ship and target names above hulls and vectors, haloed and de-collided.
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      let usedLabels = 0;
      for (let i = 0; i < used; i++) {
        const c = points[i], p = placed[i];
        const out = c.state === 'out';
        const bot = c.state === 'bot';
        const sel = c.seat === selected;
        const colour = out ? C.muted : sel ? C.warning : c.mine ? C.own : bot ? C.caution : C.text;
        usedLabels = drawPlacedLabel(ctx, c.mine ? FONT_OWN : out ? FONT_OUT : FONT_LABEL, c.name, p.x, p.y, colour, C, cw, ch, labelBoxes, usedLabels, placed, used, placedTargets, usedTargets, out ? 0.7 : 1);
      }
      for (let i = 0; i < usedTargets; i++) {
        const pt = placedTargets[i];
        usedLabels = drawPlacedLabel(ctx, FONT_TARGET, pt.name, pt.x, pt.y, C.caution, C, cw, ch, labelBoxes, usedLabels, placed, used, placedTargets, usedTargets, 1, Math.max(0, pt.r - 8));
      }
      ctx.textAlign = 'left';
      ctx.lineJoin = 'miter';
      ctx.miterLimit = 10;

      drawOverviewHud(ctx, C, v, cw, ch);

      api.drawn++;
      return true;
    },
    /** Where (x, y) in CSS px of the canvas is in the area (m east and north), or null before a draw. */
    toWorld(x, y) {
      if (!view) return null;
      return { e: view.e0 + x / view.scale, n: view.n0 + (view.h - y) / view.scale };
    },
    /** The seat whose ship is drawn nearest to (x, y), in CSS px of the canvas, within a click of it. */
    pick(x, y) {
      let best = null, bd = PICK_PX;
      for (let i = 0; i < used; i++) {
        const p = placed[i], d = Math.hypot(p.x - x, p.y - y);
        if (d <= bd) { bd = d; best = p.seat; }
      }
      return best;
    }
  };
  return api;
}

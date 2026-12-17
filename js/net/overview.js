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
import { FAULTS } from '../faults.js';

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
/**
 * On the Mediterranean, ships may be hundreds of miles apart: the overview fits the focused ship
 * and those within MED_NEAR_M of her (at least MED_MIN_SPAN_M across), and draws ships outside
 * the view as directional markers at the edge.
 */
export const MED_NEAR_M = 20 * NM, MED_MIN_SPAN_M = 4 * NM;
const MED_FIT_OPTS = Object.freeze({ min: MED_MIN_SPAN_M });
/** A click this close to a ship (px) picks her. */
const PICK_PX = 18;
const DEFAULT_SIZE = Object.freeze({ L: 100, B: 16 });
const EDGE_PAD_X = 12, EDGE_PAD_TOP = 12, EDGE_PAD_BOTTOM = 38;
const MARKER_BH = 30, MARKER_MIN_BW = 64, MARKER_GAP = 12, MARKER_STACK_GAP = 4;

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

/** Formats a distance in nautical miles for an off-screen edge marker. */
export function formatDistanceNm(nm) {
  if (!Number.isFinite(nm) || nm < 0) return '—';
  return nm >= 10 ? `${Math.round(nm)} NM` : `${nm.toFixed(1)} NM`;
}

/**
 * Places an edge marker for a ship at world position `(e, n)` outside `view`.
 * Returns `null` when the ship lies inside `view`; otherwise populates and returns `out`
 * (reusing it when provided so per-frame draws allocate nothing) with the inset edge anchor
 * `(x, y)`, screen direction `angle` (radians from view centre towards the ship), `distNm`
 * from the view's centre, and the `edge` hit (`'left' | 'right' | 'top' | 'bottom'`).
 */
export function placeEdgeMarker(view, e, n, out = null) {
  if (!view || !Number.isFinite(e) || !Number.isFinite(n) || view.w <= 0 || view.h <= 0 || view.scale <= 0) return null;
  const sx = (e - view.e0) * view.scale;
  const sy = view.h - (n - view.n0) * view.scale;
  if (sx >= 0 && sx <= view.w && sy >= 0 && sy <= view.h) return null;
  const cx = view.w * 0.5, cy = view.h * 0.5;
  const ce = view.e0 + cx / view.scale;
  const cn = view.n0 + cy / view.scale;
  const distNm = Math.hypot(e - ce, n - cn) / NM;
  const dx = sx - cx, dy = sy - cy;
  const angle = Math.atan2(dy, dx);
  const minX = Math.min(EDGE_PAD_X, cx);
  const maxX = Math.max(view.w - EDGE_PAD_X, cx);
  const minY = Math.min(EDGE_PAD_TOP, cy);
  const maxY = Math.max(view.h - EDGE_PAD_BOTTOM, cy);
  const tx = dx > 1e-9 ? (maxX - cx) / dx : dx < -1e-9 ? (minX - cx) / dx : Infinity;
  const ty = dy > 1e-9 ? (maxY - cy) / dy : dy < -1e-9 ? (minY - cy) / dy : Infinity;
  const t = Math.min(tx, ty);
  let x = cx + t * dx;
  let y = cy + t * dy;
  const edge = tx <= ty ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'bottom' : 'top');
  if (x < minX) x = minX; else if (x > maxX) x = maxX;
  if (y < minY) y = minY; else if (y > maxY) y = maxY;
  // Stay clear of the top-left North arrow box.
  if (edge === 'top' && x < 44 && maxX >= 44) x = 44;
  else if (edge === 'left' && y < 52 && maxY >= 52) y = 52;
  const r = out ?? { x: 0, y: 0, angle: 0, distNm: 0, edge: '' };
  r.x = x; r.y = y; r.angle = angle; r.distNm = distNm; r.edge = edge;
  return r;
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
    // Her passage made good (a voyage with a plan), whole per cent; complete once she is at its end (1).
    made: has && Number.isFinite(c.made) ? (c.made >= 1 ? 'Complete' : `${Math.floor(c.made * 100)}%`) : '—',
    // The faults on her, short: what the instructor put on and has not cleared (a blackout ends itself).
    faults: c?.faults?.length ? c.faults.map((k) => FAULTS[k]?.short ?? k).join(' ') : '—',
    state: SEAT_WORDS[c?.state] ?? String(c?.state ?? '—')
  };
}

/** A fault can be put on her ship (or cleared): on the bridge (the instructor's own, or a trainee's), in the run. */
export const canFault = (c, { run = true, ended = false } = {}) => run && !ended && !!c && c.state === 'human' && !c.over;

/**
 * The instructor's fault menu: value → the fault (js/faults.js) and its options. A spoofed fix walks
 * off at the guide's rate to about 1.2 NM, or jumps 2.4 NM at once.
 */
export const FAULT_MENU = Object.freeze([
  Object.freeze({ value: 'steering', fault: 'steering', label: 'Steering control failure (NFU still works)' }),
  Object.freeze({ value: 'jam', fault: 'jam', label: 'Rudder jammed where it is' }),
  Object.freeze({ value: 'blackout', fault: 'blackout', label: 'Blackout' }),
  Object.freeze({ value: 'gnssLost', fault: 'gnssLost', label: 'GNSS lost' }),
  Object.freeze({ value: 'gnssSpoof', fault: 'gnssSpoof', label: 'GNSS spoofed: walks off 1.2 NM' }),
  Object.freeze({ value: 'gnssJump', fault: 'gnssSpoof', label: 'GNSS spoofed: jumps 2.4 NM', opts: Object.freeze({ offset: Object.freeze([-1800, 4100]), jump: true }) }),
  Object.freeze({ value: 'gyro', fault: 'gyro', label: 'Gyro drifting: 10° off at 2°/min' })
]);

/** A man overboard can be called on her ship: on the bridge (the instructor's own, or a trainee's), in the run. */
export const canMob = (c, { run = true, ended = false } = {}) =>
  run && !ended && !!c && c.state === 'human' && !c.over && (c.mob ?? 'idle') === 'idle';

const clock = (t) => [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t) % 60].map((v) => String(v).padStart(2, '0')).join(':');
const RESULT_WORDS = Object.freeze({
  success: 'Completed', collision: 'Collision', grounding: 'Grounding', aground: 'Grounding', left: 'Left the area',
  ended: 'Ended', 'mob-lost': 'Person lost', 'sar-lost': 'Search called off', 'anchor-lost': 'Anchor lost'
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

/** Draws a directional arrow centred at `(x, y)` pointing along `angle` (radians). */
function drawEdgeArrow(ctx, x, y, angle, fill, casing) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const tipX = x + ca * 6, tipY = y + sa * 6;
  const backX = x - ca * 4.5, backY = y - sa * 4.5;
  const notchX = x - ca * 1.8, notchY = y - sa * 1.8;
  const wingX = -sa * 4.6, wingY = ca * 4.6;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(backX + wingX, backY + wingY);
  ctx.lineTo(notchX, notchY);
  ctx.lineTo(backX - wingX, backY - wingY);
  ctx.closePath();
  ctx.strokeStyle = casing;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
}

/**
 * Lays out, de-collides and draws edge markers for distant Mediterranean ships.
 * Reuses the `markers` pool slots with zero per-frame allocations.
 */
/** The first of the markers before `i` that a badge at (bx, by, bw, bh) would touch, or −1. */
function markerHit(markers, i, bx, by, bw, bh) {
  for (let j = 0; j < i; j++) {
    const o = markers[j];
    if (bx < o.bx + o.bw + MARKER_STACK_GAP && bx + bw + MARKER_STACK_GAP > o.bx &&
        by < o.by + o.bh + MARKER_STACK_GAP && by + bh + MARKER_STACK_GAP > o.by) return j;
  }
  return -1;
}

function drawEdgeMarkers(ctx, markers, count, selected, C, cw, ch) {
  const maxBy = Math.max(10, ch - EDGE_PAD_BOTTOM - MARKER_BH);
  for (let i = 0; i < count; i++) {
    const m = markers[i];
    const c = m.card;
    const out = c.state === 'out';
    const font = c.mine ? FONT_OWN : out ? FONT_OUT : FONT_LABEL;
    const nameW = textWidth(ctx, font, c.name ?? '');
    const distW = textWidth(ctx, FONT_HUD, m.distText);
    const bw = Math.max(MARKER_MIN_BW, Math.ceil(Math.max(nameW, distW)) + 16);
    const bh = MARKER_BH;
    const edge = m.edge;
    let bx, by;
    if (edge === 'right') {
      bx = m.x - MARKER_GAP - bw;
      by = m.y - bh * 0.5;
      if (by < 10) by = 10; else if (by > maxBy) by = maxBy;
    } else if (edge === 'left') {
      bx = m.x + MARKER_GAP;
      by = m.y - bh * 0.5;
      const minLeftY = bx < 42 ? 48 : 10;
      if (by < minLeftY) by = minLeftY; else if (by > maxBy) by = maxBy;
    } else if (edge === 'top') {
      const minTopX = 42, maxTopX = Math.max(minTopX, cw - 10 - bw);
      bx = m.x - bw * 0.5;
      if (bx < minTopX) bx = minTopX; else if (bx > maxTopX) bx = maxTopX;
      by = m.y + MARKER_GAP;
    } else {
      const maxBotX = Math.max(10, cw - 10 - bw);
      bx = m.x - bw * 0.5;
      if (bx < 10) bx = 10; else if (bx > maxBotX) bx = maxBotX;
      by = m.y - MARKER_GAP - bh;
      if (by < 10) by = 10;
    }

    // Clear of every earlier marker (a corner's on the next edge too): along her edge, first onward (down or
    // right) past each one in the way; when that runs off the end, back from where she was (up or left).
    const vertical = edge === 'left' || edge === 'right';
    const lo = vertical ? (edge === 'left' && bx < 42 ? 48 : 10) : edge === 'top' ? 42 : 10;
    const hi = vertical ? maxBy : Math.max(lo, cw - 10 - bw);
    const start = vertical ? by : bx;
    let at = start;
    for (let j = markerHit(markers, i, bx, by, bw, bh); j >= 0 && at <= hi; j = markerHit(markers, i, vertical ? bx : at, vertical ? at : by, bw, bh)) {
      const o = markers[j];
      at = vertical ? o.by + o.bh + MARKER_STACK_GAP : o.bx + o.bw + MARKER_STACK_GAP;
    }
    if (at > hi) {
      at = start;
      for (let j = markerHit(markers, i, bx, by, bw, bh); j >= 0 && at > lo; j = markerHit(markers, i, vertical ? bx : at, vertical ? at : by, bw, bh)) {
        const o = markers[j];
        at = Math.max(lo, vertical ? o.by - bh - MARKER_STACK_GAP : o.bx - bw - MARKER_STACK_GAP);
      }
    }
    if (vertical) by = at; else bx = at;

    m.bx = Math.round(bx) + 0.5;
    m.by = Math.round(by) + 0.5;
    m.bw = bw;
    m.bh = bh;
    const ax = edge === 'left' ? m.bx - 7 : edge === 'right' ? m.bx + bw + 7 : m.bx + bw * 0.5;
    const ay = edge === 'top' ? m.by - 7 : edge === 'bottom' ? m.by + bh + 7 : m.by + bh * 0.5;
    m.ax = ax;
    m.ay = ay;
    m.hitX0 = Math.min(m.bx, ax - 10) - 4;
    m.hitY0 = Math.min(m.by, ay - 10) - 4;
    m.hitX1 = Math.max(m.bx + bw, ax + 10) + 4;
    m.hitY1 = Math.max(m.by + bh, ay + 10) + 4;
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < count; i++) {
    const m = markers[i];
    const c = m.card;
    const out = c.state === 'out';
    const bot = c.state === 'bot';
    const sel = c.seat === selected;
    const colour = out ? C.muted : sel ? C.warning : c.mine ? C.own : bot ? C.caution : C.text;
    const accent = out ? C.muted : sel ? C.warning : c.mine ? C.own : bot ? C.caution : C.own;
    if (out) ctx.globalAlpha = 0.72;

    // Directional arrow pointing towards the distant ship.
    drawEdgeArrow(ctx, m.ax, m.ay, m.angle, accent, C.sea);

    // Marker badge.
    ctx.fillStyle = C.hudBg;
    ctx.fillRect(m.bx, m.by, m.bw, m.bh);
    ctx.strokeStyle = sel ? C.warning : C.hudBorder;
    ctx.lineWidth = sel ? 1.5 : 1;
    ctx.strokeRect(m.bx, m.by, m.bw, m.bh);

    // Accent edge bar indicating the direction side and ship status.
    ctx.fillStyle = accent;
    if (m.edge === 'right') ctx.fillRect(m.bx + m.bw - 2.5, m.by, 2.5, m.bh);
    else if (m.edge === 'left') ctx.fillRect(m.bx, m.by, 2.5, m.bh);
    else if (m.edge === 'top') ctx.fillRect(m.bx, m.by, m.bw, 2.5);
    else ctx.fillRect(m.bx, m.by + m.bh - 2.5, m.bw, 2.5);

    const tx = m.edge === 'left' ? m.bx + 8 : m.bx + 6;
    ctx.font = c.mine ? FONT_OWN : out ? FONT_OUT : FONT_LABEL;
    ctx.fillStyle = colour;
    ctx.fillText(c.name ?? '', tx, m.by + 10);
    ctx.font = FONT_HUD;
    ctx.fillStyle = C.muted;
    ctx.fillText(m.distText, tx, m.by + 22);

    if (out) ctx.globalAlpha = 1;
  }
  ctx.lineJoin = 'miter';
}

/**
 * The overview on `canvas`: `draw` once a frame it is shown (it copies the chart's layer in, drawn
 * again only when the view, the size or the theme changes), and `pick` names the seat whose ship is
 * under a point of it.
 */
export function createOverview(canvas) {
  const doc = canvas.ownerDocument;
  let view = null, layer = null, palette = null, area = null, route = null, chartRev = -1;
  let focusSeat = null;
  let w = 0, h = 0;
  const points = [];   // the seats' ships, reused each draw
  const fitPts = [];   // the seats' ships and the instructor's targets: the view holds them all
  const placed = [];   // where each in-view seat's ship was drawn (px), for pick and pass-2 labels
  const placedTargets = []; // where each instructor target was drawn (px), for pass-2 labels
  const labelBoxes = [];    // placed label rects (px), reused each draw for de-collision
  const markers = [];       // off-screen Mediterranean ships' edge markers, reused each draw
  let used = 0;
  let usedTargets = 0;
  let usedMarkers = 0;
  const api = {
    drawn: 0,
    get view() { return view; },
    get markerCount() { return usedMarkers; },
    /** Forget the view and focus: the next draw fits it to the ships again. */
    reset() { view = null; focusSeat = null; },
    /** Focus the Mediterranean overview on `seat` (bringing her into view on the next draw). */
    focus(seat) { focusSeat = seat; view = null; },
    /** If `seat` is currently drawn as an off-screen edge marker, focus on her and return true. */
    focusIfOffscreen(seat) {
      for (let i = 0; i < usedMarkers; i++) {
        if (markers[i].seat === seat) { focusSeat = seat; view = null; return true; }
      }
      return false;
    },
    /** Snapshot of active edge marker `i` (for tests). */
    markerAt(i) {
      if (i < 0 || i >= usedMarkers) return null;
      const m = markers[i];
      return { seat: m.seat, x: m.x, y: m.y, ax: m.ax, ay: m.ay, angle: m.angle, distNm: m.distNm, distText: m.distText, edge: m.edge, bx: m.bx, by: m.by, bw: m.bw, bh: m.bh, hitX0: m.hitX0, hitY0: m.hitY0, hitX1: m.hitX1, hitY1: m.hitY1 };
    },
    /**
     * @param {{area:object, cards:object[], traffic?:object[], route?:object, selected?:number|null}} o
     *   traffic: the host's ships (those of the seats are drawn from their cards)
     */
    draw({ area: a, cards, traffic = [], targets = [], objects = [], route: r = null, selected = null }) {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
      if (!cw || !ch) return false;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      }
      const isMed = a?.id === 'med';
      points.length = 0;
      for (let i = 0; i < cards.length; i++) { const c = cards[i]; if (Number.isFinite(c.e)) points.push(c); }
      fitPts.length = 0;
      if (isMed) {
        let anchor = null;
        if (focusSeat !== null) {
          for (let i = 0; i < points.length; i++) if (points[i].seat === focusSeat) { anchor = points[i]; break; }
          if (!anchor) focusSeat = null;
        }
        if (!anchor) {
          for (let i = 0; i < points.length; i++) if (points[i].mine) { anchor = points[i]; break; }
          if (!anchor && points.length) anchor = points[0];
        }
        if (anchor) {
          for (let i = 0; i < points.length; i++) {
            const c = points[i];
            if (Math.hypot(c.e - anchor.e, c.n - anchor.n) <= MED_NEAR_M) fitPts.push(c);
          }
          for (let i = 0; i < targets.length; i++) {
            const t = targets[i];
            if (Number.isFinite(t.e) && Math.hypot(t.e - anchor.e, t.n - anchor.n) <= MED_NEAR_M) fitPts.push(t);
          }
        }
      } else {
        for (let i = 0; i < points.length; i++) fitPts.push(points[i]);
        for (let i = 0; i < targets.length; i++) { const t = targets[i]; if (Number.isFinite(t.e)) fitPts.push(t); }
      }
      let fresh = false;
      if (!view || view.w !== cw || view.h !== ch || !holds(view, fitPts)) {
        view = fitView(fitPts, cw, ch, isMed ? MED_FIT_OPTS : undefined);
        fresh = true;
      }
      const C = replayPalette();
      const rev = a?.chart?.rev ?? 0;
      if (fresh || C !== palette || a !== area || rev !== chartRev || r !== route || w !== canvas.width || h !== canvas.height || !layer) {
        palette = C; area = a; chartRev = rev; route = r; w = canvas.width; h = canvas.height;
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
      for (let i = 0; i < traffic.length; i++) {
        const t = traffic[i];
        if (t.seat !== undefined || t.target || t.alive === false || !Number.isFinite(t.e)) continue;
        const x = X(t.e), y = Y(t.n);
        if (x < -40 || y < -40 || x > cw + 40 || y > ch + 40) continue;
        drawHull(ctx, v, x, y, t.heading ?? 0, t.spec?.L ?? DEFAULT_SIZE.L, t.spec?.B ?? DEFAULT_SIZE.B, C.shipFill, C.ship);
      }
      ctx.globalAlpha = 1;

      // Pass 0: the instructor's drifting objects — a small cased diamond each.
      for (let i = 0; i < objects.length; i++) {
        const o = objects[i];
        const x = X(o.e), y = Y(o.n);
        if (x < -20 || y < -20 || x > cw + 20 || y > ch + 20) continue;
        ctx.beginPath();
        ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y); ctx.closePath();
        ctx.strokeStyle = C.sea; ctx.lineWidth = 3; ctx.globalAlpha = 0.6; ctx.stroke();
        ctx.strokeStyle = C.caution; ctx.lineWidth = 1.3; ctx.globalAlpha = 0.95; ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Pass 1a: the instructor's targets — cased dotted vector with chevron tip, corner target brackets, hollow hull.
      usedTargets = 0;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (!Number.isFinite(t.e)) continue;
        const x = X(t.e), y = Y(t.n);
        if (isMed && (x < -40 || y < -40 || x > cw + 40 || y > ch + 40)) continue;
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
      usedMarkers = 0;
      for (let i = 0; i < points.length; i++) {
        const c = points[i];
        const x = X(c.e), y = Y(c.n);
        if (isMed && (x < 0 || x > cw || y < 0 || y > ch)) {
          let m;
          if (usedMarkers < markers.length) m = markers[usedMarkers];
          else {
            m = { seat: 0, x: 0, y: 0, ax: 0, ay: 0, angle: 0, distNm: 0, distKey: NaN, distText: '', edge: '', bx: 0, by: 0, bw: 0, bh: 0, hitX0: 0, hitY0: 0, hitX1: 0, hitY1: 0, card: null };
            markers.push(m);
          }
          if (placeEdgeMarker(v, c.e, c.n, m)) {
            m.seat = c.seat;
            m.card = c;
            const dKey = m.distNm >= 10 ? Math.round(m.distNm) : -Math.round(m.distNm * 10);
            if (m.distKey !== dKey) { m.distKey = dKey; m.distText = formatDistanceNm(m.distNm); }
            usedMarkers++;
          }
          continue;
        }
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

        if (used < placed.length) { const p = placed[used]; p.seat = c.seat; p.x = x; p.y = y; p.card = c; }
        else placed.push({ seat: c.seat, x, y, card: c });
        used++;
      }

      // Pass 2: ship and target names above hulls and vectors, haloed and de-collided.
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      let usedLabels = 0;
      for (let i = 0; i < used; i++) {
        const p = placed[i], c = p.card;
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

      // Pass 3: off-screen Mediterranean ships as edge markers pointing towards them.
      if (usedMarkers > 0) drawEdgeMarkers(ctx, markers, usedMarkers, selected, C, cw, ch);

      drawOverviewHud(ctx, C, v, cw, ch);

      api.drawn++;
      return true;
    },
    /** Where (x, y) in CSS px of the canvas is in the area (m east and north), or null before a draw. */
    toWorld(x, y) {
      if (!view) return null;
      return { e: view.e0 + x / view.scale, n: view.n0 + (view.h - y) / view.scale };
    },
    /** The seat whose off-screen edge marker sits under `(x, y)` (CSS px), or null. */
    pickMarker(x, y) {
      // The last drawn is on top: it is the one under the pointer where any still overlap.
      for (let i = usedMarkers - 1; i >= 0; i--) {
        const m = markers[i];
        if (x >= m.hitX0 && x <= m.hitX1 && y >= m.hitY0 && y <= m.hitY1) return m.seat;
      }
      return null;
    },
    /** The seat whose ship (or edge marker) is drawn nearest to (x, y), in CSS px of the canvas, within a click of it. */
    pick(x, y) {
      let best = null, bd = PICK_PX;
      for (let i = 0; i < used; i++) {
        const p = placed[i], d = Math.hypot(p.x - x, p.y - y);
        if (d <= bd) { bd = d; best = p.seat; }
      }
      return best !== null ? best : api.pickMarker(x, y);
    }
  };
  return api;
}

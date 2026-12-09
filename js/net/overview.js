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
  const placed = [];   // where each seat's ship was drawn (px), for pick
  let used = 0;
  const api = {
    drawn: 0,
    get view() { return view; },
    /** Forget the view: the next draw fits it to the ships again. */
    reset() { view = null; },
    /**
     * @param {{area:object, cards:object[], traffic?:object[], route?:object, selected?:number|null}} o
     *   traffic: the host's ships (those of the seats are drawn from their cards)
     */
    draw({ area: a, cards, traffic = [], route: r = null, selected = null }) {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
      if (!cw || !ch) return false;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      }
      points.length = 0;
      for (const c of cards) if (Number.isFinite(c.e)) points.push(c);
      let fresh = false;
      if (!view || view.w !== cw || view.h !== ch || !holds(view, points)) { view = fitView(points, cw, ch); fresh = true; }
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

      // The traffic: small and faint, no names (the seats' ships are drawn from their cards).
      for (const t of traffic) {
        if (t.seat !== undefined || t.alive === false || !Number.isFinite(t.e)) continue;
        const x = X(t.e), y = Y(t.n);
        if (x < -40 || y < -40 || x > cw + 40 || y > ch + 40) continue;
        drawHull(ctx, v, x, y, t.heading ?? 0, t.spec?.L ?? DEFAULT_SIZE.L, t.spec?.B ?? DEFAULT_SIZE.B, C.shipFill, C.ship);
      }

      // The seats' ships: vector, hull, name.
      used = 0;
      ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';
      for (const c of points) {
        const x = X(c.e), y = Y(c.n);
        const out = c.state === 'out';
        const colour = out ? C.muted : c.mine ? C.own : c.state === 'bot' ? C.caution : C.text;
        if (!out && c.sog > 0.05) {
          const d = c.sog * VECTOR_S;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(X(c.e + d * Math.sin(c.cog * RAD)), Y(c.n + d * Math.cos(c.cog * RAD)));
          ctx.strokeStyle = colour; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.8; ctx.stroke(); ctx.globalAlpha = 1;
        }
        drawHull(ctx, v, x, y, c.heading ?? 0, c.L ?? DEFAULT_SIZE.L, c.B ?? DEFAULT_SIZE.B, out ? C.shipFill : colour, c.seat === selected ? C.warning : colour);
        if (c.seat === selected) {
          ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2);
          ctx.strokeStyle = C.warning; ctx.lineWidth = 1.5; ctx.stroke();
        }
        ctx.fillStyle = colour;
        ctx.fillText(c.name, x + 12, y - 10);
        if (used < placed.length) { const p = placed[used]; p.seat = c.seat; p.x = x; p.y = y; }
        else placed.push({ seat: c.seat, x, y });
        used++;
      }
      api.drawn++;
      return true;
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

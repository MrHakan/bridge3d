/* ==========================================================================
   Bridge 3D — the Zhoushan fishing fleet
   --------------------------------------------------------------------------
   The East China Sea off the Zhoushan archipelago, where thousands of
   fishing vessels work the shelf once the summer moratorium ends and China
   MSA charts collision warning zones where the coastal route crosses their
   grounds. Here, round own ship and topped up ahead of her as she goes:
     · pair trawlers: two vessels of a size some 200 m abeam towing one net
       between them, 400–500 m astern, at 3–4 kn (Ningbo MSA's guidance);
     · single trawlers at 4–6 kn, turning without warning at the end of
       short tows;
     · drift-netters lying to their nets, a kilometre and more of floats
       across the sea with a dan buoy at the end.
   They are vessels engaged in fishing (Rule 18): they hold their courses and
   leave it to her. Their sizes, speeds and numbers are this simulator's.
   ========================================================================== */

import { entity, placeAlong, clearOf, densityCount, weighted, between } from './colreg/sim-core.js';

const RAD = Math.PI / 180;

/** Exercise guide (this simulator's figures). */
export const FLEET_GUIDE = Object.freeze({
  /** Fleet vessels round her, by traffic density (light, moderate, heavy). */
  count: Object.freeze([36, 64, 110]),
  /** The fleet starts between these distances from her (m); new vessels join ahead of her from `join` out. */
  near: 1500, far: 10500, join: 7500,
  /** Room between one fleet group and any other vessel when it is placed (m). */
  clear: 450,
  /** The least depth a fleet vessel works in (m). */
  depth: 12,
  /** At the start, no fleet vessel's tow or net comes within this of her (m). */
  ownClear: 900
});

/** What the fleet is made of: pairs, single trawlers and drift-netters. */
const KINDS = [['pair', 3], ['trawl', 5], ['nets', 3]];
/**
 * Zhoushan's fishing ports, as their registration marks read in pinyin: Putuo, Daishan, Dinghai,
 * Shengsi and Zhoushan (Zhejiang). The hull numbers are this simulator's.
 */
const PORTS = ['ZHEPUYU', 'ZHEDAIYU', 'ZHEDINGYU', 'ZHESHENGYU', 'ZHEZHOUYU'];

/** A fleet vessel's name: her port's mark and a five-figure number. */
export const fleetName = (rng) => `${PORTS[Math.floor(rng() * PORTS.length)]} ${10000 + Math.floor(rng() * 90000)}`;

const dist2Seg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};

/**
 * The fleet for an area: `populate` round own ship at the start, `maintain` ahead of her as she
 * goes (the traffic retires vessels she has left behind).
 * @param {{water: (e: number, n: number) => boolean, guide?: object}} o
 *   `water`: whether a fleet vessel can work there (in the area, deep enough, not land)
 */
export function createFleet({ water, guide = FLEET_GUIDE }) {
  /** Whether a leg from a to b is all in water, and clear of `keep` ([e, n, r]) where given. */
  function legOK(a, b, keep) {
    if (keep && dist2Seg(keep, a, b) < keep[2]) return false;
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 250));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (!water(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
    }
    return true;
  }

  function make(ctx, add, o, gear) {
    const s = entity('trawler', ctx.rng, { mode: 'route', ...o });
    s.spec.name = fleetName(ctx.rng);
    add(s);
    s.fleet = true;
    // Engaged in fishing: she holds her course and leaves it to the others (Rule 18).
    s.holdsCourse = true;
    s.gear = gear;
    return s;
  }

  /** One fleet group at (e, n): a pair, a single trawler or a drift-netter. Returns how many vessels. */
  function place(ctx, add, e, n, keep = null) {
    const { rng } = ctx;
    if (!water(e, n) || !clearOf(ctx, e, n, guide.clear)) return 0;
    const kind = weighted(rng, KINDS);
    const h = rng() * 360, ux = Math.sin(h * RAD), uy = Math.cos(h * RAD);
    if (kind === 'pair') {
      // One tow line each, 200 m apart, the net between them.
      const leg = between(rng, 2600, 4400), L = between(rng, 28, 42), kn = between(rng, 3, 4), f = rng();
      const routes = [-1, 1].map((side) => {
        const oe = uy * 100 * side, on = -ux * 100 * side;
        return [[e - ux * leg / 2 + oe, n - uy * leg / 2 + on], [e + ux * leg / 2 + oe, n + uy * leg / 2 + on]];
      });
      if (!routes.every((r) => legOK(r[0], r[1], keep))) return 0;
      const net = between(rng, 400, 500);
      const pair = routes.map((route) => make(ctx, add,
        { L: L + between(rng, -1.5, 1.5), status: 'trawling', route, loop: 'pingpong', speedKn: kn },
        { kind: 'trawl', length: net }));
      pair[0].pair = pair[1].id; pair[1].pair = pair[0].id;
      for (const s of pair) placeAlong(s, f);
      return 2;
    }
    if (kind === 'trawl') {
      // Short tows, and a turn of 40° to 140° either way at the end of each.
      const route = [[e, n]];
      let c = h;
      for (let k = 0; k < 5; k++) {
        const [pe, pn] = route[k], leg = between(rng, 700, 1500);
        const next = [pe + Math.sin(c * RAD) * leg, pn + Math.cos(c * RAD) * leg];
        if (!legOK(route[k], next, keep)) break;
        route.push(next);
        c += (rng() < 0.5 ? -1 : 1) * between(rng, 40, 140);
      }
      if (route.length < 3) return 0;
      const s = make(ctx, add,
        { L: between(rng, 24, 38), status: 'trawling', route, loop: 'pingpong', speedKn: between(rng, 4, 6) },
        { kind: 'trawl', length: between(rng, 250, 350) });
      placeAlong(s, rng());
      return 1;
    }
    // A drift-netter lying stopped to her nets, streamed across the sea from her. She is at her
    // route's end at once; a pingpong with an endless dwell holds her there (a 'once' route would
    // retire her on the first step).
    const LIE = 1e9;
    const length = between(rng, 900, 1600), bearing = (h + 90) % 360;
    const to = [e + Math.sin(bearing * RAD) * length, n + Math.cos(bearing * RAD) * length];
    if (!legOK([e, n], to, keep)) return 0;
    const s = make(ctx, add,
      { L: between(rng, 20, 32), status: 'fishing', route: [[e, n], [e + ux * 20, n + uy * 20]], loop: 'pingpong', dwell: LIE, speedKn: 0, heading: h },
      { kind: 'nets', length, bearing });
    s.speed = s.targetSpeed = s.cruiseSpeed = 0;
    s.heading = h;
    // Not making way, with gear out more than 150 m: red over white, no sidelights or sternlight,
    // and the white light (by day a cone, apex up) for her outlying gear (Rule 26(c)(ii)).
    s.entryId = 'fishing-other-gear-150m';
    return 1;
  }

  return {
    guide,
    place,
    /** The fleet round her at the start, none of its gear within `ownClear` of her. */
    populate(ctx, own, add) {
      const target = densityCount(ctx.density, guide.count);
      const keep = [own.e, own.n, guide.ownClear];
      let made = 0;
      for (let tries = 0; made < target && tries < target * 10; tries++) {
        // Even over the ring between `near` and `far`.
        const r = Math.sqrt(between(ctx.rng, guide.near ** 2, guide.far ** 2)), a = ctx.rng() * 2 * Math.PI;
        made += place(ctx, add, own.e + r * Math.sin(a), own.n + r * Math.cos(a), keep);
      }
      return made;
    },
    /** Tops the fleet up ahead of her, a few groups at a time, within 75° of her heading. */
    maintain(ctx, own, add, ships) {
      const target = densityCount(ctx.density, guide.count);
      let have = 0;
      for (const s of ships) if (s.fleet && s.alive !== false) have++;
      for (let k = 0, made = 0; have + made < target && made < 4 && k < 12; k++) {
        const r = between(ctx.rng, guide.join, guide.far), a = ((own.heading ?? 0) + between(ctx.rng, -75, 75)) * RAD;
        made += place(ctx, add, own.e + r * Math.sin(a), own.n + r * Math.cos(a));
      }
    }
  };
}

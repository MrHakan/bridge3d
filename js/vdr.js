// Voyage data recorder (VDR) export and the bell book, from a run's record (js/exercise.js) and her
// orders (sim.js `encounters.orders`). No DOM: main.js downloads what these return.
//
// The VDR record follows what IEC 61996-1 has a VDR keep, as far as the simulator has it: date and time
// (UTC), position, speed (through the water and over the ground), heading, the bridge's audible alarms,
// rudder order and response, engine order and response, depth under the keel, and the other ships about
// her (her radar picture is not kept as images). Times are UTC from the run's start (the GMDSS clock).
// Not for an investigation: an exercise's record, in JSON.
import { telegraphEntry } from './colreg/sim-core.js';
import { formatLat, formatLon } from './chart/geo.js';

export const VDR_FORMAT = 'bridge3d-vdr';
export const VDR_VERSION = 1;

const two = (v) => String(v).padStart(2, '0');
/** Seconds of the day UTC as hh:mm:ss (past midnight, the next day's). */
export function utcText(sec) {
  const d = ((Math.floor(sec) % 86400) + 86400) % 86400;
  return `${two(Math.floor(d / 3600))}:${two(Math.floor(d / 60) % 60)}:${two(d % 60)}`;
}
const round = (v, k) => (Number.isFinite(v) ? Math.round(v * 10 ** k) / 10 ** k : null);

/**
 * The run as a VDR record (an object for JSON). `s` the session; `appVersion` and `areaId` say what made
 * it. Each sample: UTC, the run's time (s), position (°), heading (°T), STW and SOG (kn), helm order and
 * rudder (° + starboard), steering mode and the autopilot's set heading, the engine order (TELEGRAPH
 * order), net UKC (m), and the ships about her as [id, lat, lon, heading]. Each event: UTC, time, kind
 * (alert, ack, order, note, result), level and text.
 */
export function vdrRecord(s, { appVersion = '', areaId = '' } = {}) {
  const utc0 = s.utc0 ?? 0, rec = s.record, P = s.projection;
  const ll = (e, n) => {
    if (!P) return [null, null];
    const [lat, lon] = P.toLatLon(e, n);
    return [round(lat, 6), round(lon, 6)];
  };
  const traffic = (a) => {
    const out = [];
    for (let i = 0; i + 3 < a.length; i += 4) out.push([a[i], ...ll(a[i + 1], a[i + 2]), a[i + 3]]);
    return out;
  };
  const spec = s.own.spec;
  return {
    format: VDR_FORMAT, version: VDR_VERSION, app: appVersion,
    ship: { label: s.shipLabel ?? null, name: spec.name ?? null, L: spec.L, B: round(spec.B, 1), T: round(spec.T, 2) },
    area: areaId, seed: s.seed ?? null, options: { ...(s.options ?? {}) },
    utcStart: utcText(utc0 + rec.start),
    result: s.result ? { kind: s.result.kind, text: s.result.text } : null,
    samples: rec.samples.map((x) => {
      const [lat, lon] = ll(x.e, x.n);
      return {
        utc: utcText(utc0 + x.t), t: round(x.t, 1), lat, lon, hdg: round(x.hdg, 1), stw: round(x.stw, 2), sog: round(x.sog, 2),
        helm: round(x.helm, 1), rudder: round(x.rudder, 1), steer: x.steer, set: x.set === null ? null : round(x.set, 1),
        telegraph: x.telegraph, ukc: x.ukc === null ? null : round(x.ukc, 2), traffic: traffic(x.traffic ?? [])
      };
    }),
    ships: [...rec.ships].map(([id, v]) => ({ id, name: v.name ?? null, L: v.L, B: round(v.B, 1) })),
    events: rec.events.map((e) => ({
      utc: utcText(utc0 + e.t), t: round(e.t, 1), kind: e.kind, ...(e.level ? { level: e.level } : {}), ...(e.id ? { id: e.id } : {}), text: e.text
    }))
  };
}

/**
 * The bell book: each engine order the bridge gave, in UTC, with the order before it, her speed over the
 * ground and her position at the time (the nearest sample at or before it). The first line is the order
 * she started the run on.
 */
export function bellBook(s, { areaLabel = '' } = {}) {
  const utc0 = s.utc0 ?? 0, rec = s.record, P = s.projection;
  const orders = (s.encounters?.orders ?? []).filter((o) => o.kind === 'engine');
  const at = (t) => rec.at(t);
  const pos = (x) => (x && P ? (() => { const [lat, lon] = P.toLatLon(x.e, x.n); return `${formatLat(lat, 2)} ${formatLon(lon, 2)}`; })() : '');
  const sog = (x) => (x && Number.isFinite(x.sog) ? x.sog.toFixed(1).padStart(6) : '     —');
  const label = (o) => telegraphEntry(o).label;
  const col = (v, w) => String(v).padEnd(w);
  const head = `${col('UTC', 10)}${col('ORDER', 18)}${col('FROM', 18)}${'SOG kn'.padStart(6)}  POSITION`;
  const first = rec.samples[0] ?? null;
  const start = orders.length ? orders[0].from : first?.telegraph ?? s.own.telegraph;
  const t0 = first?.t ?? 0;
  const lines = [
    `BELL BOOK  ${s.shipLabel ?? ''}${areaLabel ? `, ${areaLabel}` : ''}`.trimEnd(),
    `Run start ${utcText(utc0 + t0)} UTC. Engine orders from the bridge telegraph, times UTC.${s.result ? ` Result: ${s.result.text}` : ''}`,
    '',
    head,
    '-'.repeat(head.length + 24),
    `${col(utcText(utc0 + t0), 10)}${col(label(start), 18)}${col('(run start)', 18)}${sog(first)}  ${pos(first)}`
  ];
  for (const o of orders) {
    const x = at(o.time);
    lines.push(`${col(utcText(utc0 + o.time), 10)}${col(label(o.value), 18)}${col(label(o.from), 18)}${sog(x)}  ${pos(x)}`);
  }
  lines.push('', `${orders.length} engine order${orders.length === 1 ? '' : 's'}.`);
  return lines.join('\n') + '\n';
}

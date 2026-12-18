// The blind inquiry file (#122): a run with the names and the scores taken out, for a class to look at the
// replay and say which rules applied and which failed before the rubric is shown. No DOM: main.js downloads
// what `blindRecord` returns and js/blind-viewer.js opens what `readBlind` gives back.
//
// Kept: the area (to draw its chart), own ship's size, the planned route, own ship's track with her heading,
// speeds, helm, rudder and engine order, the other ships' tracks and sizes, the helm and engine orders, and the
// alerts the bridge had with when they were acknowledged. Taken out: every ship's name (the others become
// Ship A, Ship B …, in the order they were first seen; own ship is "own ship"), the ships' own ids, the
// exercise's mode and seed, the result, the criteria and encounter scores, and the coach's notes, which judge.
// Positions stay in the area's metres: the file opens only on the area it was made on.
import { telegraphEntry } from './colreg/sim-core.js';
import { createRecorder } from './exercise.js';

export const BLIND_FORMAT = 'bridge3d-blind';
export const BLIND_VERSION = 1;
/** The Mediterranean moves its frame along the voyage (js/rebase.js): her metres there are no one area's. */
export const canBlind = (s) => !!s?.record?.samples?.length && s.area?.id !== 'med';

const round = (v, k = 0) => (Number.isFinite(v) ? Math.round(v * 10 ** k) / 10 ** k : null);

/** Ship A … Z, then AA, AB … */
export function shipLabel(i) {
  let s = '', k = i;
  do { s = String.fromCharCode(65 + (k % 26)) + s; k = Math.floor(k / 26) - 1; } while (k >= 0);
  return `Ship ${s}`;
}

const helmWords = (deg) => (deg === 0 ? 'Midships' : `${deg > 0 ? 'Starboard' : 'Port'} ${Math.abs(deg)}°`);
/** An order as the bridge gave it (sim.js `encounters.orders`). */
export function orderText(o) {
  if (o.kind === 'engine') return `Engine: ${telegraphEntry(o.value).label}`;
  if (o.kind === 'helm') return `Helm: ${o.label ?? helmWords(o.value)}`;
  return o.label ?? `${o.kind} ${o.value}`;
}

/**
 * The run as a blind inquiry file (an object for JSON). `s` the session, `route` her planned route (the
 * ECDIS's, `{waypoints: [{e, n}]}`); `names` any more names to take out of the alerts' words (a multiplayer
 * exercise's other bridges).
 */
export function blindRecord(s, { appVersion = '', areaId = s.area?.id ?? '', route = null, names = [] } = {}) {
  const rec = s.record;
  // The other ships numbered in the order they were first seen.
  const ids = new Map();
  for (const x of rec.samples) for (let i = 0; i < x.traffic.length; i += 4) if (!ids.has(x.traffic[i])) ids.set(x.traffic[i], ids.size + 1);
  // Each name she met, in any case (AIS gives them in capitals), longest first so that a name inside another
  // goes after it.
  const swap = new Map();
  const add = (name, label) => {
    const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
    if (key.length > 1 && !swap.has(key)) swap.set(key, label);
  };
  add(s.own?.spec?.name, 'own ship');
  add(s.shipLabel, 'own ship');
  for (const [id, n] of ids) add(rec.ships.get(id)?.name, shipLabel(n - 1));
  for (const t of s.traffic?.ships ?? []) if (ids.has(t.id)) add(t.spec?.name, shipLabel(ids.get(t.id) - 1));
  for (const n of names) add(n, 'a ship');
  const order = [...swap.keys()].sort((a, b) => b.length - a.length);
  const any = order.length ? new RegExp(order.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi') : null;
  const clean = (text) => (any ? String(text ?? '').replace(any, (m) => swap.get(m.toLowerCase())) : String(text ?? ''));
  const events = [];
  for (const o of s.encounters?.orders ?? []) events.push({ t: round(o.time, 1), kind: 'order', text: orderText(o) });
  for (const e of rec.events) {
    if (e.kind === 'order') events.push({ t: round(e.t, 1), kind: 'order', text: clean(e.text) });
    else if (e.kind === 'alert' || e.kind === 'ack') events.push({ t: round(e.t, 1), kind: e.kind, ...(e.level ? { level: e.level } : {}), text: clean(e.text) });
  }
  events.sort((a, b) => a.t - b.t);
  const spec = s.own?.spec ?? {};
  return {
    format: BLIND_FORMAT, version: BLIND_VERSION, app: appVersion, area: areaId,
    own: { L: spec.L, B: round(spec.B, 1) },
    route: (route?.waypoints ?? []).map((w) => [round(w.e), round(w.n)]),
    end: round(s.result?.time ?? s.time, 1),
    samples: rec.samples.map((x) => {
      const traffic = [];
      for (let i = 0; i < x.traffic.length; i += 4) traffic.push(ids.get(x.traffic[i]), round(x.traffic[i + 1]), round(x.traffic[i + 2]), round(x.traffic[i + 3]));
      return {
        t: round(x.t, 1), e: round(x.e, 1), n: round(x.n, 1), hdg: round(x.hdg, 1), stw: round(x.stw, 2), sog: round(x.sog, 2),
        helm: round(x.helm, 1), rudder: round(x.rudder, 1), steer: x.steer, telegraph: x.telegraph, traffic
      };
    }),
    ships: [...ids].map(([id, n]) => { const v = rec.ships.get(id) ?? {}; return [n, shipLabel(n - 1), round(v.L, 1), round(v.B, 1)]; }),
    events
  };
}

/** The error a file that is not a blind inquiry file (or is one this version cannot read) throws. */
export class BlindError extends Error {}

/**
 * A blind inquiry file read back (the parsed JSON): the area's id, a recorder (js/exercise.js) holding its
 * samples, ships and alerts for js/replay.js, own ship's size, the route as js/replay.js takes it, and the
 * events (orders, alerts, acknowledgements) for the list.
 */
export function readBlind(data) {
  if (data?.format !== BLIND_FORMAT) throw new BlindError('This is not a blind replay file (Blind replay, under Voyage data recorder in a run\'s debrief).');
  if (!(data.version <= BLIND_VERSION)) throw new BlindError('This blind replay file is from a newer bridge3d: reload the page for the new version.');
  if (!Array.isArray(data.samples) || !data.samples.length) throw new BlindError('This blind replay file holds no track.');
  const record = createRecorder();
  for (const x of data.samples) record.samples.push({ ...x, traffic: Array.isArray(x.traffic) ? x.traffic : [] });
  for (const [id, name, L, B] of data.ships ?? []) record.ships.set(id, { name, L, B });
  const events = (data.events ?? []).filter((e) => Number.isFinite(e?.t) && typeof e.text === 'string');
  // The replay marks the alerts along own track from its record's events.
  for (const e of events) if (e.kind !== 'order') record.events.push({ t: e.t, kind: e.kind, text: e.text, ...(e.level ? { level: e.level } : {}) });
  record.total = record.events.length;
  const waypoints = (data.route ?? []).filter((w) => Array.isArray(w) && w.length === 2).map(([e, n]) => ({ e, n }));
  return {
    areaId: String(data.area ?? ''), app: data.app ?? '', record, events,
    own: { L: data.own?.L ?? 100, B: data.own?.B ?? 16 },
    route: waypoints.length > 1 ? { waypoints } : null
  };
}

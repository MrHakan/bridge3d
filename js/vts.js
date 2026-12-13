/* ==========================================================================
   Bridge 3D — VTS reporting (no DOM)
   --------------------------------------------------------------------------
   A vessel traffic service's sectors, each with its VHF working channel, and
   the reports a ship gives them: a call point report on the sector's channel
   at the start of the watch and at every change of sector, then a listening
   watch on that channel. The sector answers on its channel; a report on
   another sector's channel is sent on to the right one. Heard and sent
   through the GMDSS station's VHF RT (js/gmdss/dsc.js).

   Sectors and channels: the Turkish Straits VTS user's guide, §4 (Istanbul
   VTS: Türkeli 11, Kandilli 12, Kadıköy 13, Marmara 14; Çanakkale VTS:
   Gelibolu 11, Nara 12, Kumkale 13), with its sector limits. The limit
   between Kandilli and Kadıköy is the 15 July Martyrs' Bridge, here its
   charted line. Reports at every change of sector, to the new sector, are
   the guide's call point reports (§2.5). The time given for a report and the
   share of the watch are this simulator's.
   ========================================================================== */

import { dscPos } from './gmdss/dsc.js';

export const VTS_GUIDE = Object.freeze({
  reportS: 180,        // a call point report within 3 minutes of the start or of entering a sector
  watchShare: 0.9,     // the RT on the sector's channel 90 % of the watch after the first report was due
  replyS: [8, 15]      // the sector answers after this many seconds
});

export const VTS_DRILLS = Object.freeze({
  off: 'Off',
  reports: "Sector reports: a call point report to the Turkish Straits VTS on each sector's channel"
});

const dm = (d, m) => d + m / 60;

/**
 * Each centre's sectors from north to south. `south` is the sector's southern limit, a line or a
 * polyline drawn so that the sector to its north lies on its right; the last sector has none.
 */
const CENTRES = Object.freeze({
  istanbul: {
    name: 'ISTANBUL VTS',
    sectors: [
      // Anadolu Kavağı Cape to Dikilitaş Light.
      { name: 'TURKELI', ch: 11, south: [[dm(41, 10.71), dm(29, 5.19)], [dm(41, 10.97), dm(29, 4.73)]] },
      // The 15 July Martyrs' Bridge, Beylerbeyi to Ortaköy (the chart's bridge line).
      { name: 'KANDILLI', ch: 12, south: [[41.0401, 29.0401], [41.0511, 29.0286]] },
      { name: 'KADIKOY', ch: 13, south: [[dm(40, 52.5), dm(29, 13.8)], [dm(40, 48.5), dm(29, 9.0)], [dm(40, 50.3), dm(28, 52.0)], [dm(40, 55.1), dm(28, 43.4)], [dm(40, 58.2), dm(28, 43.4)]] },
      { name: 'MARMARA', ch: 14 }
    ]
  },
  canakkale: {
    name: 'CANAKKALE VTS',
    sectors: [
      { name: 'GELIBOLU', ch: 11, south: [[dm(40, 20.15), dm(26, 39.75)], [dm(40, 21.56), dm(26, 37.65)]] },
      { name: 'NARA', ch: 12, south: [[dm(40, 5.7), dm(26, 21.75)], [dm(40, 6.8), dm(26, 20.2)]] },
      { name: 'KUMKALE', ch: 13 }
    ]
  }
});

/** The areas with a VTS to report to. */
export const VTS_AREAS = Object.freeze(Object.keys(CENTRES));

const RAD = Math.PI / 180;

/** Whether a position lies south of a limit (on the left of its nearest segment). */
function southOf(line, lat, lon) {
  const k = Math.cos(lat * RAD);
  let best = Infinity, side = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [aLat, aLon] = line[i], [bLat, bLon] = line[i + 1];
    const dx = (bLon - aLon) * k, dy = bLat - aLat;
    const px = (lon - aLon) * k, py = lat - aLat;
    const u = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(px - u * dx, py - u * dy);
    if (d < best) { best = d; side = dx * py - dy * px; }
  }
  return side > 0;
}

/** The sector of an area's VTS a position lies in, or null where there is none. */
export function vtsSector(areaId, lat, lon) {
  const c = CENTRES[areaId];
  if (!c) return null;
  return c.sectors.find((s) => !s.south || !southOf(s.south, lat, lon));
}

const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/**
 * @param {object} o
 * @param {string} [o.areaId]
 * @param {'off'|'reports'} [o.mode]
 * @param {{lat:number, lon:number}} o.at  her position at the start
 * @param {object} o.dsc  the VHF set (its RT channel, what she sends and hears)
 * @param {number} [o.seed]
 */
export function createVts({ areaId = '', mode = 'off', at, dsc, seed = 1, record = null, clock = () => 0, over = () => false }) {
  const centre = CENTRES[areaId];
  if (!centre || mode !== 'reports' || !dsc) return null;
  let rng = (seed ^ 0x7f5) >>> 0;
  const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
  const note = (text) => record?.event(clock(), 'note', `VTS: ${text}`);
  const timers = [];
  const vts = {
    drill: true, centre: centre.name, sectors: centre.sectors.map(({ name, ch }) => ({ name, ch })),
    sector: null, visits: [], watch: { on: 0, total: 0 }, rev: 0, step
  };
  const enter = (s) => {
    vts.sector = s;
    vts.visits.push({ name: s.name, ch: s.ch, enteredAt: clock(), reportAt: null, ident: false, elsewhere: 0 });
    vts.rev++;
  };
  enter(vtsSector(areaId, at.lat, at.lon));

  // The handset's ready text: a call point report to the sector she is in.
  dsc.vtsTemplate = () => `SECTOR ${vts.sector.name} SECTOR ${vts.sector.name}, THIS IS ${dsc.id.name}, CALL SIGN ${dsc.id.callSign}. CALL POINT REPORT, POSITION ${dscPos(dsc.nav.lat, dsc.nav.lon)}. OVER.`;
  dsc.vtsLabel = () => `Report to SECTOR ${vts.sector.name}`;

  dsc.listeners.push((m) => {
    const sector = centre.sectors.find((s) => s.ch === m.ch);
    const t = plain(m.text), name = plain(dsc.id.name);
    if (!sector || !t.includes(name) || !/SECTOR|VTS/.test(t)) return;
    const cur = vts.sector, v = vts.visits.at(-1);
    const reply = (from, text) => timers.push({ at: clock() + VTS_GUIDE.replyS[0] + rand() * (VTS_GUIDE.replyS[1] - VTS_GUIDE.replyS[0]), fn: () => dsc.hear(`SECTOR ${from.name}`, text, { ch: from.ch }) });
    if (sector === cur) {
      if (v.reportAt === null) {
        v.reportAt = clock();
        v.ident = t.includes(plain(dsc.id.callSign)) || m.text.replace(/\D/g, '').includes(dsc.id.mmsi);
        note(`call point report to SECTOR ${cur.name} on channel ${cur.ch}.`);
      }
      reply(cur, `${dsc.id.name}, SECTOR ${cur.name}. ROGER, REPORT RECEIVED. KEEP LISTENING WATCH ON CHANNEL ${cur.ch}. OUT.`);
    } else {
      v.elsewhere++;
      note(`a report on channel ${sector.ch} (SECTOR ${sector.name}) while in SECTOR ${cur.name}.`);
      reply(sector, `${dsc.id.name}, SECTOR ${sector.name}. YOU ARE IN SECTOR ${cur.name}. CALL SECTOR ${cur.name} ON CHANNEL ${cur.ch}. OUT.`);
    }
    vts.rev++;
  });

  function step(dt, { lat, lon } = {}) {
    if (over()) return;
    const t = clock();
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= t) { const [x] = timers.splice(i, 1); x.fn(); }
    if (Number.isFinite(lat)) {
      const s = vtsSector(areaId, lat, lon);
      if (s && s !== vts.sector) { note(`entered SECTOR ${s.name} (channel ${s.ch}).`); enter(s); }
    }
    // The listening watch, from when the first report was due (or given).
    const first = vts.visits[0];
    if (first.reportAt !== null || t - first.enteredAt >= VTS_GUIDE.reportS) {
      vts.watch.total += dt;
      if (dsc.channel === vts.sector.ch) vts.watch.on += dt;
    }
  }
  return vts;
}

/** The briefing's task line. */
export function vtsTask(vts) {
  if (!vts?.drill) return '';
  const s = vts.sector;
  return `Report to ${vts.centre}: she is in SECTOR ${s.name}, working channel ${s.ch}. At the GMDSS station (6), put the VHF RT on the sector's channel and give a call point report (her name, call sign and position) within ${VTS_GUIDE.reportS / 60} minutes; report again on the new sector's channel within ${VTS_GUIDE.reportS / 60} minutes of every change of sector, and keep the RT on the sector's channel. The sectors: ${vts.sectors.map((x) => `${x.name} ${x.ch}`).join(', ')}.`;
}

/** The debrief's rows: a report for each sector she was in, and the listening watch. */
export function vtsRows(vts, { over = false, time = 0 } = {}) {
  if (!vts?.drill) return [];
  const G = VTS_GUIDE;
  const rows = vts.visits.map((v, i) => {
    const late = v.reportAt !== null && v.reportAt - v.enteredAt > G.reportS;
    const ok = v.reportAt !== null && !late && v.ident;
    const due = time - v.enteredAt > G.reportS;
    return {
      id: `vts-report-${i + 1}`,
      label: `Call point report to SECTOR ${v.name} on channel ${v.ch} within ${G.reportS / 60} minutes of ${i ? 'entering the sector' : 'the start'}, with her name and call sign`,
      pass: ok ? true : v.reportAt !== null || due ? false : null,
      value: v.reportAt === null
        ? `${due ? 'Not reported' : over ? 'The run ended before the report was due' : 'Not yet reported'}${v.elsewhere ? `; ${v.elsewhere} call${v.elsewhere > 1 ? 's' : ''} on another sector's channel` : ''}`
        : `Reported after ${Math.round(v.reportAt - v.enteredAt)} s${v.ident ? '' : ', without her call sign or MMSI'}`,
      at: v.enteredAt
    };
  });
  const w = vts.watch, share = w.total ? w.on / w.total : 0;
  rows.push({
    id: 'vts-watch',
    label: `Listening watch on the sector's channel: the RT on it ${Math.round(G.watchShare * 100)} % of the time or more after the first report was due`,
    pass: w.total < 60 ? null : !over ? null : share >= G.watchShare,
    value: w.total ? `${Math.round(share * 100)} % of ${mmss(w.total)}` : 'Not yet started',
    at: vts.visits[0].enteredAt
  });
  return rows;
}

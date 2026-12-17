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
   share of the watch, and the report at the start of the watch, are this
   simulator's.

   The Strait of Gibraltar's GIBREP (IMO MSC.300(87)): ships report on
   crossing the area's limits, eastbound to TANGIER TRAFFIC on channel 69 at
   005°58′W, westbound to TARIFA TRAFFIC on channel 10 at 005°15′W, and keep
   watch on that channel through the area. Outside it there is none to
   report to.

   The Singapore Strait's part of STRAITREP (IMO MSC.73(69); the MPA's
   VTIS): sector 7 to VTIS WEST on channel 73, east of 103°44.5′E sector 8
   to VTIS CENTRAL on 14, east of 104°02.1′E sector 9 to VTIS EAST on 10;
   a report on crossing into each, a listening watch on its channel.

   The Dover Strait's CALDOVREP (IMO MSC.85(70); MGN 364): south-west-bound
   ships report to DOVER COASTGUARD on channel 11 not later than crossing
   the line from North Foreland (51°23′N 001°27′E) to the French–Belgian
   border (51°05′N 002°33′E); north-east-bound ships to GRIS NEZ TRAFFIC on
   channel 13 before the line from the Royal Sovereign light tower through
   the Bassurelle buoy to the French coast; a listening watch through the
   area.
   ========================================================================== */

import { dscPos, parsePos } from './gmdss/dsc.js';

export const VTS_GUIDE = Object.freeze({
  reportS: 180,        // a call point report within 3 minutes of the start or of entering a sector
  posNm: 1,            // the position reported within 1 NM of hers
  watchShare: 0.9,     // the RT on the sector's channel 90 % of the watch (not while a report is due, nor on 16 with distress traffic)
  replyS: [8, 15]      // the sector answers after this many seconds
});

export const VTS_DRILLS = Object.freeze({
  off: 'Off',
  reports: "Reports: a call point report on each VTS sector's or reporting station's channel (Turkish Straits VTS, GIBREP, STRAITREP)"
});

const dm = (d, m) => d + m / 60;

/**
 * Each centre's sectors in order (north to south in the Turkish Straits, west to east at Gibraltar
 * and Singapore). A ship reporting system (`system`: GIBREP, STRAITREP) has stations, not sectors,
 * and its own task line (`task`).
 * `south` is the limit after the sector, a line or a polyline drawn so that the sector lies on its
 * right; the last sector has none. The side test takes the nearest segment's side: right for turns
 * under 90° (Kadıköy's limit turns by 56°, 28° and 54°); a limit with a sharper turn would need a
 * crossing count instead. A sector answers as `call` (SECTOR and its name by default); one without
 * a channel has no station to report to; `back` is the station of a ship that enters the sector
 * across its own limit (from the sector after it), and `where` what the station tells a ship on
 * the wrong channel.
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
  },
  gibraltar: {
    name: 'GIBREP', system: 'GIBREP',
    task: (s) => `Report to GIBREP, the Strait of Gibraltar's reporting system: eastbound, on crossing 005°58′W, report to TANGIER TRAFFIC on channel 69 (westbound ships report to TARIFA TRAFFIC on channel 10 at 005°15′W) within ${VTS_GUIDE.reportS / 60} minutes: her name and position. At the GMDSS station (6), put the VHF RT on the station's channel and keep it there through the area, to 005°15′W.${s.ch ? ` She is in the area: report to ${callOf(s)} on channel ${s.ch}.` : ''}`,
    sectors: [
      { name: 'ATLANTIC', ch: null, south: [[36.5, -dm(5, 58)], [35.5, -dm(5, 58)]] },
      {
        name: 'TANGIER', call: 'TANGIER TRAFFIC', ch: 69, where: 'EASTBOUND, YOU REPORT TO TANGIER TRAFFIC',
        limit: '005°58′W', south: [[36.5, -dm(5, 15)], [35.5, -dm(5, 15)]],
        back: { name: 'TARIFA', call: 'TARIFA TRAFFIC', ch: 10, where: 'WESTBOUND, YOU REPORT TO TARIFA TRAFFIC', limit: '005°15′W' }
      },
      { name: 'MEDITERRANEAN', ch: null }
    ]
  },
  dover: {
    name: 'CALDOVREP', system: 'CALDOVREP',
    task: (s) => `Report to CALDOVREP, the Dover Strait's mandatory reporting system: south-west-bound, report to DOVER COASTGUARD on channel 11 not later than crossing the line from North Foreland to the French–Belgian border (north-east-bound ships report to GRIS NEZ TRAFFIC on channel 13), within ${VTS_GUIDE.reportS / 60} minutes: her name and position. At the GMDSS station (6), put the VHF RT on the station's channel and keep it there through the strait.${s.ch ? ` She is in the area: report to ${callOf(s)} on channel ${s.ch}.` : ''}`,
    sectors: [
      { name: 'NORTH SEA', ch: null, south: [[dm(51, 5), dm(2, 33)], [dm(51, 23), dm(1, 27)]] },
      {
        name: 'DOVER', call: 'DOVER COASTGUARD', ch: 11, where: 'SOUTH-WEST-BOUND, YOU REPORT TO DOVER COASTGUARD',
        limit: 'the North Foreland line',
        // The western limit: the French coast, the Bassurelle buoy (50°32.8′N 000°57.8′E), the Royal Sovereign light tower.
        south: [[50.40, 1.58], [dm(50, 32.8), dm(0, 57.8)], [dm(50, 43.4), dm(0, 26.1)]],
        back: { name: 'GRIS NEZ', call: 'GRIS NEZ TRAFFIC', ch: 13, where: 'NORTH-EAST-BOUND, YOU REPORT TO GRIS NEZ TRAFFIC', limit: 'the Royal Sovereign line' }
      },
      { name: 'ENGLISH CHANNEL', ch: null }
    ]
  },
  singapore: {
    name: 'STRAITREP', system: 'STRAITREP',
    task: (s) => `Report to STRAITREP, the Straits of Malacca and Singapore's reporting system, on each sector's VTIS channel within ${VTS_GUIDE.reportS / 60} minutes of the start and of crossing into the sector: her name and position. Sector 7 to VTIS WEST on channel 73; across 103°44.5′E, sector 8 to VTIS CENTRAL on 14; across 104°02.1′E, sector 9 to VTIS EAST on 10. At the GMDSS station (6), keep the VHF RT on the sector's channel. She is in ${s.name}: report to ${callOf(s)} on channel ${s.ch}.`,
    sectors: [
      { name: 'SECTOR 7', call: 'VTIS WEST', ch: 73, where: 'YOU ARE IN SECTOR 7 OF STRAITREP', south: [[1.5, dm(103, 44.5)], [0.9, dm(103, 44.5)]] },
      { name: 'SECTOR 8', call: 'VTIS CENTRAL', ch: 14, where: 'YOU ARE IN SECTOR 8 OF STRAITREP', limit: '103°44.5′E', south: [[1.5, dm(104, 2.1)], [0.9, dm(104, 2.1)]] },
      { name: 'SECTOR 9', call: 'VTIS EAST', ch: 10, where: 'YOU ARE IN SECTOR 9 OF STRAITREP', limit: '104°02.1′E' }
    ]
  }
});

/** The areas with a VTS to report to. */
export const VTS_AREAS = Object.freeze(Object.keys(CENTRES));

/**
 * The name the area's VTS centre answers to on the air ('ISTANBUL VTS'; for a reporting system, its
 * first station's, 'TANGIER TRAFFIC'), or null where there is none.
 */
export function vtsName(areaId) {
  const c = CENTRES[areaId];
  if (!c) return null;
  return c.system ? c.sectors.find((x) => x.call)?.call ?? c.name : c.name;
}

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

/** Whether her track from a to b crosses a limit (its ends drawn out a quarter, to the shore beyond). */
function crosses(line, a, b) {
  const k = Math.cos(a.lat * RAD);
  const xy = ([lat, lon]) => [lon * k, lat];
  const pts = line.map(xy);
  if (pts.length === 2) {
    const [[x0, y0], [x1, y1]] = pts, ex = (x1 - x0) / 4, ey = (y1 - y0) / 4;
    pts[0] = [x0 - ex, y0 - ey]; pts[1] = [x1 + ex, y1 + ey];
  }
  const [px, py] = [a.lon * k, a.lat], [qx, qy] = [b.lon * k, b.lat];
  const side = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  for (let i = 0; i + 1 < pts.length; i++) {
    const [[ax, ay], [bx, by]] = [pts[i], pts[i + 1]];
    if (side(ax, ay, bx, by, px, py) !== side(ax, ay, bx, by, qx, qy) && side(px, py, qx, qy, ax, ay) !== side(px, py, qx, qy, bx, by)) return true;
  }
  return false;
}

/** The sector of an area's VTS a position lies in (each limit drawn on as a line), or null where there is none. */
export function vtsSector(areaId, lat, lon) {
  const c = CENTRES[areaId];
  if (!c) return null;
  return c.sectors.find((s) => !s.south || !southOf(s.south, lat, lon));
}

/**
 * The channel to keep at the start: the sector's, or outside a reporting area the station she
 * reports to next (Tangier's 69 west of the GIBREP area); null where there is no VTS.
 */
export function vtsChannel(areaId, lat, lon) {
  const c = CENTRES[areaId], s = vtsSector(areaId, lat, lon);
  if (!s) return null;
  return s.ch ?? c.sectors.slice(c.sectors.indexOf(s)).find((x) => x.ch)?.ch ?? null;
}

/** How a station answers and is called: SECTOR and its name in the Turkish Straits. */
const callOf = (s) => s.call ?? `SECTOR ${s.name}`;

const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const distNm = (a, b) => Math.hypot((b.lat - a.lat) * 60, (b.lon - a.lon) * 60 * Math.cos(((a.lat + b.lat) / 2) * RAD));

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
  const stations = centre.sectors.flatMap((s) => [s, s.back].filter((x) => x?.ch));
  const vts = {
    drill: true, centre: centre.name, system: centre.system ?? null,
    sectors: stations.map((s) => ({ name: s.name, ch: s.ch, call: callOf(s) })),
    sector: null, visits: [], watch: { on: 0, total: 0 }, rev: 0, step
  };
  // The sector she is in (its index in the centre's list) and the station she reports to there.
  let idx = -1;
  const changed = () => { vts.rev++; dsc.rev++; };
  const enter = (s, i) => {
    idx = i;
    // At the start she has crossed no limit.
    if (s.ch) vts.visits.push({ name: s.name, ch: s.ch, call: callOf(s), limit: vts.sector ? s.limit ?? null : null, enteredAt: clock(), leftAt: null, reportAt: null, calls: 0, elsewhere: 0 });
    vts.sector = s;
    changed();
  };
  {
    const s = vtsSector(areaId, at.lat, at.lon);
    enter(s, centre.sectors.indexOf(s));
  }
  let last = { lat: at.lat, lon: at.lon };
  const visit = () => (vts.sector.ch ? vts.visits.at(-1) : null);

  // The handset's ready text: a call point report to the sector she is in (none where there is no station).
  dsc.vtsTemplate = () => (vts.sector.ch ? `${callOf(vts.sector)} ${callOf(vts.sector)}, THIS IS ${dsc.id.name}, CALL SIGN ${dsc.id.callSign}. ${vts.system ? `${vts.system} REPORT` : 'CALL POINT REPORT'}, POSITION ${dscPos(dsc.nav.lat, dsc.nav.lon)}. OVER.` : '');
  dsc.vtsLabel = () => `Report to ${callOf(vts.sector)}`;

  dsc.listeners.push((m) => {
    const station = stations.find((s) => s.ch === m.ch);
    const t = plain(m.text);
    if (!station || !(t.includes(callOf(station)) || /SECTOR|VTS|TRAFFIC|GIBREP|STRAITREP/.test(t))) return;
    const cur = vts.sector, v = visit(), name = plain(dsc.id.name);
    const reply = (from, text) => timers.push({ at: clock() + VTS_GUIDE.replyS[0] + rand() * (VTS_GUIDE.replyS[1] - VTS_GUIDE.replyS[0]), fn: () => dsc.hear(callOf(from), text, { ch: from.ch }) });
    const caller = t.includes(name) ? dsc.id.name : 'STATION CALLING';
    if (!v) {
      // Outside the reporting area: nothing to report yet.
      note(`a call on channel ${station.ch} (${callOf(station)}) outside the ${centre.name} area.`);
      reply(station, `${caller}, ${callOf(station)}. YOU ARE OUTSIDE THE ${centre.name} AREA. REPORT ON ENTERING IT. OUT.`);
    } else if (station !== cur) {
      v.elsewhere++;
      note(`a call on channel ${station.ch} (${callOf(station)}) while in ${vts.system ? `${callOf(cur)}'s watch` : callOf(cur)}.`);
      reply(station, `${caller}, ${callOf(station)}. ${cur.where ?? `YOU ARE IN ${callOf(cur)}`}. CALL ${callOf(cur)} ON CHANNEL ${cur.ch}. OUT.`);
    } else {
      // A call point report (the guide's Annex 4): her name and her position, to this sector.
      const pos = parsePos(t);
      const missing = [!t.includes(name) && 'your name', !(pos && distNm(pos, dsc.nav) <= VTS_GUIDE.posNm) && 'your position'].filter(Boolean);
      const named = t.includes(callOf(cur)) || t.includes(centre.name);
      if (!missing.length && named) {
        if (v.reportAt === null) { v.reportAt = clock(); note(`${vts.system ? 'report' : 'call point report'} to ${callOf(cur)} on channel ${cur.ch}.`); }
        reply(cur, `${dsc.id.name}, ${callOf(cur)}. ROGER, REPORT RECEIVED. KEEP LISTENING WATCH ON CHANNEL ${cur.ch}. OUT.`);
      } else {
        if (v.reportAt === null) v.calls++;
        reply(cur, `${caller}, THIS IS ${callOf(cur)}. GO AHEAD${missing.length ? ` WITH ${missing.join(' AND ').toUpperCase()}` : ''}. OVER.`);
      }
    }
    vts.rev++;
  });

  /**
   * Into the sector at index i across a limit (`back`: from the sector after it, to its `back` station
   * where it has one); back into the last one within its reporting time, that visit goes on.
   */
  function move(i, back) {
    const s0 = centre.sectors[i], s = back && s0.back ? s0.back : s0;
    const v = visit(), prev = vts.visits.at(-1 - (v ? 1 : 0));
    if (v && prev && prev.name === s.name && v.reportAt === null && clock() - v.enteredAt < VTS_GUIDE.reportS) {
      vts.visits.pop();
      prev.leftAt = null;
      idx = i;
      vts.sector = s;
      note(`back in ${callOf(s)} (channel ${s.ch}).`);
      changed();
      return;
    }
    if (v) v.leftAt = clock();
    // Into a sector of a system that covers the whole area, or into a system's area from outside it.
    const into = centre.sectors.every((x) => x.ch) ? s.name : `the ${centre.name} area`;
    note(s.ch ? `entered ${vts.system ? `${into} across ${s.limit}: report to ${callOf(s)}` : callOf(s)} (channel ${s.ch}).` : `left the ${centre.name} area.`);
    enter(s, i);
  }

  function step(dt, { lat, lon } = {}) {
    if (over()) return;
    const t = clock();
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= t) { const [x] = timers.splice(i, 1); x.fn(); }
    if (Number.isFinite(lat)) {
      // A sector changes where her track crosses its limit, not by the side of a line drawn on across the land.
      const here = { lat, lon }, i = idx;
      const down = centre.sectors[i].south && crosses(centre.sectors[i].south, last, here);
      const up = i > 0 && crosses(centre.sectors[i - 1].south, last, here);
      if (down) move(i + 1, false);
      else if (up) move(i - 1, true);
      last = here;
    }
    // The listening watch: not while a report is due (she has its time to change channel), nor on 16 once
    // there is distress traffic (one RT: the distress comes first). None outside the reporting area.
    const v = visit();
    if (!v) return;
    const settled = v.reportAt !== null || t - v.enteredAt >= VTS_GUIDE.reportS;
    const distress = !!dsc.distress || !!dsc.casualty?.alerts;
    if (settled && !(distress && dsc.channel === 16)) {
      vts.watch.total += dt;
      if (dsc.channel === vts.sector.ch) vts.watch.on += dt;
    }
  }
  return vts;
}

/** The briefing's task line. */
export function vtsTask(vts) {
  if (!vts?.drill) return '';
  const s = vts.sector, task = Object.values(CENTRES).find((c) => c.name === vts.centre)?.task;
  if (task) return task(s);
  return `Report to ${vts.centre}: she is in SECTOR ${s.name}, working channel ${s.ch}. At the GMDSS station (6), put the VHF RT on the sector's channel and give it a call point report (her name and position) within ${VTS_GUIDE.reportS / 60} minutes; report again on the new sector's channel within ${VTS_GUIDE.reportS / 60} minutes of every change of sector, and keep the RT on the sector's channel. The sectors: ${vts.sectors.map((x) => `${x.name} ${x.ch}`).join(', ')}.`;
}

/** The debrief's rows: a report for each sector she was in, and the listening watch. */
export function vtsRows(vts, { over = false, time = 0 } = {}) {
  if (!vts?.drill) return [];
  const G = VTS_GUIDE;
  const rows = vts.visits.map((v, i) => {
    const late = v.reportAt !== null && v.reportAt - v.enteredAt > G.reportS;
    const until = v.leftAt ?? time;
    const due = until - v.enteredAt > G.reportS;
    const early = v.reportAt === null && !due && (v.leftAt !== null || over);
    const others = [v.calls && `${v.calls} call${v.calls > 1 ? 's' : ''} without her name and position`, v.elsewhere && `${v.elsewhere} on another ${vts.system ? "station's" : "sector's"} channel`].filter(Boolean).join(', ');
    return {
      id: `vts-report-${i + 1}`,
      label: vts.system
        ? `${vts.system} report to ${v.call} on channel ${v.ch} within ${G.reportS / 60} minutes of ${v.limit ? `crossing ${v.limit}` : 'the start'}: her name and position`
        : `Call point report to SECTOR ${v.name} on channel ${v.ch} within ${G.reportS / 60} minutes of ${i ? 'entering the sector' : 'the start'}: her name and position`,
      pass: v.reportAt !== null ? !late : due ? false : null,
      value: v.reportAt !== null
        ? `Reported after ${Math.round(v.reportAt - v.enteredAt)} s`
        : `${early ? (v.leftAt !== null ? 'Left the sector before the report was due' : 'The run ended before the report was due') : due ? 'Not reported' : 'Not yet reported'}${others ? `; ${others}` : ''}`,
      at: v.enteredAt
    };
  });
  const w = vts.watch, share = w.total ? w.on / w.total : 0;
  rows.push({
    id: 'vts-watch',
    label: `Listening watch on the ${vts.system ? `${vts.system} station's` : "sector's"} channel: the RT on it ${Math.round(G.watchShare * 100)} % of the time or more (not counting the reporting time, nor channel 16 with distress traffic)`,
    pass: w.total < 60 || !over ? null : share >= G.watchShare,
    value: w.total ? `${Math.round(share * 100)} % of ${mmss(w.total)}` : 'Not yet started',
    at: vts.visits[0]?.enteredAt ?? 0
  });
  return rows;
}

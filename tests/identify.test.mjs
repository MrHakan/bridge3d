import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createIdentifyDrill, identifyRows, identifyTask, aspectOf, aspectsNear, lightsSeen, lightsWords, shapesWords, soundWords,
  identityOf, IDENTITIES, SOUND_ANSWERS, IDENTIFY_GUIDE
} from '../js/identify.js';
import { entity, mulberry32, STATUSES } from '../js/colreg/sim-core.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';

const RULES = JSON.parse(readFileSync(new URL('../data/colreg-rules.json', import.meta.url))).entries;
const ENTRY = new Map(RULES.map((e) => [e.id, e]));

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

/** A run reduced to what the drill reads: her, the traffic, the visibility, the clock and the fog log. */
function scene(ships, { vis = { nm: 15, fogFar: 14000 } } = {}) {
  ships.forEach((s, i) => { s.id = i + 1; });
  return { time: 600, own: { e: 0, n: 0, heading: 0, speed: 6 }, traffic: { ships }, vis, fog: { heard: [], heardTotal: 0 } };
}

/** A recorder that keeps the events. */
const recorder = () => { const events = []; return { events, event: (t, kind, text, extra = {}) => events.push({ t, kind, text, ...extra }) }; };

test('aspects from her relative bearing of the eye: head-on, each side, her stern', () => {
  assert.equal(aspectOf(0), 'ahead');
  assert.equal(aspectOf(358), 'ahead');
  assert.equal(aspectOf(45), 'stbd');
  assert.equal(aspectOf(112), 'stbd');
  assert.equal(aspectOf(113), 'stern');
  assert.equal(aspectOf(180), 'stern');
  assert.equal(aspectOf(-113), 'stern');
  assert.equal(aspectOf(300), 'port');
  // Near where it changes either side is right.
  assert.deepEqual([...aspectsNear(112)].sort(), ['stbd', 'stern']);
  assert.deepEqual([...aspectsNear(2)].sort(), ['ahead', 'stbd']);
  assert.deepEqual([...aspectsNear(0)].sort(), ['ahead', 'port', 'stbd']);
  assert.deepEqual([...aspectsNear(260)], ['port']);
  // Every status the traffic shows is an answer on the panel.
  for (const st of Object.keys(STATUSES)) {
    if (st === 'moored') continue;
    for (const L of [10, 30, 120]) {
      const id = STATUSES[st].entry({ L });
      assert.ok(identityOf(id), `${st} at ${L} m: ${id}`);
    }
  }
  for (const i of IDENTITIES) for (const e of i.entries) assert.ok(ENTRY.has(e), `${e} is in the rules data`);
});

test('the lights seen and in words: in their arcs and ranges', () => {
  const trawl = ENTRY.get('fishing-trawling');
  // From her port beam at 1 nm: green over white, a masthead light, her red sidelight.
  const port = lightsSeen(trawl, 270, 1852, 35);
  assert.equal(lightsWords(port), 'Green over white all-round, in a vertical line; one white masthead light; her red sidelight.');
  // From astern: the all-round lights and the sternlight.
  assert.equal(lightsWords(lightsSeen(trawl, 180, 1852, 35)), 'Green over white all-round, in a vertical line; a white sternlight.');
  // At 3 nm her sidelights (2 nm under 50 m) are out of range, the all-round lights not.
  assert.ok(!lightsSeen(trawl, 270, 3 * 1852, 35).some((l) => /sidelight/.test(l.id)));
  // Head-on, a big ship: both masthead lights and both sidelights.
  assert.equal(lightsWords(lightsSeen(ENTRY.get('power-50m-and-over'), 0, 1852, 200)), 'Two white masthead lights, the after one higher; both sidelights, green and red.');
  assert.equal(lightsWords(lightsSeen(ENTRY.get('anchored-50m-and-over'), 90, 1852, 200)), 'Two white all-round lights, the forward one higher.');
  assert.equal(shapesWords(ENTRY.get('fishing-trawling').dayShapes), 'Two cones, apexes together, in a vertical line.');
  assert.equal(shapesWords(ENTRY.get('ram-making-way').dayShapes), 'A ball over a diamond over a ball, in a vertical line.');
  assert.equal(soundWords('PSS'), 'one prolonged and two short blasts');
  assert.equal(soundWords('P'), 'one prolonged blast');
  assert.equal(soundWords('B'), 'a bell rung rapidly');
});

test('at night through the binoculars: a trawler right, a vessel not under command wrong, each once', () => {
  const rng = mulberry32(21);
  // A trawler 1 nm ahead crossing to port (you see her port side); a NUC ship 1.5 nm on the starboard bow, head-on.
  const trawler = entity('trawler', rng, { status: 'trawling', mode: 'route', speedKn: 3, e: 0, n: 1852, heading: 270 });
  const nuc = entity('coaster', rng, { status: 'nuc', mode: 'route', speedKn: 3, e: 1300, n: 2250, heading: 210 });
  const far = entity('coaster', rng, { status: 'underway', mode: 'route', speedKn: 10, e: 0, n: -15000, heading: 0 });
  const s = scene([trawler, nuc, far]);
  const rec = recorder();
  const d = createIdentifyDrill({ on: true, night: true, record: rec, entries: RULES });
  assert.match(identifyTask(d), /her lights/);
  // The trawler in the middle of the field; the NUC ship 30° off it is not.
  assert.equal(d.centred(s, 0, 5), trawler);
  assert.equal(d.centred(s, 30, 5), nuc);
  assert.equal(d.centred(s, 90, 5), null);
  const v = d.sightOf(s, trawler);
  assert.ok(v.inSight && v.showsSide);
  assert.equal(v.aspect, 'port');
  // Too far for her lights: not in sight.
  assert.equal(d.sightOf(s, far).inSight, false);
  assert.match(d.identify(s, far, { pick: 'power50', aspect: 'stern' }).why, /not seen/);
  // Right: trawling, her port side; the reason cites the rule in the shared data.
  const r1 = d.identify(s, trawler, { pick: 'trawling', aspect: 'port' });
  assert.equal(r1.try.right, true);
  assert.equal(r1.try.aspectRight, true);
  assert.ok(r1.why.includes(ENTRY.get('fishing-trawling').rule.citation), r1.why);
  assert.match(r1.why, /^Right\. Green over white/);
  // Once a vessel.
  assert.match(d.identify(s, trawler, { pick: 'trawling', aspect: 'port' }).why, /already/);
  // Wrong: red over red taken as restricted in her ability to manoeuvre.
  const r2 = d.identify(s, nuc, { pick: 'ram', aspect: 'ahead' });
  assert.equal(r2.try.right, false);
  assert.match(r2.why, /^Wrong, not a vessel restricted/);
  assert.ok(r2.why.includes(ENTRY.get('nuc-making-way').rule.citation), r2.why);
  assert.equal(rec.events.length, 2);
  assert.match(rec.events[1].text, /: wrong\./);
  assert.equal(rec.events[1].level, 'warning');
  // From right astern one white light: any vessel that shows only a sternlight there is a right answer.
  const tow = entity('coaster', rng, { status: 'underway', mode: 'route', speedKn: 10, e: 0, n: 1500, heading: 0 });
  s.traffic.ships.push(tow); tow.id = 9;
  const r3 = d.identify(s, tow, { pick: 'sailing', aspect: 'stern' });
  assert.equal(r3.try.right, true, r3.why);
  assert.match(r3.why, /from here she shows what a sailing vessel/);
});

test('by day the shapes; in fog the signal heard (Rule 35)', () => {
  const rng = mulberry32(5);
  const ram = entity('coaster', rng, { status: 'ram', mode: 'route', speedKn: 4, e: 2000, n: 2000, heading: 90 });
  const anch = entity('bulk', rng, { status: 'anchored', mode: 'anchored', speedKn: 0, e: -1500, n: 3000, heading: 40 });
  const s = scene([ram, anch]);
  const d = createIdentifyDrill({ on: true, night: false, entries: RULES });
  const v = d.sightOf(s, ram);
  assert.equal(v.method, 'shapes');
  assert.equal(shapesWords(v.shapes), 'A ball over a diamond over a ball, in a vertical line.');
  // Her port side (she heads east, you are south-west of her).
  assert.equal(d.identify(s, ram, { pick: 'ram', aspect: 'port' }).try.right, true);
  // At anchor: one ball; the side of her is not asked.
  const a = d.identify(s, anch, { pick: 'anchored50', aspect: 'stbd' });
  assert.equal(a.try.right, true);
  assert.equal(a.try.aspectRight, null);
  assert.match(a.why, /One ball/);
  // By day a pilot vessel shows no shape: a power-driven vessel of her length is right, a sailing vessel not.
  const pilot = entity('pilot', rng, { status: 'pilot', mode: 'route', speedKn: 8, e: 1000, n: 1000, heading: 0 });
  const pilot2 = entity('pilot', rng, { status: 'pilot', mode: 'route', speedKn: 8, e: -1000, n: 1000, heading: 0 });
  s.traffic.ships.push(pilot, pilot2); pilot.id = 7; pilot2.id = 8;
  const len = pilot.spec.L >= 50 ? 'power50' : pilot.spec.L >= 12 ? 'power' : 'power12';
  const p1 = d.identify(s, pilot, { pick: len, aspect: 'stern' });
  assert.equal(p1.try.right, true, p1.why);
  assert.match(p1.why, /^Right: by day she shows what a power-driven vessel/);
  assert.equal(d.identify(s, pilot2, { pick: 'sailing', aspect: 'port' }).try.right, false);

  // Fog: a signal heard from the RAM ship, one prolonged and two short; the bell from the ship at anchor.
  s.vis = { nm: 0.3, fogFar: 750, restricted: true };
  s.fog.heard.push({ t: 580, id: ram.id, pattern: 'PSS', rel: 45, range: 1500, whistle: null }, { t: 590, id: anch.id, pattern: 'B', rel: -20, range: 600, whistle: null });
  s.fog.heardTotal = 2;
  const fog = createIdentifyDrill({ on: true, night: true, entries: RULES });
  fog.step(600, s);
  assert.equal(fog.heard(s).length, 2);
  assert.equal(fog.heard(s)[0].words, 'a bell rung rapidly');
  const ok = fog.identifySound(s, ram.id, 'restricted');
  assert.equal(ok.try.right, true);
  assert.match(ok.why, /Rule 35\(c\)/);
  const bad = fog.identifySound(s, anch.id, 'way');
  assert.equal(bad.try.right, false);
  assert.match(bad.why, /Rule 35\(g\): at anchor/);
  assert.equal(fog.heard(s).length, 0, 'both answered');
  assert.ok(SOUND_ANSWERS.every((x) => /^Rule 35/.test(x.rule)));
  const rows = identifyRows(fog, { over: true });
  assert.deepEqual(rows.map((r) => r.id), ['identify-sound'], 'nothing in sight in the fog: the row by sound alone');
  assert.match(rows[0].value, /^1 right, 1 wrong \(a bell rung rapidly taken as power-driven, making way\); 0 heard not tried/);
});

test('debrief rows: right, wrong and not tried, by lights', () => {
  const rng = mulberry32(8);
  const ships = [
    entity('trawler', rng, { status: 'fishing', mode: 'route', speedKn: 2, e: 0, n: 1500, heading: 90 }),
    entity('pilot', rng, { status: 'pilot', mode: 'route', speedKn: 8, e: 800, n: 1200, heading: 180 }),
    entity('coaster', rng, { status: 'cbd', mode: 'route', speedKn: 10, e: -1500, n: 2000, heading: 120 }),
    entity('sailboat', rng, { status: 'sailing', mode: 'route', speedKn: 5, e: 900, n: -900, heading: 300 })
  ];
  const s = scene(ships);
  const d = createIdentifyDrill({ on: true, night: true, entries: RULES });
  d.step(0, s);
  assert.equal(d.seen.size, 4, 'all four in sight');
  assert.equal(identifyRows(d)[0].pass, null, 'none tried yet, the run not over');
  for (const v of [d.sightOf(s, ships[0]), d.sightOf(s, ships[1]), d.sightOf(s, ships[2])]) {
    const pick = v.ship === ships[2] ? 'nuc' : identityOf(v.entryId).id;
    d.identify(s, v.ship, { pick, aspect: v.aspect });
  }
  const [row] = identifyRows(d, { over: true });
  assert.equal(row.id, 'identify-lights');
  assert.equal(row.pass, false, '2 of 3 is under the guide');
  assert.match(row.value, /^2 right, 1 wrong \(vessel constrained by her draught taken as vessel not under command, making way\); 1 in sight not tried$/);
  assert.equal(row.at, 600);
  assert.ok(IDENTIFY_GUIDE.minTries === 3);
});

test('in a run: the mix joins the traffic, one drill a run, in the briefing and the debrief', () => {
  const area = load('dover');
  const s = createSession(area, { seed: 5, identify: 'on', daylight: 'night' });
  assert.ok(s.identify.on && s.identify.night);
  s.identify.useEntries(RULES);
  const near = s.traffic.ships.filter((t) => Math.hypot(t.e - s.own.e, t.n - s.own.n) < 4 * 1852);
  const statuses = new Set(near.map((t) => t.status));
  assert.ok(statuses.size >= 5, `statuses near her: ${[...statuses]}`);
  const plain = createSession(area, { seed: 5, daylight: 'night' });
  assert.ok(s.traffic.ships.length > plain.traffic.ships.length, 'the drill adds to the traffic');
  // None of the mix close to her at the start.
  for (const t of near) assert.ok(Math.hypot(t.e - s.own.e, t.n - s.own.n) > 900, `${t.status} at ${Math.hypot(t.e - s.own.e, t.n - s.own.n)} m`);
  assert.ok(s.identify.inSight(s).length >= 5);
  for (let i = 0; i < 60; i++) s.step();
  assert.ok(s.identify.seen.size >= 5);
  assert.match(JSON.stringify(briefing(s)), /Identify the vessels you see/);
  const rows = assess(s).rows ?? assess(s);
  assert.ok(rows.some((r) => r.id === 'identify-lights'));
  // One drill a run: not with celestial navigation, the handover, emergency steering, nor in a familiarisation.
  assert.equal(createSession(area, { seed: 5, identify: 'on', celestial: 'stars' }).identify.on, false);
  assert.equal(createSession(area, { seed: 5, identify: 'on', handover: 'on' }).identify.on, false);
  assert.equal(createSession(area, { seed: 5, identify: 'on', emsteer: 'drill' }).identify.on, false);
  assert.equal(createSession(area, { seed: 5, identify: 'on', familiarise: true }).identify.on, false);
  assert.equal(createSession(area, { seed: 5 }).identify.on, false);
});

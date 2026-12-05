/* ==========================================================================
   Bridge 3D — Chart 1 symbol browser catalogue
   --------------------------------------------------------------------------
   The symbols this ECDIS draws for aids to navigation, grouped as in the
   chart symbol key (INT 1 section Q, buoys and beacons; section P, lights),
   each with a sample mark or light and the plain description the pick report
   uses. The marks are IALA Region A (IALA R1001, Ed. 2.0, 2023); the light
   characters follow the IALA / INT 1 abbreviations.
   ========================================================================== */

import { describeMark, markColours, markPattern, markTopmark } from './iala.js';
import { lightRecord, chartLabel, describeLight } from './lights.js';

const buoy = (kind, category, shape, light = null, extra = {}) => ({ draw: 'buoy', aid: { kind, category, shape, ...extra }, light });
const beacon = (kind, category, shape, light = null, extra = {}) => ({ draw: 'beacon', aid: { kind, category, shape, ...extra }, light });
const light = (chart, extra = {}) => ({ draw: 'light', light: { chart, ...extra } });

/** What each buoy shape tells the mariner in IALA Region A. */
const SHAPES = Object.freeze({
  conical: ['Conical buoy', 'Starboard-hand lateral marks in Region A.'],
  can: ['Can buoy', 'Port-hand lateral marks in Region A.'],
  spherical: ['Spherical buoy', 'Safe water marks.'],
  pillar: ['Pillar buoy', 'Cardinal, isolated danger, safe water and other marks; the shape alone means nothing, so read the colours and topmark.'],
  spar: ['Spar buoy', 'As a pillar buoy: read the colours and topmark.'],
  barrel: ['Barrel buoy', 'No meaning by shape alone; read the colours and topmark.'],
  'super-buoy': ['Super-buoy', 'A large buoy such as a light float or a data buoy.']
});
const capital = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;

/** Sections of the browser, in display order. */
export const CHART1_SECTIONS = Object.freeze([
  {
    id: 'Q-lateral', ref: 'Q', title: 'Lateral marks (Region A)',
    items: [
      buoy('lateral', 'port', 'can', { chart: 'Fl R 4s' }),
      buoy('lateral', 'starboard', 'conical', { chart: 'Fl G 4s' }),
      buoy('lateral', 'preferred_channel_starboard', 'can', { chart: 'Fl(2+1) R 10s' }),
      buoy('lateral', 'preferred_channel_port', 'conical', { chart: 'Fl(2+1) G 10s' }),
      beacon('lateral', 'port', 'stake'),
      beacon('lateral', 'starboard', 'stake')
    ]
  },
  {
    id: 'Q-cardinal', ref: 'Q', title: 'Cardinal marks',
    items: [
      buoy('cardinal', 'north', 'pillar', { chart: 'VQ W' }),
      buoy('cardinal', 'east', 'pillar', { chart: 'VQ(3) W 5s' }),
      buoy('cardinal', 'south', 'pillar', { chart: 'VQ(6)+LFl W 10s' }),
      buoy('cardinal', 'west', 'pillar', { chart: 'VQ(9) W 10s' }),
      beacon('cardinal', 'south', 'pile', { chart: 'Q(6)+LFl W 15s' })
    ]
  },
  {
    id: 'Q-other', ref: 'Q', title: 'Other IALA marks',
    items: [
      buoy('isolated_danger', null, 'pillar', { chart: 'Fl(2) W 5s' }),
      buoy('safe_water', null, 'spherical', { chart: 'LFl W 10s' }),
      buoy('special_purpose', null, 'can', { chart: 'Fl Y 4s' }),
      // IALA R1001: blue 1 s, eclipse 0.5 s, yellow 1 s, eclipse 0.5 s.
      buoy('emergency_wreck', null, 'pillar', { chart: 'Al.Fl BuY 3s', sequence: '1+(0.5)+1+(0.5)' }),
      beacon('special_purpose', null, 'pile', { chart: 'Fl Y 5s' })
    ]
  },
  {
    id: 'Q-shapes', ref: 'Q', title: 'Buoy shapes',
    items: Object.entries(SHAPES).map(([shape, [title, text]]) => ({ draw: 'buoy', aid: { kind: 'shape', shape, colours: 'yellow' }, light: null, title, shapeText: text }))
  },
  {
    id: 'P-characters', ref: 'P', title: 'Light characters',
    items: [
      light('F R'), light('Oc(2) W 8s'), light('Iso G 4s'), light('Fl W 5s'), light('Fl(3) G 10s'), light('Fl(2+1) R 10s'),
      light('LFl W 10s'), light('Q W'), light('Q(3) W 10s'), light('VQ(6)+LFl W 10s'), light('IQ G 10s'),
      light('Mo(A) W 6s'), light('Al.Fl WR 4s')
    ]
  },
  {
    id: 'P-sectors', ref: 'P', title: 'Sector lights',
    items: [
      light('Fl WR 3s', { height: 11, sectors: [{ from: 0, to: 30, colour: 'white', chart: 'Fl W 3s', range: 14 }, { from: 30, to: 0, colour: 'red', chart: 'Fl R 3s', range: 11 }] }),
      light('Oc WRG 6s', { height: 9, sectors: [{ from: 160, to: 175, colour: 'green', chart: 'Oc G 6s', range: 9 }, { from: 175, to: 185, colour: 'white', chart: 'Oc W 6s', range: 12 }, { from: 185, to: 200, colour: 'red', chart: 'Oc R 6s', range: 9 }] })
    ]
  }
]);

/** One browser entry with its record, label and description filled in. */
export function chart1Entry(item) {
  if (item.draw === 'light') {
    const rec = lightRecord(item.light, 'minor');
    return { ...item, record: rec, label: chartLabel(rec), title: item.title ?? capital(describeLight(rec).split(',')[0]), text: `${capital(describeLight(rec))}.` };
  }
  if (item.shapeText) return { ...item, record: null, label: '', text: item.shapeText };
  const platform = item.draw;
  const rec = item.light ? lightRecord(item.light, platform) : null;
  // describeMark gives "What (body): advice"; the title carries the "what".
  const [, what, body, advice] = /^(.*) \(([^()]*)\)(?:: (.*))?$/.exec(describeMark(item.aid, platform));
  const colours = markColours(item.aid);
  // The wording follows the pattern the 3D mark and the chart symbol are drawn with.
  const paint = colours.length < 2 ? `Colour ${colours[0]}`
    : markPattern(item.aid) === 'vertical' ? `${capital(colours.join(' and '))} vertical stripes` : `Colours ${colours.join(' over ')}`;
  const parts = [`${capital(body)}${advice ? `: ${advice}` : ''}`, `${paint}${markTopmark(item.aid) ? `, topmark ${markTopmark(item.aid)}` : ''}`];
  if (rec) parts.push(`Light ${describeLight(rec)}`);
  return { ...item, record: rec, label: rec ? chartLabel(rec) : '', title: item.title ?? what, text: `${parts.join('. ')}.` };
}

/** Every section with its entries resolved. */
export const chart1Catalogue = () => CHART1_SECTIONS.map((s) => ({ ...s, items: s.items.map(chart1Entry) }));

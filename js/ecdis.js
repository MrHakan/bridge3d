/* ==========================================================================
   Bridge 3D — ECDIS station
   --------------------------------------------------------------------------
   Screen layout after a type-approved ECDIS: status bar across the top,
   chart toolbar down the left, the chart in the middle, and the
   sensor / own ship / route / cursor / alert boxes down the right with the
   permanent warning beneath. The chart engine is chart/render.js.
   ========================================================================== */

import { dragSurface, wheelSteps, wheelTurn } from './drag.js';
import { createChartRenderer, rangesFor, scaleForRange, scaleRatio, COMPILATION_SCALE } from './chart/render.js';
import { chart1Catalogue } from './chart/chart1.js';
import { cycloneMarks } from './chart/cyclone.js';
import { DEFAULT_SETTINGS, PALETTE_IDS, CATEGORIES, CATEGORY_LABEL, BRILL_FACTORS, brillOf } from './chart/s52.js';
import { formatLat, formatLon } from './chart/geo.js';
import { norm360 } from './colreg/navigation.js';
import { buildRoute, createMonitor, checkRoute, laneRoute, trackSamples, ROUTE_GUIDE } from './route.js';
import { autoObjects, checkObjects, watchObjects, abortsPassed, shiftObjects, nearestOnTrack, clearingThrough, objectLabel } from './passage.js';
// Parallel index lines in the passage plan (js/pindex.js).
import { autoIndexLines, indexReferences, indexLine, indexLabel, reindex, shiftIndex, legFor, PINDEX_AREAS } from './pindex.js';
import { pickTarget, targetData } from './target-symbols.js';
import { FILTER_GUIDE } from './target-filter.js';
import { SEARCH_OBJECTS, SAR_PATTERNS, SAR_GUIDE, planSearch, patternRoute, parallelSweep, assignSearch, splitArea } from './sar.js';


/** A chart's notice without its "not for navigation" ("…, approximate. Not for navigation." and "Approximate — not for navigation."). */
export const chartSources = (notice) => String(notice ?? '')
  .replace(/\s*(?:—|-|;|,)?\s*not for navigation\.?/gi, (m, i, s) => (/[—;,-]/.test(m) && i + m.length >= s.length ? '.' : ''))
  .replace(/\s{2,}/g, ' ').trim();

const NM = 1852;
const ORIENTATIONS = Object.freeze({ north: 'NORTH UP', course: 'COURSE UP', head: 'HEAD UP' });
// Rounded to 0.1° before wrapping, so 359.96 reads 000.0, not 360.0.
const pad3 = (v) => norm360(Math.round(v * 10) / 10).toFixed(1).padStart(5, '0');

const html = String.raw;

/** The anchoring for the chart: the drill's berth, the anchors on the bottom and the anchor watch's circle. */
/** The celestial fix plotted and its position lines (js/celestial-drill.js), in metres: made again only when it changes. */
const celMarks = new WeakMap();
function celestialMarks(session) {
  const c = session.celestial, chart = c?.on ? c.chart : null;
  if (!chart) return null;
  const key = `${c.fixes.length}:${session.frameRev}`, had = celMarks.get(c);
  if (had?.key === key) return had.marks;
  const P = session.projection, en = (p) => { const [e, n] = P.toEN(p.lat, p.lon); return { ...p, e, n }; };
  const marks = { fix: en(chart.fix), lines: chart.lines.map(en) };
  celMarks.set(c, { key, marks });
  return marks;
}

function anchorMarks(session) {
  const A = session.anchors;
  const down = Object.values(A.anchors).filter((a) => a.state === 'down').map((a) => ({ e: a.e, n: a.n }));
  if (!down.length && !session.anchorBerth) return null;
  return { berth: session.anchorBerth ?? null, down, watch: A.broughtUp ? A.watch : null, dragging: A.dragging || A.draggingNow };
}

// Built once with the chart controls. A wider ring means a longer sleeping range.
function filterButton(key, label, title, path, range = '') {
  return html`<button type="button" data-filter="${key}" value="${range}" aria-pressed="false" aria-label="${title}" title="${title}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}
  </button>`;
}

function rangeButton(nm, i) {
  if (!Number.isFinite(nm)) return filterButton('rangeNm', 'ALL', 'All ranges', 'M8 12a4 4 0 1 1 0 .01ZM3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5', nm);
  const r = 4 + i * 3;
  return filterButton('rangeNm', nm, `${nm} NM`, `M12 12h.1M${12 - r} 12a${r} ${r} 0 1 1 0 .01Z`, nm);
}

// Left toolbar button: icon over short caption, with zero extra text nodes so textContent stays exact.
function toolButton(act, label, title, icon, attrs = '') {
  return html`<button type="button" data-act="${act}" title="${title}"${attrs}><svg class="ec-ico" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span class="ec-cap">${label}</span></button>`;
}

export function createEcdis(root, { onPick, onAck, onSilence, onSelectTarget, onFilter, onPalette, onBrill, onFix, osc = null } = {}) {
  root.innerHTML = html`
    <h2 class="sr-only">ECDIS</h2>
    <div class="ec-status" role="toolbar" aria-label="ECDIS status bar">
      <span class="ec-mode is-on" title="Navigation mode">NAVI</span>
      <button type="button" class="ec-mode" data-act="charts" aria-pressed="false" title="Chart display settings">CHARTS</button>
      <button type="button" class="ec-mode" data-act="chart1" aria-pressed="false" title="Chart 1: the symbols for buoys, beacons and lights">CHART 1</button>
      <button type="button" class="ec-mode" data-act="plan" aria-pressed="false" title="Route planning: waypoints, XTD limits, turn radii and the route check">PLAN</button>
      <button type="button" class="ec-mode" data-act="sar" aria-pressed="false" title="Search and rescue: the datum from the last known position, the area to search and a search pattern as the route">SAR</button>
      <button type="button" class="ec-toggle" data-act="chartOnly" aria-pressed="false" title="Hide own ship, targets and tools">CHART ONLY</button>
      <button type="button" class="ec-toggle" data-act="stnd" title="Back to the standard display">STND DISP</button>
      <button type="button" class="ec-cat" data-act="category" title="IMO display category">IMO ALL</button>
      <button type="button" class="ec-toggle" data-act="palette" title="Colour palette">DAY</button>
      <button type="button" class="ec-toggle" data-act="brill" title="Brilliance for DUSK and NIGHT: each step doubles the display's light (step 1 is the palette as calibrated for a dark bridge)" disabled>BRILL</button>
      <span class="ec-sb ec-sb-scale" title="Range and scale"><span data-out="sbRange">***</span><span data-out="sbScale">***</span></span>
      <span class="ec-sb ec-sb-motion" data-out="sbMotion" title="Orientation and motion">N UP TM</span>
      <span class="ec-spacer"></span>
      <button type="button" class="ec-sb-alert" data-out="sbAlert" data-level="none" data-unack="false" aria-expanded="false" aria-controls="ec-alert-full" title="The top alert">NO ALERT</button>
      <span class="ec-clock" data-out="clock">00:00:00</span>
      <span class="pop-slot" data-pop-slot></span>
    </div>
    <div class="ec-body">
      <nav class="ec-instant" aria-label="Chart toolbar">
        ${toolButton('zoomIn', '−', 'Range in (smaller range)', '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M7.5 10.5h6"/>', ' aria-label="Range in"')}
        ${toolButton('zoomOut', '+', 'Range out (larger range)', '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M7.5 10.5h6M10.5 7.5v6"/>', ' aria-label="Range out"')}
        ${toolButton('centre', 'OS', 'Centre on own ship', '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>', ' aria-pressed="true"')}
        ${toolButton('orient', 'N UP', 'Orientation', '<circle cx="12" cy="12" r="8"/><path d="M12 5.5l3 8.5-3-2-3 2Z" fill="currentColor" stroke="none"/>')}
        ${toolButton('vrm', 'VRM', 'Variable range marker (wheel over the chart with Shift)', '<circle cx="12" cy="12" r="7.5" stroke-dasharray="3.2 2.4"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>', ' aria-pressed="false"')}
        ${toolButton('ebl', 'EBL', 'Electronic bearing line (wheel over the chart with Alt)', '<circle cx="6.5" cy="17.5" r="1.8" fill="currentColor" stroke="none"/><path d="M6.5 17.5V5.5" opacity="0.5"/><path d="M6.5 17.5L18.5 5.5" stroke-dasharray="3 2.2"/><path d="M6.5 10.5a7 7 0 0 1 5 2"/>', ' aria-pressed="false"')}
        ${toolButton('track', 'TRK', "Own ship's past track", '<path d="M4.5 19.5l5-6 5.5-2 4.5-7"/><circle cx="4.5" cy="19.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="9.5" cy="13.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="11.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="19.5" cy="4.5" r="1.8"/>', ' aria-pressed="true"')}
        ${toolButton('overlay', 'RAD', 'Radar overlay on the chart', '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6.2-5.8"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>', ' aria-pressed="false"')}
        ${toolButton('ais', 'TGT', 'AIS and tracked radar targets', '<path d="M12 4.5l5 14-5-3-5 3Z"/><path d="M12 4.5V1.8"/>', ' aria-pressed="true"')}
        ${toolButton('filter', 'FLT', 'Filter sleeping AIS targets on ECDIS and radar', '<path d="M3.5 5h17l-6.5 7.5v6l-4-2v-4Z"/>', ' aria-label="FLT · Target filter" aria-pressed="false" aria-expanded="false" aria-controls="ec-filter"')}
      </nav>
      <div class="ec-chart">
        <canvas aria-label="Electronic chart" tabindex="0"></canvas>
        <p class="ec-alert-full" id="ec-alert-full" data-out="alertFull" hidden></p>
        <div class="ec-scale" data-out="scale"></div>
        <span class="filter-chip" hidden></span>
        <form class="ec-settings ec-disp" data-out="settings" hidden aria-label="Chart display settings" tabindex="-1">
          <header class="ec-dlg-head">
            <h3>Chart display</h3>
            <button type="button" class="ec-dlg-close" data-act="charts">Close</button>
          </header>
          <div class="ec-dlg-body">
            <label>Safety contour <span class="ec-field"><select name="safetyContour"></select><span class="ec-u">m</span></span></label>
            <label>Shallow contour <span class="ec-field"><select name="shallowContour"></select><span class="ec-u">m</span></span></label>
            <label>Deep contour <span class="ec-field"><select name="deepContour"></select><span class="ec-u">m</span></span></label>
            <label>Safety depth <span class="ec-field"><input name="safetyDepth" type="number" min="1" max="200" step="1"><span class="ec-u">m</span></span></label>
            <label>Depth shades <select name="shades"><option value="4">4 shades</option><option value="2">2 shades</option></select></label>
            <label class="ec-chk"><input name="shallowPattern" type="checkbox"> <span>Shallow pattern</span></label>
            <label class="ec-chk"><input name="graticule" type="checkbox"> <span>Graticule</span></label>
            <label class="ec-chk" title="SCAMIN: chart objects leave the display when zoomed out past their minimum scale"><input name="scamin" type="checkbox"> <span>SCAMIN</span></label>
            <label>Vector time <span class="ec-field"><select name="vectorMin"><option>3</option><option>6</option><option>12</option><option>24</option></select><span class="ec-u">min</span></span></label>
            <label title="Anti-grounding: how far ahead along COG the safety contour is watched">Look-ahead <span class="ec-field"><select name="lookAheadMin"><option>1</option><option>2</option><option>3</option><option>6</option><option>12</option></select><span class="ec-u">min</span></span></label>
            <p class="ec-note">The safety contour drawn is the chosen depth if the chart has that contour, otherwise the next deeper one. With SCAMIN on, cables, obstructions, buoys and other objects leave the chart as it zooms out past their scale.</p>
          </div>
        </form>
        <section class="ec-settings ec-filter" id="ec-filter" data-out="filter" hidden aria-label="Target filter" tabindex="-1">
          <header>
            <h3>Target filter</h3>
            <label><input type="checkbox" role="switch" data-out="filterOn" aria-label="Target filter"><span class="switch-track" aria-hidden="true"></span><span data-out="filterState"></span></label>
            <button type="button" data-act="filter" aria-label="Close target filter">×</button>
          </header>
          <div class="ec-filter-label">Sleeping AIS · Range (NM)</div>
          <div role="group" aria-label="Sleeping target range in nautical miles">
            ${FILTER_GUIDE.rangesNm.map(rangeButton).join('')}
          </div>
          <div class="ec-filter-label">Hide<span>Compact &gt; ${FILTER_GUIDE.compactNm} NM</span></div>
          <div role="group" aria-label="Sleeping target options">
            ${filterButton('classB', 'Class B', 'Hide Class B', 'M7 3v18h6a4.5 4.5 0 0 0 0-9H7h5a4.5 4.5 0 0 0 0-9Z')}
            ${filterButton('netBuoys', 'Net buoys', 'Hide net buoys', 'M12 2l10 10-10 10L2 12Z M11.5 12h1')}
            ${filterButton('slow', `&lt; ${FILTER_GUIDE.slowKn} kn`, `Hide slow or stationary targets under ${FILTER_GUIDE.slowKn} kn`, 'M3 18a10 10 0 1 1 18 0M12 14l-5-4M11 14a1 1 0 1 0 0 .01')}
            ${filterButton('compact', 'Compact', `Compact sleeping targets beyond ${FILTER_GUIDE.compactNm} NM`, 'M6 4l4 16H2ZM12 12h5m-2-2 2 2-2 2M21 9l2 7h-4Z')}
          </div>
        </section>
        <section class="ec-settings ec-chart1" data-out="chart1" hidden aria-label="Chart 1 symbols" tabindex="-1">
          <header class="ec-c1-head">
            <div class="ec-c1-title-wrap">
              <h3>Chart 1 — aids to navigation</h3>
              <span class="ec-c1-badge">INT 1 · IALA A</span>
            </div>
            <button type="button" class="ec-c1-close" data-act="chart1Close">Close</button>
          </header>
          <p class="ec-note ec-c1-note">IALA Region A marks and light characters as this chart draws them. Light rhythms show one full cycle on a 1 s grid.</p>
          <div class="ec-chart1-list" data-out="chart1List" tabindex="-1" aria-label="Chart 1 symbol list"></div>
        </section>
        <section class="ec-settings ec-plan" data-out="plan" hidden aria-label="Route planning" tabindex="-1">
          <header class="ec-plan-head">
            <div class="ec-plan-title-wrap">
              <h3>Route plan</h3>
              <span class="ec-plan-name" data-out="routeName">no route</span>
            </div>
            <button type="button" class="ec-plan-close" data-act="plan">Close</button>
          </header>
          <div class="ec-plan-tools" role="toolbar" aria-label="Route planning tools">
            <button type="button" data-act="planLane" title="Replace the route with the passage plan along the traffic lane">LANE PLAN</button>
            <button type="button" data-act="planCheck" title="Check every leg's corridor against the safety contour, land and the separation zones or line">CHECK ROUTE</button>
            <button type="button" data-act="planEdit" aria-pressed="false" title="Click the chart to add a waypoint after the selected one; drag a waypoint to move it">EDIT ON CHART</button>
          </div>
          <div class="ec-wpt-wrap">
            <table class="ec-wpt">
              <thead><tr><th scope="col" class="ec-col-wp">WPT</th><th scope="col" class="ec-col-pos">Position</th><th scope="col" class="ec-col-num" title="Cross-track limit (exercise planning guide)">XTD <span class="ec-unit">m</span></th><th scope="col" class="ec-col-num" title="Turn radius">RAD <span class="ec-unit">m</span></th><th scope="col" class="ec-col-num" title="Course of the leg to this waypoint">CRS <span class="ec-unit">°T</span></th><th scope="col" class="ec-col-num" title="Length of the leg to this waypoint">DIST <span class="ec-unit">NM</span></th><th scope="col" class="ec-col-del"><span class="ec-sr">Delete</span></th></tr></thead>
              <tbody data-out="wpts"></tbody>
            </table>
          </div>
          <ul class="ec-check" data-out="check" aria-live="polite"></ul>
          <div class="ec-obj" role="group" aria-label="Mariner's objects">
            <div class="ec-obj-head">
              <h4 aria-level="3">Mariner's objects</h4>
              <label title="No-go areas, abort points, clearing bearings and, on a strait passage, parallel index lines drawn from the route and the safety contour, again whenever either changes"><input type="checkbox" role="switch" data-out="objAuto" checked aria-label="Mariner's objects drawn from the route and the safety contour"><span class="switch-track" aria-hidden="true"></span>AUTO</label>
            </div>
            <div class="ec-obj-tools" role="toolbar" aria-label="Draw mariner's objects">
              <button type="button" data-act="objTool" data-tool="nogo" aria-pressed="false" title="Click the corners of a no-go area; click the first corner again (or press Enter) to close it">NO-GO</button>
              <button type="button" data-act="objTool" data-tool="abort" aria-pressed="false" title="Click the track where she must decide to go on or turn back">ABORT</button>
              <button type="button" data-act="objTool" data-tool="clearing" aria-pressed="false" title="Click a light, then a point on the clearing line beside the danger">CLR BRG</button>
              <button type="button" data-act="objTool" data-tool="pindex" aria-pressed="false" title="Parallel index line: click a radar-conspicuous reference (a light, a beacon, a headland's edge) abeam of a leg; the line runs parallel to the leg at its cross-index range, with the wheel-over mark for the turn at the leg's end">PI</button>
            </div>
            <p class="ec-obj-sum" data-out="objSum"></p>
            <ul class="ec-obj-list" data-out="objs"></ul>
          </div>
          <p class="ec-note ec-plan-note">XTD limits and turn radii are this exercise's planning guides. The wheel-over bar marks where the turn begins.</p>
        </section>
        <form class="ec-settings ec-disp ec-sar" data-out="sar" hidden aria-label="Search and rescue" tabindex="-1">
          <header class="ec-dlg-head">
            <h3>Search and rescue</h3>
            <button type="button" class="ec-dlg-close" data-act="sar">Close</button>
          </header>
          <div class="ec-dlg-body">
            <label>Object <span class="ec-field"><select name="sarObject">${Object.entries(SEARCH_OBJECTS).map(([k, o]) => `<option value="${k}" title="${o.label}">${o.label}</option>`).join('')}</select></span></label>
            <div class="ec-plan-tools" role="toolbar" aria-label="Last known position">
              <button type="button" data-act="sarAlert" title="Last known position: the MRCC's distress relay, its search object too">ALERT</button>
              <button type="button" data-act="sarOwn" title="Last known position: where own ship was when it was last seen (Seen before), from her track">OWN SHIP</button>
              <button type="button" data-act="sarMob" title="Last known position: the MOB mark, when it was made">MOB</button>
              <button type="button" data-act="sarPick" aria-pressed="false" title="Click the chart where it was last seen">PICK</button>
            </div>
            <label title="How long before it was set the position was seen (own ship and PICK)">Seen before <span class="ec-field"><input name="sarAgo" type="number" min="0" max="1440" step="5" value="0"><span class="ec-u">min</span></span></label>
            <label title="When the search starts: the datum is worked for then">Search in <span class="ec-field"><input name="sarIn" type="number" min="0" max="1440" step="5" value="0"><span class="ec-u">min</span></span></label>
            <label>Pattern <span class="ec-field"><select name="sarPattern">${Object.entries(SAR_PATTERNS).map(([k, v]) => `<option value="${k}">${k} ${v}</option>`).join('')}</select></span></label>
            <label title="A sector search's radius: 2 to 5 NM for ships">Sector radius <span class="ec-field"><input name="sarRadius" type="number" min="0.5" max="5" step="0.5" value="${SAR_GUIDE.vsRadiusNm}"><span class="ec-u">NM</span></span></label>
            <div class="ec-plan-tools" role="toolbar" aria-label="Search">
              <button type="button" data-act="sarRoute" title="Replace the route with the search pattern">LOAD AS ROUTE</button>
              <button type="button" data-act="sarClear" title="Clear the last known position and the search">CLEAR</button>
            </div>
            <div class="ec-plan-tools" role="toolbar" aria-label="On-scene coordination" data-out="sarOsc" hidden>
              <button type="button" data-act="sarAssign" title="As On-Scene Coordinator: cut the search area among the ships in the exercise, each her sub-area and this track spacing, sent to every bridge">ASSIGN (OSC)</button>
              <button type="button" data-act="sarMine" title="Replace the route with a parallel sweep of the sub-area the OSC gave her">MY AREA</button>
              <button type="button" data-act="sarSitrep" title="A situation report for the VHF, from the search as it stands">SITREP</button>
            </div>
            <dl class="ec-sar-out" data-out="sarOut"></dl>
            <p class="ec-note">Track spacing: IAMSAR Vol. III, merchant vessels, by the visibility, times the weather factor. Leeway, drift error and fix errors are this exercise's guides.</p>
          </div>
        </form>
      </div>
      <aside class="ec-side" aria-label="ECDIS data">
        <section class="ec-box ec-sensor" aria-label="Sensor box">
          <h4 aria-level="3">SENSOR</h4>
          <dl>
            <dt class="ec-key">HDG</dt><dd class="ec-key" data-out="hdg">***</dd>
            <dt class="ec-key">COG</dt><dd class="ec-key" data-out="cog">***</dd>
            <dt class="ec-key ec-key-end">SOG</dt><dd class="ec-key ec-key-end" data-out="sog">***</dd>
            <dt>STW</dt><dd data-out="stw">***</dd>
            <dt>ROT</dt><dd data-out="rot">***</dd>
            <dt>DPT</dt><dd data-out="depth">***</dd>
            <dt>SET</dt><dd data-out="set">***</dd>
            <dt data-out="mobKey" hidden>MOB</dt><dd data-out="mob" class="ec-mob" hidden></dd>
          </dl>
          <p class="ec-pos" data-out="pos">*** <br> ***</p>
          <p class="ec-src"><span data-out="src" title="Where the position comes from: the GNSS receiver, or dead reckoning (heading and speed through the water, no current)">GNSS</span>
            <button type="button" data-act="possrc" aria-pressed="false" title="Position by dead reckoning from the position shown (again: the GNSS)">DR</button>
            <button type="button" data-act="fix" aria-pressed="false" title="Plot a fix: then click where she is on the chart, from your bearings and ranges. Dead reckoning goes on from it">FIX</button></p>
        </section>
        <section class="ec-box ec-own" aria-label="Own ship box">
          <h4 aria-level="3">OWN SHIP</h4>
          <dl>
            <dt class="ec-key-sm">RANGE</dt><dd class="ec-key-sm" data-out="range">***</dd>
            <dt>SCALE</dt><dd data-out="ratio">***</dd>
            <dt>MODE</dt><dd data-out="orient">NORTH UP</dd>
            <dt>VECT</dt><dd data-out="vector">6 min T</dd>
            <dt>SF CNT</dt><dd data-out="safety">***</dd>
          </dl>
        </section>
        <section class="ec-box ec-route" aria-label="Route information">
          <h4 aria-level="3"><span>ROUTE</span><span class="ec-sub" data-out="rmon">NOT MONITORED</span></h4>
          <dl class="ec-route-grid">
            <div class="ec-rt-cell ec-rt-primary ec-rt-wpt"><dt>WPT <span class="ec-rt-no" data-out="wptNo"></span></dt><dd data-out="wpt">***</dd></div>
            <div class="ec-rt-cell ec-rt-primary ec-rt-xtd"><dt>XTD</dt><dd data-out="xtd">***</dd></div>
            <div class="ec-rt-cell" title="Bearing to the next waypoint"><dt>BRG</dt><dd data-out="wbrg">***</dd></div>
            <div class="ec-rt-cell" title="Distance to the next waypoint"><dt>DIST</dt><dd data-out="wdist">***</dd></div>
            <div class="ec-rt-cell" title="Time to go to the next waypoint at the present speed"><dt>TTG WPT</dt><dd data-out="wttg">***</dd></div>
            <div class="ec-rt-cell" title="Estimated time of arrival at the next waypoint (UTC)"><dt>ETA WPT</dt><dd data-out="weta">***</dd></div>
            <div class="ec-rt-cell" title="Course to steer on this leg"><dt>CTS</dt><dd data-out="cts">***</dd></div>
            <div class="ec-rt-cell" title="Time to go to the end of the route at the present speed (h:mm)"><dt>TTG END</dt><dd data-out="ttg">***</dd></div>
          </dl>
          <dl class="ec-rt-turn">
            <div class="ec-rt-cell"><dt>NEXT CRS</dt><dd data-out="next">***</dd></div>
            <div class="ec-rt-cell" title="Time to the wheel-over point for the next course (min:s)"><dt>TO WOP</dt><dd data-out="wop">***</dd></div>
          </dl>
        </section>
        <section class="ec-box ec-tgt" aria-label="Target data">
          <h4 aria-level="3">TARGET</h4>
          <p class="ec-tgt-name" data-out="tgtName">NONE</p>
          <dl data-out="tgt"><dt>SEL</dt><dd>Click a target</dd></dl>
        </section>
        <section class="ec-box ec-pick" aria-label="Pick report" data-out="pick" hidden></section>
        <section class="ec-box ec-alerts" aria-label="Alert box">
          <h4 aria-level="3"><span>ALERT</span><span class="ec-alert-ctl">
            <button type="button" class="ec-ack" data-act="ack" title="Acknowledge the top unacknowledged alert">ACK</button>
            <button type="button" class="ec-ack" data-act="silence" title="Silence the alert sound for 30 s">SILENCE</button>
          </span></h4>
          <ul data-out="alerts"><li class="ec-quiet">No alerts</li></ul>
        </section>
        <section class="ec-box" aria-label="Cursor box">
          <h4 aria-level="3">CURSOR</h4>
          <p class="ec-pos" data-out="cpos">*** <br> ***</p>
          <dl><dt>BRG</dt><dd data-out="cbrg">***</dd><dt>RNG</dt><dd data-out="crng">***</dd></dl>
        </section>
      </aside>
    </div>
    <div class="ec-permanent" role="note" aria-label="Chart sources" tabindex="0"><span data-out="warning"></span></div>`;

  const canvas = root.querySelector('canvas');
  const renderer = createChartRenderer(canvas);
  const out = Object.fromEntries([...root.querySelectorAll('[data-out]')].map((el) => [el.dataset.out, el]));
  const srcButtons = { dr: root.querySelector('[data-act="possrc"]'), fix: root.querySelector('[data-act="fix"]') };
  // The first element for each action: the header button, not a panel's own Close button.
  const buttons = Object.fromEntries([...root.querySelectorAll('[data-act]')].reverse().map((el) => [el.dataset.act, el]));
  const orientCap = buttons.orient.querySelector('.ec-cap') ?? buttons.orient;
  const form = out.settings;
  const unit = (s) => `<span class="ec-u">${s}</span>`;
  // A readout's markup, rewritten only when it changes (the text pass runs four times a second).
  const shownHtml = new WeakMap();
  const put = (el, h) => { if (shownHtml.get(el) !== h) { el.innerHTML = h; shownHtml.set(el, h); } };
  // Orientation and motion: centred on own ship (OS) the chart moves under a fixed symbol, relative
  // motion; panned off, own ship moves over a still chart, true motion.
  const paintMotion = () => {
    const t = `${{ north: 'N UP', course: 'C UP', head: 'H UP' }[st.orientation]} ${st.follow ? 'RM' : 'TM'}`;
    if (out.sbMotion.textContent !== t) out.sbMotion.textContent = t;
  };

  const st = {
    settings: { ...DEFAULT_SETTINGS, graticule: false },
    rangeIndex: 4, orientation: 'north', follow: true, track: true, overlay: false, ais: true, chartOnly: false, fixArmed: false,
    vectorMin: 6, lookAheadMin: ROUTE_GUIDE.lookAheadMin, vrm: { on: false, range: NM }, ebl: { on: false, bearing: 45 },
    view: { ce: 0, cn: 0, scale: 10, rot: 0 }, cursor: null, area: null, targets: [],
    plan: { route: null, samples: [], monitor: null, info: null, selected: 0, editing: false, checks: [] },
    // Mariner's objects (js/passage.js): by hand, and AUTO's from the route and the safety contour.
    objects: { auto: true, list: [], drawn: [], tool: null, draft: [], mark: null, count: { nogo: 0, abort: 0, clearing: 0 }, along: null },
    // The search (js/sar.js): the last known position {e, n, t}, the panel's choices and the plan worked from them.
    sar: { lkp: null, picking: false, object: 'piw', pattern: 'SS', agoMin: 0, inMin: 0, radiusNm: SAR_GUIDE.vsRadiusNm, plan: null, clock: 0 }
  };
  let session = null;
  let textClock = 0;
  let radarImage = null;

  function setArea(area) {
    st.area = area;
    // A harbour's chart stops at 24 NM: not left on a whole sea's overview range.
    st.rangeIndex = Math.min(st.rangeIndex, rangesFor(area).length - 1);
    renderer.setArea(area);
    const levels = Object.keys(area.chart.contours).map(Number).sort((a, b) => a - b);
    for (const name of ['safetyContour', 'shallowContour', 'deepContour']) {
      form.elements[name].innerHTML = levels.map((l) => `<option value="${l}">${l}</option>`).join('');
    }
    // A default that suits the ship: draught + 2 m clearance, rounded up to a contour.
    st.settings.shallowContour = levels[0];
    // The chart's sources and their attribution (their licences ask for it), without the notice's
    // "not for navigation": the line is for the sources; the route data has the room it took.
    out.warning.textContent = area.chart.kind === 'real'
      ? `${chartSources(area.chart.notice)} ${area.chart.attribution.join(' ')}`
      : 'Simulated chart of a fictional area.';
    syncForm();
  }

  function setSession(s) {
    session = s;
    // A new run: no search carried over.
    Object.assign(st.sar, { lkp: null, plan: null, picking: false, assigned: null, sitreps: 0 });
    if (!s) return;
    const T = s.own.spec.T;
    const levels = Object.keys(st.area.chart.contours).map(Number).sort((a, b) => a - b);
    const want = T + 2;
    st.settings.safetyContour = levels.find((l) => l >= want) ?? levels[levels.length - 1];
    st.settings.safetyDepth = Math.ceil(want);
    st.settings.deepContour = levels.find((l) => l >= st.settings.safetyContour * 2) ?? levels[levels.length - 1];
    st.follow = true;
    // Each run starts with the standard vector time (the radar's vectors use it too) and the
    // picture on: targets shown, not CHART ONLY.
    st.vectorMin = 6; st.ais = true; st.chartOnly = false;
    renderer.setFrame(s.projection);
    s.onRebase?.push(shiftFrame);
    // The berthing drill's way in to the berth (js/berthing.js), else the lane's passage.
    setRoute(s.berthing ? buildRoute(s.berthing.waypoints(s.own), { name: `To ${s.berthing.state.berth.name}` })
      : laneRoute(st.area, s.own, { direction: s.scenario.routeDirection ?? 'north', safetyContour: st.settings.safetyContour }));
    syncForm();
  }

  /**
   * The session's frame has moved (js/rebase.js): the view's centre, a pan under way and the route go
   * with it. The route is built again in the new frame; the monitor stays on the leg it was on (by the
   * leg, not the element's index: a turn's arc can come or go with the scale). A check run is run again
   * in the new frame, on the chart as it is now: its result is never one of a chart that has gone.
   */
  function shiftFrame(T, P) {
    st.view.ce = T.e(st.view.ce); st.view.cn = T.n(st.view.cn);
    if (drag) { drag.ce = T.e(drag.ce); drag.cn = T.n(drag.cn); }
    renderer.setFrame(P);
    const O = st.objects;
    O.list = shiftObjects(O.list, T).map((o) => shiftIndex(o, T));
    O.draft = O.draft.map(([e, n]) => [T.e(e), T.n(n)]);
    if (O.mark) O.mark = { ...O.mark, e: T.e(O.mark.e), n: T.n(O.mark.n) };
    if (st.sar.lkp) { st.sar.lkp = { ...st.sar.lkp, e: T.e(st.sar.lkp.e), n: T.n(st.sar.lkp.n) }; sarPlan(); }
    const p = st.plan, r = p.route;
    if (!r) { paintObjects(); return; }
    const was = p.monitor, selected = p.selected, checked = out.check.innerHTML !== '', info = p.info;
    setRoute(buildRoute(r.waypoints.map((w) => ({ ...w, e: T.e(w.e), n: T.n(w.n) })), { name: r.name }));
    const el = was && r.elements[was.index], els = p.route.elements;
    if (el && p.monitor) {
      // The same element (a leg, or the turn after it); a turn that is gone, the leg it led onto.
      let k = els.findIndex((x) => x.leg === el.leg && x.type === el.type);
      if (k < 0) k = els.findIndex((x) => x.type === 'leg' && x.leg === el.leg + 1);
      if (k >= 0) p.monitor.index = k;
      p.monitor.finished = was.finished;
    }
    p.selected = selected;
    p.info = info;
    if (checked) runCheck();
    paintPlan();
  }

  /* ── Route planning ─────────────────────────────────────────────────── */

  /** Takes a route (or null): rebuilds drawing samples and restarts monitoring from own ship. */
  function setRoute(route) {
    const p = st.plan;
    p.route = route;
    p.samples = route ? trackSamples(route) : [];
    p.monitor = route ? createMonitor(route) : null;
    if (route && session) p.monitor.locate(...(session.faults?.fix ?? [session.own.e, session.own.n]));
    p.info = null;
    p.checks = [];
    p.selected = Math.min(p.selected, (route?.waypoints.length ?? 1) - 1);
    out.check.innerHTML = '';
    drawObjects();
    paintPlan();
  }

  /* ── Search and rescue (js/sar.js) ──────────────────────────────────── */

  /** Own ship's position at time t: from her past track (the oldest point it keeps, if t is older), or now. */
  function ownAt(t) {
    const tr = session.track ?? [];
    if (t >= session.time - 1 || !tr.length) return session.own;
    let best = tr[0];
    for (const p of tr) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    return best;
  }
  function setLkp(e, n, t) {
    st.sar.lkp = { e, n, t };
    sarPlan();
  }
  /** The plan again from the last known position, the panel's choices and the weather now. */
  function sarPlan() {
    const S = st.sar;
    S.plan = null;
    if (S.lkp && session) {
      const env = session.own.env ?? {};
      S.plan = planSearch({
        lkp: S.lkp, hours: Math.max(0, session.time + S.inMin * 60 - S.lkp.t) / 3600, object: S.object,
        windKn: env.windKn ?? 0, windFrom: env.windFrom ?? 0, current: env.current ?? null,
        visNm: session.vis?.nm ?? 10, pattern: S.pattern, vsRadiusNm: S.radiusNm, from: session.own
      });
    }
    paintSar();
  }
  function paintSar() {
    if (out.sar.hidden) return;
    const S = st.sar, p = S.plan, f = out.sar.elements;
    f.sarObject.value = S.object; f.sarPattern.value = S.pattern;
    buttons.sarMob.disabled = !session?.mob?.mark;
    buttons.sarAlert.disabled = !session?.sarDrill?.alert;
    out.sarOsc.hidden = !osc?.ships();
    buttons.sarAssign.disabled = !p;
    buttons.sarMine.disabled = !S.assigned?.subs.some((s) => s.mine);
    f.sarRadius.disabled = S.pattern !== 'VS';
    const A = S.assigned, mine = A?.subs.find((s) => s.mine);
    const oscRows = A ? [
      ['OSC', `${esc(A.oscName)} · No. ${A.no}`],
      ['MY AREA', mine ? `${mine.area.lengthNm.toFixed(1)} × ${mine.area.widthNm.toFixed(1)}${unit(' NM')} · S ${(A.spacingM / NM).toFixed(2)}${unit(' NM')} · ${mine.index + 1}${unit(` of ${A.subs.length}`)}` : 'None']
    ] : [];
    const rows = (list) => list.map(([k, v]) => `<dt>${k}</dt><dd data-sar="${k.toLowerCase().replace(/ /g, '-')}">${v}</dd>`).join('');
    if (!p || !session) { put(out.sarOut, `<dt>LKP</dt><dd>OWN SHIP, MOB or PICK</dd>${rows(oscRows)}`); return; }
    const P = session.projection ?? st.area.projection;
    const ll = (q) => { const [la, lo] = P.toLatLon(q.e, q.n); return `${formatLat(la)}<br>${formatLon(lo)}`; };
    const hrs = Math.max(0, session.time - S.lkp.t) / 3600;
    const env = session.own.env ?? {};
    const sog = session.sensors().sog;
    put(out.sarOut, [
      ['LKP', `${ll(S.lkp)}<br>${Math.floor(hrs)} h ${String(Math.floor((hrs * 60) % 60)).padStart(2, '0')} min`],
      ['WIND', `${pad3(Math.round(env.windFrom ?? 0) % 360)}${unit('°')} ${Math.round(env.windKn ?? 0)}${unit(' kn')} · VIS ${(session.vis?.nm ?? 10).toFixed(1)}${unit(' NM')}`],
      ['LEEWAY', `${p.drift.leewayKn.toFixed(2)}${unit(' kn')} ${pad3(Math.round(p.drift.dirs.left) % 360)}${unit('°')}–${pad3(Math.round(p.drift.dirs.right) % 360)}${unit('°')}`],
      ['DATUM', ll(p.drift.datum)],
      ['DRIFT', `${p.drift.driftNm.toFixed(2)}${unit(' NM')} · E ${p.E.toFixed(2)}${unit(' NM')}`],
      ['AREA', `${p.area.lengthNm.toFixed(1)} × ${p.area.widthNm.toFixed(1)}${unit(' NM')}`],
      ['S', `${p.spacing.S.toFixed(2)}${unit(' NM')} (${p.spacing.Su.toFixed(2)} × ${p.spacing.fw})`],
      ['TRACK', `${p.lengthNm.toFixed(1)}${unit(' NM')}${sog > 0.5 ? ` · ${Math.round((p.lengthNm / sog) * 60)}${unit(` min at ${sog.toFixed(1)} kn`)}` : ''}`],
      ...oscRows
    ].map(([k, v]) => `<dt>${k}</dt><dd data-sar="${k.toLowerCase().replace(/ /g, '-')}">${v}</dd>`).join(''));
  }
  /**
   * The On-Scene Coordinator's assignment as it reached her ({ area, spacingM, object, ids, osc, no }):
   * every ship's sub-area, named by `name(id)`, hers (`me`) with its parallel sweep from where she is.
   */
  function setAssigned(m, { name = (id) => String(id), me = null } = {}) {
    if (!m) { st.sar.assigned = null; paintSar(); return; }
    const subs = splitArea(m.area, m.ids.length).map((area, index) => {
      const id = m.ids[index], mine = id === me;
      return { id, name: name(id), area, index, mine, sweep: mine ? parallelSweep({ area, spacingM: m.spacingM, from: session?.own ?? null }) : null };
    });
    st.sar.assigned = { no: m.no ?? 1, osc: m.osc, oscName: name(m.osc), spacingM: m.spacingM, object: m.object, subs, area: m.area };
    if (SEARCH_OBJECTS[m.object]) st.sar.object = m.object;
    paintSar();
  }
  /**
   * A situation report (IAMSAR Vol. III, the SITREP's short form) from the search as it stands: who, what is
   * searched for, the datum, the area and the ships on it, the weather, and the next report.
   */
  function sitrep() {
    const S = st.sar, p = S.plan, A = S.assigned, env = session?.own.env ?? {};
    if (!session) return '';
    S.sitreps = (S.sitreps ?? 0) + 1;
    const P = session.projection ?? st.area.projection;
    const pos = (q) => { const [la, lo] = P.toLatLon(q.e, q.n); return `${formatLat(la, 1)} ${formatLon(lo, 1)}`; };
    const obj = (SEARCH_OBJECTS[A?.object ?? S.object]?.label ?? 'search object').replace(/ \(.*\)$/, '');
    const parts = [`SITREP ${S.sitreps}.`, `Search for ${obj.toLowerCase()}.`];
    if (p) parts.push(`Datum ${pos(p.drift.datum)}.`);
    if (A) parts.push(`Area ${A.area.lengthNm.toFixed(1)} x ${A.area.widthNm.toFixed(1)} miles, ${A.subs.length} ship${A.subs.length === 1 ? '' : 's'}, parallel sweep, spacing ${(A.spacingM / NM).toFixed(1)} miles.`);
    else if (p) parts.push(`Area ${p.area.lengthNm.toFixed(1)} x ${p.area.widthNm.toFixed(1)} miles, ${SAR_PATTERNS[S.pattern].toLowerCase()}, spacing ${p.spacing.S.toFixed(1)} miles.`);
    parts.push(`Wind ${pad3(Math.round(env.windFrom ?? 0) % 360)} ${Math.round(env.windKn ?? 0)} knots, visibility ${(session.vis?.nm ?? 10).toFixed(0)} miles.`);
    parts.push('Nothing found, search continuing. Next SITREP 30 minutes.');
    // The VHF's call is 240 characters at most (js/net/codec.js VHF_MAX).
    return parts.join(' ').slice(0, 240);
  }
  out.sar.addEventListener('change', () => {
    const S = st.sar, f = out.sar.elements, num = (el, lo, hi, d) => { const v = Number(el.value); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    S.object = SEARCH_OBJECTS[f.sarObject.value] ? f.sarObject.value : S.object;
    S.pattern = SAR_PATTERNS[f.sarPattern.value] ? f.sarPattern.value : S.pattern;
    S.agoMin = num(f.sarAgo, 0, 1440, 0);
    S.inMin = num(f.sarIn, 0, 1440, 0);
    S.radiusNm = num(f.sarRadius, 0.5, 5, SAR_GUIDE.vsRadiusNm);
    sarPlan();
  });
  out.sar.addEventListener('submit', (ev) => ev.preventDefault());

  /* ── Mariner's objects ──────────────────────────────────────────────── */

  /** AUTO's objects again (the route or the safety contour changed), and the list. */
  function drawObjects() {
    const O = st.objects, r = st.plan.route;
    O.drawn = O.auto && r && st.area ? autoObjects(st.area, r, { safetyContour: st.settings.safetyContour, lights: st.area.chart.lights ?? [] }) : [];
    // Parallel index lines: AUTO's on a strait passage; the hand-placed ones drawn again on the route as it is.
    if (O.auto && r && st.area && PINDEX_AREAS.includes(st.area.id)) O.drawn = O.drawn.concat(autoIndexLines(r, indexRefs()));
    if (O.list.some((o) => o.kind === 'pindex')) O.list = O.list.map((o) => (o.kind === 'pindex' ? (r ? reindex(r, o) : null) : o)).filter(Boolean);
    O.along = null;
    paintObjects();
  }
  /** The chart's references for index lines (js/pindex.js), kept for its area. */
  function indexRefs() {
    const O = st.objects;
    if (O.refsOf !== st.area) { O.refs = indexReferences(st.area?.chart); O.refsOf = st.area; }
    return O.refs;
  }
  /** Every object shown and watched: AUTO's (while on) and the mariner's own. */
  const objects = () => (st.objects.auto ? st.objects.drawn.concat(st.objects.list) : st.objects.list);
  function paintObjects() {
    const O = st.objects;
    // The plan's parallel index lines, for the radar and the drill (js/pindex.js); `rev` counts each change.
    O.pindex = objects().filter((o) => o.kind === 'pindex');
    O.rev = (O.rev ?? 0) + 1;
    out.objAuto.checked = O.auto;
    for (const b of root.querySelectorAll('[data-act="objTool"]')) b.setAttribute('aria-pressed', String(O.tool === b.dataset.tool));
    const n = (k) => O.drawn.filter((o) => o.kind === k).length;
    const plural = (v, one, many) => `${v} ${v === 1 ? one : many}`;
    out.objSum.textContent = !O.auto ? 'AUTO off: only the objects drawn by hand.'
      : !st.plan.route ? 'AUTO: no route to draw them along.'
        : `AUTO (${st.settings.safetyContour} m safety contour): ${plural(n('nogo'), 'no-go area', 'no-go areas')}, ${plural(n('abort'), 'abort point', 'abort points')}, ${plural(n('clearing'), 'clearing bearing', 'clearing bearings')}${n('pindex') ? `, ${plural(n('pindex'), 'parallel index line', 'parallel index lines')}` : ''}.`;
    const listed = objects().filter((o) => !o.auto || o.kind !== 'nogo');
    out.objs.innerHTML = listed.map((o) => { const label = o.kind === 'pindex' ? indexLabel(o) : objectLabel(o); return html`<li class="ec-obj-${o.kind}"><span>${esc(label)}</span>${o.auto
      ? '<span class="ec-obj-tag">AUTO</span>'
      : html`<button type="button" data-act="objDelete" data-id="${esc(o.id)}" aria-label="Delete ${esc(label)}" title="Delete">×</button>`}</li>`; }).join('');
  }
  out.objAuto.addEventListener('change', () => { st.objects.auto = out.objAuto.checked; drawObjects(); if (out.check.childElementCount) runCheck(); });
  /** A click on the chart with an object tool: a corner, an abort point, a light or the clearing line. */
  function objectClick(e, n, x, y) {
    const O = st.objects;
    if (O.tool === 'nogo') {
      const first = O.draft[0];
      if (first && O.draft.length >= 3) {
        const [fx, fy] = renderer.toScreen(st.view, first[0], first[1]);
        if (Math.hypot(fx - x, fy - y) < 12) { closeNogo(); return; }
      }
      O.draft.push([e, n]);
    } else if (O.tool === 'abort') {
      const r = st.plan.route;
      const p = r && nearestOnTrack(r, e, n);
      if (!p || p.d > 500) return;
      const k = ++O.count.abort;
      O.list.push({ kind: 'abort', id: `AB-U${k}`, name: `ABORT U${k}`, e: p.e, n: p.n, s: p.s, leg: p.leg, auto: false });
      O.tool = null;
    } else if (O.tool === 'clearing') {
      if (!O.mark) {
        // The light nearest the click (within 16 px), else the point clicked.
        let best = null, bestD = 16;
        for (const l of st.area.chart.lights ?? []) {
          const [sx, sy] = renderer.toScreen(st.view, l.e, l.n);
          const d = Math.hypot(sx - x, sy - y);
          if (d < bestD) { bestD = d; best = l; }
        }
        O.mark = best ? { e: best.e, n: best.n, name: best.name ?? 'light' } : { e, n, name: 'mark' };
      } else {
        const safe = st.plan.route ? nearestOnTrack(st.plan.route, e, n) : session?.own;
        const k = ++O.count.clearing;
        O.list.push({ ...clearingThrough(O.mark, e, n, safe), id: `CB-U${k}` });
        O.mark = null; O.tool = null;
      }
    } else if (O.tool === 'pindex') {
      // The reference nearest the click (within 16 px), else the point clicked (a headland's edge); the leg it
      // lies abeam of.
      const r = st.plan.route;
      if (!r) return;
      let best = null, bestD = 16;
      for (const q of indexRefs()) {
        const [sx, sy] = renderer.toScreen(st.view, q.e, q.n);
        const d = Math.hypot(sx - x, sy - y);
        if (d < bestD) { bestD = d; best = q; }
      }
      const ref = best ?? { e, n, name: 'Mark', kind: 'mark' };
      const k = (O.count.pindex = (O.count.pindex ?? 0) + 1);
      O.list.push(indexLine(r, legFor(r, ref), ref, { id: `PI-U${k}`, auto: false }));
      O.tool = null;
    }
    paintObjects();
    if (out.check.childElementCount) runCheck();
  }
  function closeNogo() {
    const O = st.objects;
    if (O.draft.length >= 3) { const k = ++O.count.nogo; O.list.push({ kind: 'nogo', id: `NG-U${k}`, ring: O.draft, auto: false }); }
    O.draft = []; O.tool = null;
    paintObjects();
    if (out.check.childElementCount) runCheck();
  }
  /** An object tool picked (or none): what was being drawn is dropped; EDIT ON CHART and FIX go off. */
  function objectTool(t) {
    const O = st.objects;
    O.tool = t; O.draft = []; O.mark = null;
    if (t) { st.plan.editing = false; st.fixArmed = false; paintSource(); syncForm(); }
    paintObjects();
  }
  /**
   * The objects' alerts at the ECDIS position (MSC.530 user-defined objects), and the abort points
   * passed since the last call (for the record).
   */
  function monitorObjects(pos, { cog, sog, minutes, along, length }) {
    const list = objects();
    const passed = abortsPassed(list, st.objects.along, along);
    st.objects.along = along;
    return { alerts: watchObjects(list, pos, { cog, sog, minutes, along, length }), passed };
  }
  /** Rebuilds the route after an edit of its waypoints. */
  function editWaypoints(fn) {
    const p = st.plan;
    if (!p.route) return;
    const wps = p.route.waypoints.map((w) => ({ ...w }));
    fn(wps);
    setRoute(buildRoute(wps, { name: p.route.name }));
  }
  function paintPlan() {
    const p = st.plan, r = p.route;
    out.routeName.textContent = r ? r.name : 'no route';
    if (!r || !st.area) { out.wpts.innerHTML = ''; return; }
    const P = session?.projection ?? st.area.projection;
    out.wpts.innerHTML = r.waypoints.map((w, i) => {
      const [lat, lon] = P.toLatLon(w.e, w.n);
      const leg = r.legs[i - 1];
      return html`<tr data-wp="${i}" class="${i === p.selected ? 'is-sel' : ''}" aria-selected="${i === p.selected}">
        <th scope="row" class="ec-col-wp"><button type="button" class="ec-wp-name" data-act="wpSelect" data-i="${i}">${esc(w.name)}</button></th>
        <td class="ec-pos ec-col-pos">${formatLat(lat)}<br>${formatLon(lon)}</td>
        <td class="ec-col-num"><input type="number" name="xtd" data-i="${i}" min="20" max="2000" step="10" value="${w.xtdM}" aria-label="${esc(w.name)} cross-track limit in metres"></td>
        <td class="ec-col-num"><input type="number" name="rad" data-i="${i}" min="0" max="5000" step="50" value="${w.radiusM}" aria-label="${esc(w.name)} turn radius in metres"${i === 0 || i === r.waypoints.length - 1 ? ' disabled' : ''}></td>
        <td class="ec-col-num ec-crs">${leg ? `${String(Math.round(leg.course) % 360).padStart(3, '0')}°` : '—'}</td>
        <td class="ec-col-num ec-dist">${leg ? (leg.length / NM).toFixed(2) : '—'}</td>
        <td class="ec-col-del"><button type="button" class="ec-wp-del" data-act="wpDelete" data-i="${i}" aria-label="Delete ${esc(w.name)}" title="Delete waypoint"${r.waypoints.length <= 2 ? ' disabled' : ''}>×</button></td>
      </tr>`;
    }).join('');
  }
  out.wpts.addEventListener('change', (ev) => {
    const el = ev.target;
    // By selector, not instanceof: in a panel's own window the inputs belong to that window's realm.
    if (!el.matches('input[data-i]')) return;
    const i = Number(el.dataset.i), v = Number(el.value);
    if (!Number.isFinite(v)) return;
    editWaypoints((wps) => {
      if (el.name === 'xtd') wps[i].xtdM = Math.min(2000, Math.max(20, v));
      else wps[i].radiusM = Math.min(5000, Math.max(0, v));
    });
  });
  // What a passed check found clear. Where the scheme has zones only the track is held off the
  // separation line (the lanes' corridors reach it there): see checkRoute.
  function passedWhat(area, contour) {
    const tss = area.chart.tss;
    if (tss?.zones?.length && tss?.lines?.length) {
      return `no land, ${contour} m safety contour or separation zone found at the points checked across each leg's corridor, and the track clear of the separation line`;
    }
    return `no land, ${contour} m safety contour, separation zone or separation line found at the points checked across each leg's corridor`;
  }
  // The heights the shown check read (the chart's, and a basin's tiles): when they change it is run again.
  let checkChart = null, checkBasin = null;
  const revised = () => (st.area.chart?.rev ?? 0) !== checkChart || (st.area.basin?.rev ?? 0) !== checkBasin;
  function runCheck() {
    const p = st.plan;
    if (!p.route) return;
    checkChart = st.area.chart?.rev ?? 0; checkBasin = st.area.basin?.rev ?? 0;
    p.checks = checkRoute(p.route, st.area, st.settings).concat(checkObjects(p.route, st.objects.list));
    out.check.innerHTML = p.checks.length
      ? p.checks.map((f) => `<li class="ec-${f.kind === 'zone' ? 'caution' : 'warning'}"><span class="ec-check-msg">${esc(f.text)}</span></li>`).join('')
      : `<li class="ec-ok"><span class="ec-check-msg">Route check passed: ${passedWhat(st.area, st.settings.safetyContour)} (every ${(st.area.scenario?.routeGuide ?? ROUTE_GUIDE).checkStepM} m along it). A sampled check, not proof that every point is clear.</span></li>`;
  }

  function syncFilter(f) {
    buttons.filter.setAttribute('aria-pressed', String(f.on));
    out.filterOn.checked = f.on;
    out.filterState.textContent = f.on ? 'ON' : 'OFF';
    for (const b of out.filter.querySelectorAll('[data-filter]')) {
      const key = b.dataset.filter;
      b.setAttribute('aria-pressed', String(key === 'rangeNm' ? f.rangeNm === Number(b.value) : f[key]));
    }
  }
  out.filterOn.addEventListener('change', () => onFilter?.({ on: out.filterOn.checked }));
  out.filter.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-filter]');
    if (!b) return;
    const key = b.dataset.filter;
    onFilter?.({ [key]: key === 'rangeNm' ? Number(b.value) : b.getAttribute('aria-pressed') !== 'true' });
  });

  function syncForm() {
    const S = st.settings;
    for (const k of ['safetyContour', 'shallowContour', 'deepContour', 'safetyDepth', 'shades']) form.elements[k].value = String(S[k]);
    form.elements.shallowPattern.checked = !!S.shallowPattern;
    form.elements.graticule.checked = !!S.graticule;
    form.elements.scamin.checked = S.scamin !== false;
    form.elements.vectorMin.value = String(st.vectorMin);
    form.elements.lookAheadMin.value = String(st.lookAheadMin);
    buttons.category.textContent = CATEGORY_LABEL[S.category];
    buttons.palette.textContent = S.palette.toUpperCase();
    const brill = brillOf(S);
    buttons.brill.textContent = brill === null ? 'BRILL' : `BRILL ${brill + 1}`;
    buttons.brill.disabled = brill === null;
    onBrill?.(brill);
    const orientText = { north: 'N UP', course: 'C UP', head: 'H UP' }[st.orientation];
    orientCap.textContent = orientText;
    out.orient.textContent = ORIENTATIONS[st.orientation];
    paintMotion();
    out.vector.innerHTML = `${st.vectorMin}${unit(' min T')}`;
    const press = (b, on) => b.setAttribute('aria-pressed', String(!!on));
    press(buttons.centre, st.follow);
    press(buttons.vrm, st.vrm.on);
    press(buttons.ebl, st.ebl.on);
    press(buttons.track, st.track);
    press(buttons.overlay, st.overlay);
    press(buttons.ais, st.ais);
    buttons.filter.setAttribute('aria-expanded', String(!out.filter.hidden));
    press(buttons.chartOnly, st.chartOnly);
    press(buttons.charts, !form.hidden);
    press(buttons.chart1, !out.chart1.hidden);
    press(buttons.plan, !out.plan.hidden);
    press(buttons.planEdit, st.plan.editing);
    press(buttons.sar, !out.sar.hidden);
    press(buttons.sarPick, st.sar.picking);
    root.classList.toggle('is-editing', st.plan.editing);
    root.dataset.palette = S.palette;
    if (!out.chart1.hidden) paintChart1();
  }

  /*
   * Chart 1 symbol browser: built on first opening, repainted in the current
   * palette. The rhythm cursors move only when the simulation time does, and
   * only the strips scrolled into view are repainted.
   */
  let chart1 = null, chart1Time = null;
  const chart1Seen = new Set();
  const chart1Observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) { chart1Seen.delete(e.target); continue; }
        chart1Seen.add(e.target);
        // A strip scrolled into view is painted at the current time, even while paused.
        const c = chart1?.find((x) => x.el === e.target);
        if (c && chart1Time !== null) c.r.drawRhythm(c.entry.record.character, st.settings.palette, chart1Time);
      }
    }, { root: out.chart1List })
    : null;
  function buildChart1() {
    chart1 = [];
    const cat = chart1Catalogue();
    const cycleLabel = (rec) => {
      const c = rec.character;
      if (c.kind === 'F' && !c.alternating) return 'fixed';
      return `${Math.round(c.cycle * 10) / 10} s`;
    };
    out.chart1List.innerHTML = cat.map((s, si) => html`
      <section class="ec-c1-sec" aria-label="${esc(s.title)}">
        <h4 class="ec-c1-sec-head"><span class="ec-ref">${esc(s.ref)}</span><span class="ec-c1-sec-title">${esc(s.title)}</span><span class="ec-c1-count">${s.items.length}</span></h4>
        <ul class="ec-c1-grid">${s.items.map((it, ii) => html`
          <li class="ec-c1-card">
            <div class="ec-c1-tile"><canvas class="ec-sym" data-sym="${si}.${ii}" width="64" height="64" aria-hidden="true"></canvas></div>
            <div class="ec-c1-meta">
              <div class="ec-c1-row"><b class="ec-c1-name">${esc(it.title)}</b>${it.label ? html`<code class="ec-c1-code">${esc(it.label)}</code>` : ''}</div>
              <p class="ec-c1-desc">${esc(it.text)}</p>
              ${it.record ? html`<div class="ec-c1-rhythm-wrap"><canvas class="ec-rhythm" data-rhythm="${si}.${ii}" width="180" height="16" role="img" aria-label="Rhythm of ${esc(it.label)} over ${it.record.character.cycle} s"></canvas><span class="ec-c1-cycle">${cycleLabel(it.record)}</span></div>` : ''}
            </div>
          </li>`).join('')}</ul>
      </section>`).join('');
    const at = (key) => { const [si, ii] = key.split('.').map(Number); return cat[si].items[ii]; };
    for (const c of out.chart1List.querySelectorAll('canvas[data-sym]')) chart1.push({ r: createChartRenderer(c), entry: at(c.dataset.sym), kind: 'sym', el: c });
    for (const c of out.chart1List.querySelectorAll('canvas[data-rhythm]')) {
      chart1.push({ r: createChartRenderer(c), entry: at(c.dataset.rhythm), kind: 'rhythm', el: c });
      chart1Observer?.observe(c);
    }
  }
  /** Repaints everything (t null: on opening or a palette change) or moves the rhythm cursors to time t. */
  function paintChart1(t = null) {
    if (!chart1) buildChart1();
    if (t !== null && t === chart1Time) return;
    if (t !== null) chart1Time = t;
    const pal = st.settings.palette;
    for (const c of chart1) {
      if (c.kind === 'sym') { if (t === null) c.r.drawSymbol(c.entry, pal); }
      else if (t === null || !chart1Observer || chart1Seen.has(c.el)) c.r.drawRhythm(c.entry.record.character, pal, t ?? chart1Time);
    }
  }

  form.addEventListener('change', () => {
    const S = st.settings, f = form.elements;
    const contourWas = S.safetyContour;
    S.safetyContour = Number(f.safetyContour.value);
    S.shallowContour = Math.min(Number(f.shallowContour.value), S.safetyContour);
    S.deepContour = Math.max(Number(f.deepContour.value), S.safetyContour);
    S.safetyDepth = Math.max(1, Number(f.safetyDepth.value) || S.safetyDepth);
    S.shades = Number(f.shades.value);
    S.shallowPattern = f.shallowPattern.checked;
    S.graticule = f.graticule.checked;
    S.scamin = f.scamin.checked;
    st.vectorMin = Number(f.vectorMin.value);
    st.lookAheadMin = Number(f.lookAheadMin.value);
    // AUTO's objects and a route check shown against the old safety contour no longer hold: again.
    if (S.safetyContour !== contourWas) drawObjects();
    if (S.safetyContour !== contourWas && out.check.childElementCount) runCheck();
    syncForm();
  });

  /** One settings panel at a time over the chart. */
  /*
   * One overlay panel at a time. Opening one moves focus into it;
   * closing gives focus back to whatever opened it (or its button).
   */
  let panelOpener = null;
  function togglePanel(name) {
    const panel = out[name], open = panel.hidden;
    if (open) {
      const d = root.ownerDocument;
      const a = d.activeElement;
      panelOpener = a && a.nodeType === 1 && a !== d.body && !out[name].contains(a) ? a : buttons[name === 'settings' ? 'charts' : name];
    }
    for (const k of ['settings', 'chart1', 'plan', 'filter', 'sar']) out[k].hidden = true;
    panel.hidden = !open;
    // Chart 1 focuses its scrolling list, so the arrow and page keys scroll it; the settings
    // take the focus too, so a key pressed next goes to them and does not steer the ship.
    if (open) (name === 'chart1' ? out.chart1List : panel).focus({ preventScroll: true });
    // Editing is armed only while PLAN is on screen: a click on the chart must not add a waypoint unseen.
    if (out.plan.hidden) st.plan.editing = false;
    if (out.sar.hidden) st.sar.picking = false;
    if (name === 'sar' && open) paintSar();
    if (name === 'plan' && open) paintPlan();
    syncForm();
    if (!open && name !== 'settings') {
      const back = panelOpener?.isConnected && !panelOpener.closest('[hidden]') ? panelOpener : buttons[name];
      panelOpener = null;
      back?.focus({ preventScroll: true });
    }
  }
  const actions = {
    charts() { togglePanel('settings'); },
    filter() { togglePanel('filter'); },
    chart1() { togglePanel('chart1'); },
    chart1Close() { if (!out.chart1.hidden) togglePanel('chart1'); },
    plan() { togglePanel('plan'); },
    sar() { togglePanel('sar'); },
    sarOwn() { if (session) { const t = session.time - st.sar.agoMin * 60, p = ownAt(t); setLkp(p.e, p.n, t); } },
    sarMob() { const m = session?.mob?.mark; if (m) setLkp(m.e, m.n, m.t); },
    sarAlert() { const d = session?.sarDrill; if (d?.alert) { st.sar.object = d.sc.object; setLkp(d.alert.lkp.e, d.alert.lkp.n, d.alert.lkp.t); } },
    sarPick() { st.sar.picking = !st.sar.picking; if (st.sar.picking) { st.plan.editing = false; objectTool(null); } syncForm(); },
    sarRoute() { const p = st.sar.plan; if (p?.waypoints.length > 1) setRoute(patternRoute(p.waypoints, { name: `SAR ${p.pattern}`, spacingM: p.spacing.S * NM })); },
    sarClear() { st.sar.lkp = null; st.sar.picking = false; sarPlan(); syncForm(); },
    sarAssign() {
      const p = st.sar.plan, ships = osc?.ships();
      if (!p || !ships?.length) return;
      const order = assignSearch(p.area, ships);
      osc.assign({ area: p.area, spacingM: Math.round(p.spacing.S * NM), object: st.sar.object, ids: order.map((x) => x.id) });
    },
    sarMine() { const m = st.sar.assigned?.subs.find((s) => s.mine); if (m?.sweep.length > 1) setRoute(patternRoute(m.sweep, { name: `SAR area ${st.sar.assigned.no}`, spacingM: st.sar.assigned.spacingM })); },
    sarSitrep() { osc?.sitrep(sitrep()); },
    planEdit() { st.plan.editing = !st.plan.editing; if (st.plan.editing) objectTool(null); syncForm(); },
    objTool(b) { objectTool(st.objects.tool === b.dataset.tool ? null : b.dataset.tool); },
    objDelete(b) { st.objects.list = st.objects.list.filter((o) => o.id !== b.dataset.id); paintObjects(); if (out.check.childElementCount) runCheck(); },
    // The position source: the GNSS, or dead reckoning from the position shown; a fix the mariner plots.
    possrc() { const f = session?.faults; if (f) { f.setSource(f.source === 'dr' ? 'gnss' : 'dr'); st.fixArmed = false; paintSource(); } },
    fix() { if (session?.faults) { st.fixArmed = !st.fixArmed; paintSource(); } },
    planCheck() { runCheck(); },
    planLane() { if (session) setRoute(laneRoute(st.area, session.own, { direction: session.scenario.routeDirection ?? 'north', safetyContour: st.settings.safetyContour })); },
    wpSelect(b) { st.plan.selected = Number(b.dataset.i); paintPlan(); },
    wpDelete(b) {
      const i = Number(b.dataset.i);
      editWaypoints((wps) => { if (wps.length > 2) wps.splice(i, 1); });
    },
    ack() { onAck?.(); },
    silence() { onSilence?.(); },
    chartOnly() { st.chartOnly = !st.chartOnly; syncForm(); },
    stnd() {
      // The IMO standard display: layers only; the mariner's safety settings stay as set.
      Object.assign(st.settings, { category: 'standard', custom: null });
      st.chartOnly = false;
      syncForm();
    },
    category() { const S = st.settings; S.category = CATEGORIES[(CATEGORIES.indexOf(S.category) + 1) % CATEGORIES.length]; syncForm(); },
    // One palette for the bridge's displays: the radar follows (its day, or night for dusk and night).
    palette() { const S = st.settings; S.palette = PALETTE_IDS[(PALETTE_IDS.indexOf(S.palette) + 1) % PALETTE_IDS.length]; syncForm(); onPalette?.(S.palette); },
    // DUSK's or NIGHT's brilliance, one step up, from the brightest back to the palette as calibrated.
    brill() {
      const S = st.settings, key = S.palette === 'dusk' ? 'brillDusk' : S.palette === 'night' ? 'brillNight' : null;
      if (!key) return;
      S[key] = (S[key] + 1) % BRILL_FACTORS.length;
      syncForm();
    },
    zoomIn() { st.rangeIndex = Math.max(0, st.rangeIndex - 1); },
    zoomOut() { st.rangeIndex = Math.min(rangesFor(st.area).length - 1, st.rangeIndex + 1); },
    centre() { st.follow = true; syncForm(); },
    orient() { st.orientation = { north: 'course', course: 'head', head: 'north' }[st.orientation]; syncForm(); },
    vrm() { st.vrm.on = !st.vrm.on; syncForm(); },
    ebl() { st.ebl.on = !st.ebl.on; syncForm(); },
    track() { st.track = !st.track; syncForm(); },
    overlay() { st.overlay = !st.overlay; syncForm(); },
    ais() { st.ais = !st.ais; syncForm(); }
  };
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (b && root.contains(b)) actions[b.dataset.act]?.(b);
  });
  out.sbAlert.addEventListener('click', () => showAlert(out.alertFull.hidden && out.sbAlert.dataset.level !== 'none'));
  for (const [panel, act] of [['chart1', 'chart1'], ['plan', 'plan'], ['filter', 'filter'], ['sar', 'sar']]) {
    out[panel].addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      actions[act]();
    });
  }

  root.addEventListener('pointerdown', (ev) => {
    if (!out.filter.hidden && !ev.target.closest('.ec-filter, [data-act="filter"]')) togglePanel('filter');
  });
  // Tab out of the filter closes it too, leaving the focus where it went.
  out.filter.addEventListener('focusout', (ev) => {
    const to = ev.relatedTarget;
    if (out.filter.hidden || !to || to.closest('.ec-filter, [data-act="filter"]')) return;
    out.filter.hidden = true;
    panelOpener = null;
    syncForm();
  });

  /* Chart interaction: drag to pan, wheel or two fingers to change range, click to pick (js/drag.js). */
  let drag = null;
  const steps = wheelSteps();
  /** Index of the waypoint under (x, y) on the canvas, or -1. */
  function waypointAt(x, y) {
    const wps = st.plan.route?.waypoints ?? [];
    let best = -1, bestD = 12;
    wps.forEach((w, i) => {
      const [sx, sy] = renderer.toScreen(st.view, w.e, w.n);
      const d = Math.hypot(sx - x, sy - y);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }
  canvas.addEventListener('pointermove', (ev) => {
    const r = canvas.getBoundingClientRect();
    st.cursor = [ev.clientX - r.left, ev.clientY - r.top];
  });
  dragSurface(canvas, {
    start(x, y, again) {
      if (!again) canvas.focus();
      const r = canvas.getBoundingClientRect();
      const wp = !again && st.plan.editing ? waypointAt(x - r.left, y - r.top) : -1;
      if (wp >= 0) { st.plan.selected = wp; paintPlan(); }
      drag = { ce: st.view.ce, cn: st.view.cn, wp };
    },
    move(dx, dy, x, y) {
      if (drag.wp >= 0) {
        const r = canvas.getBoundingClientRect();
        const [e, n] = renderer.toWorld(st.view, x - r.left, y - r.top);
        editWaypoints((wps) => { wps[drag.wp].e = e; wps[drag.wp].n = n; });
        return;
      }
      st.follow = false;
      const c = Math.cos(st.view.rot * Math.PI / 180), s = Math.sin(st.view.rot * Math.PI / 180);
      const X = -dx * st.view.scale, Y = dy * st.view.scale;
      st.view.ce = drag.ce + X * c + Y * s;
      st.view.cn = drag.cn - X * s + Y * c;
      syncForm();
    },
    pinch(dir) { if (dir > 0) actions.zoomOut(); else actions.zoomIn(); syncForm(); },
    end({ click, x, y }) { if (click) chartClick({ clientX: x, clientY: y }); drag = null; }
  });
  /** A click on the chart: what is armed (SAR, an object tool, the plan, a fix) takes it, else a target or the pick report. */
  function chartClick(ev) {
    if (drag && st.sar.picking && session) {
      // The last known position, clicked on the chart.
      const r = canvas.getBoundingClientRect();
      const [e, n] = renderer.toWorld(st.view, ev.clientX - r.left, ev.clientY - r.top);
      st.sar.picking = false;
      setLkp(e, n, session.time - st.sar.agoMin * 60);
      syncForm();
      drag = null;
      return;
    }
    if (drag && st.objects.tool) {
      const r = canvas.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      const [e, n] = renderer.toWorld(st.view, x, y);
      objectClick(e, n, x, y);
      drag = null;
      return;
    }
    if (drag && st.plan.editing && (st.plan.route || session?.own)) {
      // A click on open chart inserts a waypoint after the selected one.
      if (drag.wp < 0 && !st.plan.route) {
        // No plan yet (an area with no lane to plan along): the first click starts one from own ship.
        const r = canvas.getBoundingClientRect();
        const [e, n] = renderer.toWorld(st.view, ev.clientX - r.left, ev.clientY - r.top);
        setRoute(buildRoute([{ e: session.own.e, n: session.own.n, name: 'START' }, { e, n, name: 'WP1' }], { name: 'Route' }));
        st.plan.selected = 1;
        paintPlan();
      } else if (drag.wp < 0) {
        const r = canvas.getBoundingClientRect();
        const [e, n] = renderer.toWorld(st.view, ev.clientX - r.left, ev.clientY - r.top);
        const at = st.plan.selected + 1;
        editWaypoints((wps) => {
          const used = new Set(wps.map((w) => w.name));
          let k = wps.length; while (used.has(`WP${k}`)) k++;
          const prev = wps[at - 1];
          wps.splice(at, 0, { e, n, name: `WP${k}`, xtdM: prev.xtdM, radiusM: prev.radiusM });
        });
        st.plan.selected = at;
        paintPlan();
      }
    } else if (drag && st.fixArmed && session?.faults) {
      // A plotted fix: she is there; dead reckoning goes on from it.
      const r = canvas.getBoundingClientRect();
      const [e, n] = renderer.toWorld(st.view, ev.clientX - r.left, ev.clientY - r.top);
      session.faults.setSource('dr');
      session.faults.setFix(e, n);
      st.fixArmed = false;
      paintSource();
      onFix?.(e, n);
    } else if (drag) {
      const r = canvas.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      // A click on a target selects it for the target data; anywhere else gives the pick report.
      const tgt = st.ais && !st.chartOnly ? pickTarget(st.targets, (e, n) => renderer.toScreen(st.view, e, n), x, y, 14) : null;
      if (tgt) { onSelectTarget?.(tgt.id); drag = null; return; }
      const items = renderer.pick(st.view, x, y);
      showPick(items);
      onPick?.(items);
    }
  }
  canvas.addEventListener('pointerleave', () => { st.cursor = null; });
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const dir = Math.sign(wheelTurn(ev));
    if (!dir) return;
    if (ev.shiftKey) { st.vrm.on = true; st.vrm.range = Math.max(20, st.vrm.range * (dir > 0 ? 1.06 : 1 / 1.06)); syncForm(); return; }
    if (ev.altKey) { st.ebl.on = true; st.ebl.bearing = norm360(st.ebl.bearing + dir); syncForm(); return; }
    const step = steps(ev);
    if (step > 0) actions.zoomOut(); else if (step < 0) actions.zoomIn();
  }, { passive: false });
  canvas.addEventListener('keydown', (ev) => {
    if (st.objects.tool && (ev.key === 'Enter' || ev.key === 'Escape')) {
      // Enter closes a no-go area being drawn; Escape drops what is being drawn.
      if (ev.key === 'Enter' && st.objects.tool === 'nogo') closeNogo(); else objectTool(null);
      ev.preventDefault(); ev.stopPropagation();
      return;
    }
    if (ev.key === '+' || ev.key === '=') actions.zoomOut();
    else if (ev.key === '-') actions.zoomIn();
    else return;
    ev.preventDefault();
  });

  function showPick(items) {
    const box = out.pick;
    if (!items.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<h4 aria-level="3">PICK REPORT</h4>' + items.map((i) => `<p><b>${esc(i.kind)}</b>${i.name ? ` ${esc(i.name)}` : ''}${i.detail ? `<br><span>${esc(i.detail)}</span>` : ''}</p>`).join('');
  }
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /** The position source's readout and buttons: GNSS or DR, FIX armed. */
  function paintSource() {
    const f = session?.faults;
    const dr = !!f?.dr;
    put(out.src, !f ? 'GNSS' : f.gnss === 'lost' ? 'DR · GNSS LOST' : dr ? 'DR' : 'GNSS');
    out.src.classList.toggle('is-dr', dr);
    srcButtons.dr.setAttribute('aria-pressed', String(f?.source === 'dr'));
    srcButtons.fix.setAttribute('aria-pressed', String(!!st.fixArmed));
  }

  function update(dt, extra = {}) {
    if (!session || !st.area) return;
    // A route check shown against heights since revised (tiles come or let go) no longer holds: check again.
    if (checkChart !== null && out.check.childElementCount && st.plan.route && revised()) runCheck();
    const own = session.own;
    // Her position as the ECDIS has it: the GNSS fix, or dead reckoning (js/faults.js).
    const [pe, pn] = session.faults?.fix ?? [own.e, own.n];
    const sen = session.sensors();
    const { w, h } = renderer.size.w ? renderer.size : { w: canvas.clientWidth, h: canvas.clientHeight };
    const ranges = rangesFor(st.area);
    st.rangeIndex = Math.min(st.rangeIndex, ranges.length - 1);
    const range = ranges[st.rangeIndex];
    st.view.scale = scaleForRange(range, w || 600, h || 400);
    st.view.rangeNm = range;
    st.view.rot = st.orientation === 'north' ? 0 : st.orientation === 'head' ? own.heading : sen.cog;
    if (st.follow) {
      // Own ship a third of the way up from the bottom in course/head up, centred in north up.
      const k = st.orientation === 'north' ? 0 : 0.33 * (h || 400) * st.view.scale;
      st.view.ce = pe + Math.sin(st.view.rot * Math.PI / 180) * k;
      st.view.cn = pn + Math.cos(st.view.rot * Math.PI / 180) * k;
    }
    st.targets = extra.targets ?? [];
    const targets = st.ais && !st.chartOnly ? st.targets : null;
    renderer.draw({
      settings: st.settings, view: st.view, time: session.time,
      // (The VTS's shore seat has no ship of her own to show: js/net/vts-seat.js.)
      own: st.chartOnly || session.shore ? null : { ...own, e: pe, n: pn, cog: sen.cog, sog: sen.sog },
      track: st.chartOnly || !st.track || session.shore ? null : session.track,
      targets, vectorMin: st.vectorMin, selected: extra.selected ?? null, blink: extra.blink ?? null,
      vrm: st.chartOnly ? null : st.vrm, ebl: st.chartOnly ? null : st.ebl,
      mob: st.chartOnly ? null : session.mob?.mark ?? null,
      celestial: st.chartOnly ? null : celestialMarks(session),
      cyclone: st.chartOnly ? null : cycloneMarks(session),
      // Coastal navigation (js/coastal.js): its last fix and lines, already in metres.
      coastal: st.chartOnly || !session.coastal?.on ? null : session.coastal.chart,
      anchor: st.chartOnly || !session.anchors ? null : anchorMarks(session),
      cursor: st.cursor, radar: st.overlay && !st.chartOnly ? extra.radar ?? radarImage : null,
      route: st.plan.route && !st.chartOnly ? {
        route: st.plan.route, samples: st.plan.samples, active: st.plan.info?.wp ?? -1,
        selected: st.plan.selected, editing: st.plan.editing, checks: st.plan.checks
      } : null,
      objects: st.chartOnly ? null : objects(), objDraft: st.objects.tool ? st.objects : null,
      sar: st.chartOnly || !st.sar.lkp ? null : st.sar
    });
    if (chart1 && !out.chart1.hidden) paintChart1(session.time);
    // With every picture: where frames are slow the text pass comes only every third one (dt counts 0.1 s at the most).
    paintMotion();
    textClock -= dt;
    if (textClock > 0) return;
    textClock = 0.25;
    const P = session.projection ?? st.area.projection;
    const [lat, lon] = P.toLatLon(pe, pn);
    paintSource();
    put(out.hdg, `${pad3(sen.hdg)}${unit('°')}`);
    put(out.cog, `${pad3(sen.cog)}${unit('°')}`);
    put(out.sog, `${sen.sog.toFixed(1)}${unit(' kn')}`);
    put(out.stw, `${sen.stw.toFixed(1)}${unit(' kn')}`);
    put(out.rot, `${sen.rot >= 0 ? '+' : '−'}${Math.abs(sen.rot).toFixed(0)}${unit('°/min')}`);
    put(out.depth, sen.depth === null ? '***' : `${sen.depth.toFixed(1)}${unit(' m')}`);
    put(out.set, sen.drift > 0.05 ? `${pad3(sen.set)}${unit('°')} ${sen.drift.toFixed(1)}${unit(' kn')}` : '—');
    // The MOB mark's bearing and range from own ship, while there is one.
    const mob = session.mob?.mark;
    out.mob.hidden = out.mobKey.hidden = !mob;
    if (mob) put(out.mob, `${pad3(Math.atan2(mob.e - pe, mob.n - pn) * 180 / Math.PI)}${unit('°')} ${(Math.hypot(mob.e - pe, mob.n - pn) / NM).toFixed(2)}${unit(' NM')}`);
    put(out.pos, `${formatLat(lat)}<br>${formatLon(lon)}`);
    const rangeTxt = `${range} NM`;
    const ratioTxt = `1:${scaleRatio(st.view.scale).toLocaleString('en-GB')}`;
    put(out.range, `${range}${unit(' NM')}`);
    out.ratio.textContent = ratioTxt;
    if (out.sbRange.textContent !== rangeTxt) out.sbRange.textContent = rangeTxt;
    if (out.sbScale.textContent !== ratioTxt) out.sbScale.textContent = ratioTxt;
    put(out.safety, `${st.settings.safetyContour}${unit(' m')}`);
    // With SCAMIN off every object shows at every scale, which the chart says while it lasts.
    const over = scaleRatio(st.view.scale) < COMPILATION_SCALE / 2, all = st.settings.scamin === false;
    out.scale.textContent = over && all ? 'OVERSCALE · SCAMIN OFF' : over ? 'OVERSCALE' : all ? 'SCAMIN OFF' : '';
    out.scale.hidden = !out.scale.textContent;
    const hrs = Math.floor(session.time / 3600), min = Math.floor(session.time / 60) % 60, sec = Math.floor(session.time) % 60;
    out.clock.textContent = `${String(hrs).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    if (st.cursor) {
      const [e, n] = renderer.toWorld(st.view, ...st.cursor);
      const [cl, co] = P.toLatLon(e, n);
      put(out.cpos, `${formatLat(cl)}<br>${formatLon(co)}`);
      put(out.cbrg, `${pad3(Math.atan2(e - pe, n - pn) * 180 / Math.PI)}${unit('°T')}`);
      put(out.crng, `${(Math.hypot(e - pe, n - pn) / NM).toFixed(2)}${unit(' NM')}`);
    }
    // The datum moves on with the clock: the search worked again once a second.
    if (st.sar.lkp && (st.sar.clock -= 0.25) <= 0) { st.sar.clock = 1; sarPlan(); }
    paintRouteBox(st.plan.info);
    paintTarget(st.targets.find((t) => t.id === extra.selected) ?? null);
    const alerts = extra.alerts ?? [];
    const alertHtml = alerts.length
      ? alerts.map((a) => `<li class="ec-${a.level ?? 'warning'}${a.flashing ? ' is-unack' : ''}${a.active === false ? ' is-rectified' : ''}" data-alert="${esc(a.id ?? '')}">${esc(a.text)}${a.state === 'rectified' ? '<span class="ec-sr"> (cleared)</span>' : a.flashing ? '<span class="ec-sr"> (unack)</span>' : ''}</li>`).join('')
      : '<li class="ec-quiet">No alerts</li>';
    // Rewritten only on change, so the flashing of unacknowledged alerts keeps its rhythm.
    if (alertHtml !== lastAlertHtml) { out.alerts.innerHTML = alertHtml; lastAlertHtml = alertHtml; }
    // The status bar's alert indicator: the top alert (the list comes highest priority first).
    const top = alerts[0];
    const level = top ? top.level ?? 'warning' : 'none';
    const unack = top ? String(!!top.flashing) : 'false';
    // A rectified alert still waiting for its ACK is shown as cleared, not as a live condition.
    const cleared = String(!!top && top.active === false);
    if (out.sbAlert.dataset.level !== level) out.sbAlert.dataset.level = level;
    if (out.sbAlert.dataset.unack !== unack) out.sbAlert.dataset.unack = unack;
    if (out.sbAlert.dataset.cleared !== cleared) out.sbAlert.dataset.cleared = cleared;
    const sbText = !top ? 'NO ALERT' : top.active === false ? `${top.text} (cleared)` : top.text;
    if (out.sbAlert.textContent !== sbText) {
      out.sbAlert.textContent = sbText;
      // Cut to the bar's room: whole in the tip, and on a click under the bar.
      out.sbAlert.title = top ? sbText : 'The top alert';
      showAlert(!!top && !out.alertFull.hidden);
    }
    // ACK is offered whenever an alert can be acknowledged, cleared-but-unacknowledged ones included.
    buttons.ack.disabled = !alerts.some((a) => a.state === 'unack' || a.state === 'rectified');
  }

  let lastAlertHtml = '';
  let lastTgtHtml = '';
  let shownTgtId = null;
  /** The top alert in full over the chart's corner: the bar has room for its first words only. */
  function showAlert(open) {
    out.alertFull.textContent = open ? out.sbAlert.textContent : '';
    out.alertFull.hidden = !open;
    out.sbAlert.setAttribute('aria-expanded', String(open));
  }

  function paintTarget(t) {
    // A newly picked target: its box scrolled into view in the side column (it sits below the
    // route box, under the fold on a short display).
    if (t && t.id !== shownTgtId) {
      const box = out.tgt.closest('.ec-box'), side = box.closest('.ec-side');
      if (box.offsetTop + box.offsetHeight > side.scrollTop + side.clientHeight || box.offsetTop < side.scrollTop) side.scrollTop = box.offsetTop - 4;
    }
    shownTgtId = t?.id ?? null;
    out.tgtName.textContent = t ? (t.kind === 'ais' ? t.static.name || String(t.mmsi) : `TT ${t.number}`) : 'NONE';
    const rows = targetData(t);
    const html = rows.length ? rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd${k === 'TYPE' ? ' class="tgt-type"' : ''}>${esc(v)}</dd>`).join('') : '<dt>SEL</dt><dd>Click a target</dd>';
    if (html !== lastTgtHtml) { out.tgt.innerHTML = html; lastTgtHtml = html; }
    out.tgt.classList.toggle('is-danger', !!t?.dangerous);
  }
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
  const hmm = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
  function paintRouteBox(i) {
    out.rmon.textContent = i ? (i.finished ? 'ROUTE END' : 'MONITORED') : 'NOT MONITORED';
    out.rmon.dataset.state = i ? (i.finished ? 'end' : 'on') : 'off';
    const set = (k, v) => { out[k].textContent = v; };
    const setHtml = (k, v) => { out[k].innerHTML = v; };
    if (!i) { for (const k of ['wpt', 'wbrg', 'wdist', 'xtd', 'wttg', 'weta', 'cts', 'next', 'wop', 'ttg']) set(k, '***'); set('wptNo', ''); return; }
    set('wptNo', `${i.wp}/${i.wpCount}`);
    set('wpt', i.wpName);
    setHtml('wbrg', `${pad3(i.brg)}${unit('°')}`);
    setHtml('wdist', `${(i.dist / NM).toFixed(2)}${unit(' NM')}`);
    setHtml('xtd', `${Math.abs(i.xtd).toFixed(0)}${unit(' m')} <span class="ec-dir">${i.xtd >= 0 ? 'S' : 'P'}</span>`);
    out.xtd.classList.toggle('is-over', Math.abs(i.xtd) > i.xtdLimit);
    out.xtd.title = `Cross-track limit ${i.xtdLimit} m (exercise guide)`;
    setHtml('cts', `${pad3(i.course)}${unit('°')}`);
    setHtml('next', i.nextCourse === null ? '—' : `${pad3(i.nextCourse)}${unit('°')}`);
    setHtml('wop', i.wopTime === null ? '—' : `${mmss(i.wopTime)}${unit(' min')}`);
    setHtml('ttg', i.ttg === null ? '—' : `${hmm(i.ttg)}${unit(' h')}`);
    setHtml('wttg', i.wpTtg === null ? '—' : i.wpTtg < 3600 ? `${mmss(i.wpTtg)}${unit(' min')}` : `${hmm(i.wpTtg)}${unit(' h')}`);
    const utc = session?.dsc?.utc?.();
    setHtml('weta', i.wpTtg === null || !Number.isFinite(utc) ? '—' : `${hhmmDay(utc + i.wpTtg)}${unit(' UTC')}`);
  }
  /** A time of day (s, any day) as hh:mm. */
  function hhmmDay(s) {
    const d = ((Math.floor(s / 60) % 1440) + 1440) % 1440;
    return `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`;
  }

  /** Route monitoring step (called by the bridge with the latest sensors). */
  function monitorRoute(own, motion) {
    const p = st.plan;
    p.info = p.monitor ? p.monitor.update(own, motion) : null;
    return p.info;
  }

  return {
    state: st, renderer, setArea, setSession, update, setRoute, monitorRoute, monitorObjects, runCheck, syncFilter,
    // True motion: centre the overview between the limits of the forecast and her fix.
    showCyclone() {
      const { points } = cycloneMarks(session);
      const [e, n] = session.faults.fix;
      st.chartOnly = false; st.orientation = 'north'; st.follow = false;
      st.rangeIndex = rangesFor(st.area).length - 1;
      st.view.ce = (Math.min(e, ...points.map((p) => p.x - p.r)) + Math.max(e, ...points.map((p) => p.x + p.r))) / 2;
      st.view.cn = -(Math.min(-n, ...points.map((p) => p.y - p.r)) + Math.max(-n, ...points.map((p) => p.y + p.r))) / 2;
      syncForm();
    },
    setSarAssigned: setAssigned,
    setRadarImage(img) { radarImage = img; },
    setPalette(p) { st.settings.palette = p; syncForm(); }
  };
}

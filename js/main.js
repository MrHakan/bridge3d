/* ==========================================================================
   Bridge 3D — Application shell
   --------------------------------------------------------------------------
   Wires the stations together around one simulation session:
     · Window — the 3D view from own ship's bridge (view3d.js)
     · ECDIS  — electronic chart display (ecdis.js)
     · Radar  — X-band PPI (radar.js)
     · Conning — helm, engine telegraph and the main readouts
   Layouts: the full bridge (all four) or one station filling the screen.
   ========================================================================== */

import { MED_VOYAGES, MED_PORTS, findVoyage } from './areas/med.js';
import { createVoyageLog, idbStore, pruneVoyages, voyageId } from './voyage.js';
import { AREA_LIST, findArea, loadArea } from './areas/areas.js';
import { createSession, STEP, WARPS, VISIBILITY, SEA_STATES, PRECIP, DENSITIES, SESSION_DEFAULTS, AIS_FITS, AREA_GUIDE, MOB_DRILLS, ANCHOR_DRILLS, HULL_MODELS } from './sim.js';
import { AGENT_GUIDE } from './fleet-agents.js';
import { AIS_GUIDE } from './ais.js';
import { MOB_GUIDE } from './mob.js';
import { SHACKLE } from './anchor.js';
import { TOWER_RADIUS, formatLat, formatLon } from './chart/geo.js';
import { SAR_DRILLS, SAR_SCENARIOS } from './sar-drill.js';
import { DWR_BRIEF, DWR_OPTIONS } from './dwr.js';
import { IZMIT_PASSAGES } from './areas/izmit.js';
import { HELI_OPTIONS } from './heli.js';
import { heliPanel, syncHeli } from './heli-panel.js';
import { createEcdis } from './ecdis.js';
import { createAlertManager, createAlertSound } from './bam.js';
import { createTelegraphLever, createKnock, LEVER_GUIDE } from './telegraph-lever.js';
import { rotScale } from './bridge-gauges.js';
import { flotsamEchoes, FLOTSAM_KINDS, FLOTSAM_GUIDE, FLOTSAM_GROUPS } from './flotsam.js';
import { lookAhead, buildRoute, ROUTE_GUIDE } from './route.js';
import { createRadar, RADAR_RANGES, PRESENTATIONS, TRAIL_GUIDE, shipEcho, PI_LINES, piOffsetThrough } from './radar.js';
import { radarReadouts, cursorReadout } from './radar-readouts.js';
import { createTargetFilter, FILTER_GUIDE, storedSettings } from './target-filter.js';
import { TELEGRAPH, RUDDER_MAX, telegraphEntry } from './colreg/sim-core.js';
import { OWN_SHIPS, OWN_SHIP_GROUPS } from './fleet.js';
import { norm360 } from './colreg/navigation.js';
import { IMAZU_CASE_NUMBERS, imazuLabel } from './colreg/imazu.js';
import { pickTarget, targetData } from './target-symbols.js';
import { TARGET_GUIDE, trialApproach, isDangerous } from './targets.js';
import { ZONES, zoneFrom, zoneSpan } from './arpa.js';
import { STEER_MODES, STEERING_GUIDE } from './steering.js';
import { FAULTS, FAULT_GUIDE } from './faults.js';
import { vdrRecord, bellBook, utcText } from './vdr.js';
import { blindRecord, canBlind, BlindError } from './blind.js';
import { createBlindViewer, readFileJson } from './blind-viewer.js';
import { KEEL_GUIDE, LOADINGS, squatCurve, depthClass } from './keel.js';
import { MODES, briefing, noteAlerts, noteAck, lateAlarms, pendingAlarms, assess, createCoach, spokenAlert } from './exercise.js';
import { createFogSound, PROGRAMMES, PROGRAMME_ORDER, FOG_GUIDE, sideWords, patternMarks, programmeWords, signalLength, timeline, whistleHz } from './fog.js';
import { drawReplay } from './replay.js';
import { createPanes } from './panes.js';
import { createScreens } from './screens.js';
import { ACTIONS, keyLabel, keyOf, shiftModifies, plainKey, createInput, axisValue, helmFromAxis, telegraphFromAxis, steadyStep } from './input.js';
import { bindControls, firstPad } from './controls.js';
import { summariseEncounters } from './colreg/debrief.js';
import { createNetHost, createNetStation, onRelays, rejoinKeys, VHF_GAP_MS } from './net/session.js';
import { createVoice } from './net/voice.js';
import { vhfRangeNm } from './gmdss/vhf.js';
import { createOverview, cardReadout, canMob, canFault, FAULT_MENU, debriefTable } from './net/overview.js';
import { TARGET_TYPES, TARGET_SIGNALS, targetMaxKn, targetLabel, signalLabel, MAX_TARGETS } from './net/world.js';
import { hostRoom, joinRoom, inviteLink, roomCode, listRoom, NET_MODES } from './net/link.js';
import { chartAt } from './net/frame.js';
import { REGION_GUIDE } from './net/regions.js';
import { SETUP_CHOICES, seatId, seatOf } from './net/codec.js';
import { SOUNDER_DRILLS } from './sounder.js';
import { STEER_TEST_DRILLS, STEER_VERDICTS, steerTestLine } from './steer-test.js';
import { HANDOVER_DRILLS, HANDOVER_CHECKS, HANDOVER_QUERIES } from './handover.js';
import { COMPASS_DRILLS, observationLine, errorWords, eastWest } from './compass-error.js';
import { EMERGENCY_DRILLS, GENERAL_ALARM } from './emergency.js';
import { CELESTIAL_DRILLS, hms, dm, latLonText, ieWords, UNKNOWN } from './celestial-drill.js';
import { altAz, hasLimb } from './celestial.js';
/** The areas with a sea horizon all round: celestial navigation and the compass error by amplitude. */
const OCEAN_AREAS = Object.freeze(['med', 'ocean']);
import { HEAVY_DRILLS, heavyDrill, HEAVY_START } from './heavy-weather.js';
import { createHeavyPanel } from './heavy-panel.js';
import { CYCLONE_DRILLS } from './cyclone.js';
import { syncCyclone, bindCyclone, startCyclone, paintCyclone } from './cyclone-panel.js';
import { TRIALS_DRILLS, TRIALS, IMO_STANDARDS, trialChecks, trialPassed, trialsPrompt } from './sea-trials.js';
import { EMSTEER_DRILLS, phoneLine } from './emergency-steering.js';
import { IDENTIFY_DRILLS, IDENTITIES, ASPECTS, SOUND_ANSWERS, IDENTIFY_GUIDE, lightsWords, shapesWords } from './identify.js';
import { SIGNALS_DRILLS, SIGNALS_AREAS, SIGNAL_MEANINGS, SIGNALS_GUIDE } from './signals.js';
// Parallel indexing (js/pindex.js): the plan's index lines on the radar leg by leg, and the drill's panel.
import { PINDEX_DRILLS, PINDEX_DRILL_AREAS, radarPlan, legAt, linesOf, lineWords, woWords } from './pindex.js';
// Coastal navigation (js/coastal.js).
import { COASTAL_DRILLS, COASTAL_AREAS, COASTAL_GUIDE, specialWords } from './coastal.js';
import { createSounderPanel } from './sounder-panel.js';
import { SATC_DRILLS } from './gmdss/satc.js';
import { createSatcPanel } from './gmdss/satc-panel.js';
import { NAVTEX_DRILLS } from './gmdss/navtex.js';
import { createNavtexPanel } from './gmdss/navtex-panel.js';
import { DSC_DRILLS } from './gmdss/dsc.js';
import { VTS_DRILLS, VTS_AREAS, vtsName } from './vts.js';
import { BERTH_DRILLS, BERTH_AREAS } from './berthing.js';
import { VTS_LEVELS, VTS_PHRASES, VTS_DEFAULT_LEVEL, vtsCall } from './net/vts-seat.js';
import { createDscPanel } from './gmdss/dsc-panel.js';
import { drawStartChart, hitMedVoyage, MED_VOYAGE_HIT_RADIUS } from './start-chart.js';
import { createChoices } from './setup-choices.js';
import { createLamps, callsForName, lampSeen } from './lamp.js';
import { PILOT_DRILLS, PILOT_GUIDE, LADDER_ARRANGEMENTS, freeboardM, plainWords } from './pilot.js';
import { crewLayouts, orderWords, reportWords, createHelmOrders, HELM_ACTIONS, ENGINE_ACTIONS, CREW_TEXT } from './net/crew.js';
import { recordInputs, replayInputs, rewindStep, keepRuns, REWIND_GUIDE } from './rewind.js';
import { createFxWatch } from './fx-watch.js';
import { soundOn, setSound } from './sound-out.js';

export const APP_VERSION = '0.81.0';
const NM = 1852;
const KN = NM / 3600;
const LAYOUTS = Object.freeze(['bridge', 'ecdis', 'radar', 'window', 'instructor', 'gmdss']);
/** The VTS's displays (a shore seat, js/net/vts-seat.js). */
const VTS_LAYOUTS = Object.freeze(['instructor', 'radar', 'ecdis']);
// Exercise guides for the alert box — this simulator's thresholds, not COLREG or IMO numbers.
const GUIDE = TARGET_GUIDE;

// A panel opened in its own window is looked for there too.
const $ = (sel, root = document) => root.querySelector(sel) ?? (root === document ? app.panes?.find(sel) ?? null : null);
const $$ = (sel) => [...document.querySelectorAll(sel), ...(app.panes?.findAll(sel) ?? [])];
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pad3 = (v) => String(Math.round(norm360(v)) % 360).padStart(3, '0');

const app = {
  version: APP_VERSION,
  session: null, area: null, areas: new Map(), entries: [],
  layout: 'bridge', view3d: null, ecdis: null, radar: null, lite: false, modelSet: null,
  frames: 0, lastFrame: 0, ready: false,
  // Bridge alert management: its clock runs while the simulation runs (paused alerts do not escalate).
  bam: createAlertManager(), bamClock: 0, sound: createAlertSound(), fogSound: createFogSound(), routeStats: newRouteStats(),
  // Sensor targets (AIS and radar tracks) this frame, and the one selected for the target data; the
  // ones the target filter shows (drawn and picked), and how many it hides.
  sensorTargets: [], selected: null, shownTargets: [], hiddenTargets: 0,
  // The radar's: those shown and any the trial manoeuvre makes dangerous (drawn and picked), and how many it hides.
  radarTargets: [], radarHidden: 0,
  // The exercise: the options of the run (for Run again), its mode and phase, and the coach.
  opts: null, mode: 'training', voice: true, phase: 'run', coach: null, spoken: 0
};
globalThis.bridge3d = app;   // for tests and the console

const INPUT_STORE = 'bridge3d.input';
function loadInput() {
  try { return createInput(JSON.parse(localStorage.getItem(INPUT_STORE) ?? 'null')); }
  catch { return createInput(); }
}
app.input = loadInput();

/** The target filter (js/target-filter.js): off as it starts unless the user left it on. */
function loadTargetFilter() {
  try { return createTargetFilter(JSON.parse(localStorage.getItem(FILTER_GUIDE.storageKey) ?? 'null') ?? undefined); }
  catch { return createTargetFilter(); }
}
app.targetFilter = loadTargetFilter();
/** Sets the target filter and keeps the choice. */
app.setTargetFilter = (next) => {
  const f = app.targetFilter.set(next);
  app.ecdis?.syncFilter(f);
  try { localStorage.setItem(FILTER_GUIDE.storageKey, JSON.stringify(storedSettings(f))); } catch { /* storage off */ }
  return f;
};

/* ── Setup dialog ─────────────────────────────────────────────────────── */

/** The start chart (js/start-chart.js) under the area frames, redrawn for the Imazu case and Mediterranean voyage chosen. */
async function buildStartChart(f) {
  let previews;
  try { previews = await (await fetch('./data/areas/previews.json')).json(); }
  catch { return; }   // the frames stay a plain list
  const canvas = $('#area-canvas');
  const medCard = $('#area-cards .area-card[data-area="med"]');
  const medInput = medCard?.querySelector('input');
  let layout = null;
  let hoveredVoyage = null;
  const pct = (v, of) => `${(100 * v / of).toFixed(3)}%`;
  const draw = () => {
    const night = document.documentElement.dataset.daylight === 'night';
    const medVoyage = f.elements.area.value === 'med' ? f.elements.voyage.value : null;
    layout = drawStartChart(canvas, previews, {
      imazuCase: Number(f.elements.drill.value) || 1,
      medVoyage,
      hoveredMedVoyage: hoveredVoyage,
      night
    });
    for (const el of $('#area-cards').querySelectorAll('.area-card')) {
      const r = layout.frames[el.dataset.area];
      if (r) Object.assign(el.style, { left: pct(r.x, layout.width), top: pct(r.y, layout.height), width: pct(r.w, layout.width), height: pct(r.h, layout.height) });
      // A far area's inset carries its tag inside, as an inset's title.
      el.classList.toggle('far', !!r?.far);
    }
  };
  const hitAt = (ev, cycle = false) => {
    if (!layout) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const scaleX = layout.width / rect.width, scaleY = layout.height / rect.height;
    const cx = (ev.clientX - rect.left) * scaleX;
    const cy = (ev.clientY - rect.top) * scaleY;
    // Hit areas at least 24 px across in CSS pixels even when the chart scales down.
    const radius = Math.max(MED_VOYAGE_HIT_RADIUS, 12 * Math.max(scaleX, scaleY));
    return hitMedVoyage(previews, layout, cx, cy, { currentId: f.elements.voyage.value, cycle, radius });
  };
  if (medCard) {
    // On the whole chart, not only the Med card: Gibraltar and Port Said lie at its border, their 24 px
    // targets reaching into the gap round it. Another area's card keeps its own clicks.
    const chartBox = $('#area-chart');
    const elsewhere = (ev) => { const card = ev.target.closest?.('.area-card'); return !!card && card !== medCard; };
    const clearHover = () => {
      chartBox.removeAttribute('title');
      delete chartBox.dataset.voyageHit;
      if (hoveredVoyage !== null) { hoveredVoyage = null; draw(); }
    };
    chartBox.addEventListener('pointermove', (ev) => {
      const hit = elsewhere(ev) ? null : hitAt(ev, false);
      if (hit) {
        chartBox.title = hit.label;
        chartBox.dataset.voyageHit = '1';
        if (hoveredVoyage !== hit.id) { hoveredVoyage = hit.id; draw(); }
      } else clearHover();
    });
    chartBox.addEventListener('pointerleave', clearHover);
    chartBox.addEventListener('click', (ev) => {
      if (ev.target === medInput || (!ev.clientX && !ev.clientY) || elsewhere(ev)) return;
      const wasMed = f.elements.area.value === 'med';
      const hit = hitAt(ev, wasMed);
      if (!hit) return;
      // Just outside the card the label does not take the click: the Med is chosen here.
      if (!wasMed && !medCard.contains(ev.target)) {
        medInput.checked = true;
        medInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const changed = f.elements.voyage.value !== hit.id;
      f.elements.voyage.value = hit.id;
      hoveredVoyage = hit.id;
      chartBox.title = hit.label;
      chartBox.dataset.voyageHit = '1';
      if (changed) f.elements.voyage.dispatchEvent(new Event('change', { bubbles: true }));
      else if (wasMed) draw();
    });
  }
  draw();
  $('#area-chart').classList.add('on-chart');
  f.addEventListener('change', (ev) => {
    if (ev.target.name === 'area' || ev.target.name === 'drill' || ev.target.name === 'voyage') draw();
  });
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-daylight'] });
  new MutationObserver(() => { if ($('#setup').open) draw(); }).observe($('#setup'), { attributes: true, attributeFilter: ['open'] });
}

const VOICE_STORE = 'bridge3d.voice';
/** Spoken alerts, as this browser last left them (on by default). */
function voicePref() {
  try { return localStorage.getItem(VOICE_STORE) !== 'off'; } catch { return true; }
}
/** Her bridge's sea motion with Steady bridge on: a fifth of it, enough to feel the sea, not to upset. */
const STEADY_MOTION = 0.2;
const STEADY_STORE = 'bridge3d.motion';
/** Steady bridge: the mariner's choice in this browser, or else the system's reduced-motion setting. */
function steadyPref() {
  let kept = null;
  try { kept = localStorage.getItem(STEADY_STORE); } catch { /* storage off */ }
  return kept ? kept === 'less' : !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function buildSetup() {
  const dlg = $('#setup');
  const f = $('#setup-form');
  // The areas: frames on the start chart (a plain list until it has loaded, or if it cannot).
  $('#area-cards').innerHTML = AREA_LIST.map((a, i) => `
    <label class="area-card" data-area="${a.id}">
      <input type="radio" name="area" value="${a.id}" ${i === 0 ? 'checked' : ''} aria-describedby="area-caption">
      <span class="area-name">${esc(a.label)}</span>
    </label>`).join('');
  f.elements.ship.innerHTML = OWN_SHIP_GROUPS.map(([group, label]) => `<optgroup label="${esc(label)}">${Object.entries(OWN_SHIPS)
    .filter(([, s]) => s.group === group).map(([id, s]) => `<option value="${id}">${esc(s.label)}</option>`).join('')}</optgroup>`).join('');
  f.elements.density.innerHTML = DENSITIES.map((d) => `<option value="${d}">${d[0].toUpperCase() + d.slice(1)}</option>`).join('');
  f.elements.visibility.innerHTML = Object.entries(VISIBILITY).map(([id, v]) => `<option value="${id}">${esc(v.label)}</option>`).join('');
  f.elements.sea.innerHTML = Object.entries(SEA_STATES).map(([id, v]) => `<option value="${id}">${esc(v.label)}</option>`).join('');
  f.elements.precip.innerHTML = Object.entries(PRECIP).map(([id, v]) => `<option value="${id}">${esc(v.label)}</option>`).join('');
  f.elements.loading.innerHTML = Object.entries(LOADINGS).map(([id, v]) => `<option value="${id}">${esc(v.label)}</option>`).join('');
  f.elements.hull.innerHTML = Object.entries(HULL_MODELS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.ais.innerHTML = Object.entries(AIS_FITS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.mob.innerHTML = Object.entries(MOB_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.sar.innerHTML = Object.entries(SAR_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.pilot.innerHTML = Object.entries(PILOT_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.anchor.innerHTML = Object.entries(ANCHOR_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.berth.innerHTML = Object.entries(BERTH_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.satc.innerHTML = Object.entries(SATC_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.vts.innerHTML = Object.entries(VTS_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.navtex.innerHTML = Object.entries(NAVTEX_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.dsc.innerHTML = Object.entries(DSC_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.sounder.innerHTML = Object.entries(SOUNDER_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.steer.innerHTML = Object.entries(STEER_TEST_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.handover.innerHTML = Object.entries(HANDOVER_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.compass.innerHTML = Object.entries(COMPASS_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.heavyweather.innerHTML = Object.entries(HEAVY_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.emergency.innerHTML = Object.entries(EMERGENCY_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.celestial.innerHTML = Object.entries(CELESTIAL_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.cyclone.innerHTML = Object.entries(CYCLONE_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.trials.innerHTML = Object.entries(TRIALS_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.emsteer.innerHTML = Object.entries(EMSTEER_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.identify.innerHTML = Object.entries(IDENTIFY_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.signals.innerHTML = Object.entries(SIGNALS_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  // Parallel indexing (js/pindex.js).
  f.elements.pindex.innerHTML = Object.entries(PINDEX_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.coastal.innerHTML = Object.entries(COASTAL_DRILLS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  f.elements.drill.innerHTML = IMAZU_CASE_NUMBERS.map((n) => `<option value="${n}">${esc(imazuLabel(n))}</option>`).join('');
  f.elements.voyage.innerHTML = MED_VOYAGES.map((v) => `<option value="${v.id}">${esc(v.label)}</option>`).join('');
  f.elements.net.innerHTML = Object.entries(NET_MODES).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  // ── Gulf of Izmit: the passages (js/areas/izmit.js) ──
  f.elements.passage.innerHTML = Object.entries(IZMIT_PASSAGES).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  // ── end Gulf of Izmit ──
  f.elements.name.value = localStorage.getItem('bridge3d.name') ?? '';
  for (const [k, v] of Object.entries(SESSION_DEFAULTS)) if (f.elements[k]) f.elements[k].value = String(v);
  // Sound: every sound at once, kept in this browser (?sound=off for one page).
  f.elements.sound.checked = soundOn();
  f.elements.sound.addEventListener('change', () => { setSound(f.elements.sound.checked); paintSound(); });
  // Spoken alerts: a preference of this browser, on until turned off.
  f.elements.voice.checked = voicePref();
  f.elements.voice.addEventListener('change', () => { try { localStorage.setItem(VOICE_STORE, f.elements.voice.checked ? 'on' : 'off'); } catch { /* storage off */ } });
  // Steady bridge: less sea motion in the 3D window, at once.
  f.elements.steady.checked = steadyPref();
  f.elements.steady.addEventListener('change', () => {
    app.steady = f.elements.steady.checked;
    try { localStorage.setItem(STEADY_STORE, app.steady ? 'less' : 'full'); } catch { /* storage off: for this visit */ }
    app.view3d?.setMotion?.(app.steady ? STEADY_MOTION : 1);
  });
  // The short choices as rows of icon buttons; they follow values set in code when the dialog opens.
  const choices = app.setupChoices = createChoices(f);
  new MutationObserver(() => { if (dlg.open) choices.paint(); }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
  // One drill a run: choosing the man overboard or the anchoring drill turns the other off.
  f.elements.mob.addEventListener('change', () => { if (f.elements.mob.value === 'drill') f.elements.anchor.value = 'off'; });
  f.elements.anchor.addEventListener('change', () => { if (f.elements.anchor.value === 'drill') f.elements.mob.value = 'off'; });
  // The Imazu case only matters in the open-sea area; a station takes the exercise the host set up.
  const syncDrill = (ev) => {
    const play = f.elements.play.value;
    const dw = f.elements.dwr;
    const available = play === 'solo' && f.elements.area.value === 'dover';
    $('[data-dwr-only]', f).hidden = !available;
    dw.disabled = !available;
    const changed = ev?.target;
    // Emergency: choosing another drill gives it the panel and the radio, and vice versa.
    const other = ['heli', 'steer', 'compass', 'trials', 'celestial', 'emsteer', 'handover', 'identify', 'signals', 'pindex', 'heavyweather', 'cyclone', 'dwr', 'berth', 'mob', 'sar', 'pilot', 'anchor', 'dsc'];
    if (changed?.name === 'emergency' && changed.value !== 'off') {
      for (const key of other) f.elements[key].value = 'off';
    } else if (other.includes(changed?.name) && changed.value !== 'off') f.elements.emergency.value = 'off';
    syncHeli(f, changed);
    if (!available || (changed && Object.hasOwn(DWR_OPTIONS, changed.name) && changed.value !== DWR_OPTIONS[changed.name])) dw.value = 'off';
    if (dw.value === 'drill') for (const [name, value] of Object.entries(DWR_OPTIONS)) f.elements[name].value = value;
    for (const el of f.querySelectorAll('[data-net]')) el.hidden = play === 'solo';
    for (const el of f.querySelectorAll('[data-join]')) el.hidden = play !== 'join';
    for (const el of f.querySelectorAll('[data-host]')) el.hidden = play !== 'host';
    $('[data-host-vts]', f).hidden = play !== 'host' || f.elements.hostas.value !== 'vts';
    for (const el of f.querySelectorAll('[data-exercise]')) el.hidden = play === 'join';
    for (const el of f.querySelectorAll('[data-solo]')) el.hidden = play !== 'solo';
    syncCyclone(f, changed);
    // The VTS reports only where there is a VTS to report to.
    $('[data-vts-only]', f).hidden = play !== 'solo' || !VTS_AREAS.includes(f.elements.area.value);
    // The berthing drill only where the chart has a berth.
    $('[data-berth-only]', f).hidden = play !== 'solo' || !BERTH_AREAS.includes(f.elements.area.value);
    // Celestial navigation wants a sea horizon all round: the Mediterranean's open sea or the open ocean, not a
    // strait; so does the compass error by the sun's amplitude.
    const oceanOk = OCEAN_AREAS.includes(f.elements.area.value);
    $('[data-ocean-only]', f).hidden = play !== 'solo' || !oceanOk;
    const ampBtn = $('[data-choice="compass"] .choice[data-value="amplitude"]', f);
    if (ampBtn) ampBtn.hidden = !oceanOk;
    if (!oceanOk && f.elements.compass.value === 'amplitude') f.elements.compass.value = 'off';
    // The heavy weather drill wants sea room: the open ocean or the Mediterranean.
    $('[data-heavy-only]', f).hidden = play !== 'solo' || !['ocean', 'med'].includes(f.elements.area.value);
    // The signals drill in a narrow strait (js/signals.js).
    $('[data-strait-only]', f).hidden = play !== 'solo' || !SIGNALS_AREAS.includes(f.elements.area.value);
    // Parallel indexing (js/pindex.js): on the strait passages whose plans index every leg.
    $('[data-pindex-only]', f).hidden = play !== 'solo' || !PINDEX_DRILL_AREAS.includes(f.elements.area.value);
    // Coastal navigation wants charted lights and landmarks in sight: the straits (js/coastal.js COASTAL_AREAS).
    $('[data-coastal-only]', f).hidden = play !== 'solo' || !COASTAL_AREAS.includes(f.elements.area.value);
    f.elements.room.required = play === 'join';
    // A hidden field is still validated: one with a bad value would block Start without a word.
    f.elements.room.disabled = play !== 'join';
    f.elements.seed.disabled = play === 'join';
    $('[data-imazu-only]', f).hidden = play === 'join' || f.elements.area.value !== 'imazu';
    // The Mediterranean's voyages: a single ship's, or a shared sea's that every ship starts on (js/net/frame.js).
    $('[data-med-only]', f).hidden = play === 'join' || f.elements.area.value !== 'med';
    // ── Gulf of Izmit: its passages, solo only (a shared exercise takes the passage in) ──
    $('[data-izmit-only]', f).hidden = play !== 'solo' || f.elements.area.value !== 'izmit';
    // ── end Gulf of Izmit ──
    $('#area-caption').textContent = dw.value === 'drill' ? DWR_BRIEF : f.elements.area.value === 'ocean'
      ? 'Deep water. Choose Tropical cyclone below for a storm watch without traffic.' : findArea(f.elements.area.value)?.brief ?? '';
    $('#setup-submit').textContent = play === 'host' ? 'Open the exercise' : play === 'join' ? 'Join' : 'Start';
  };
  f.addEventListener('change', syncDrill);
  f.elements.room.addEventListener('input', () => { f.elements.room.value = roomCode(f.elements.room.value); });
  app.syncSetup = syncDrill;
  syncDrill();
  buildStartChart(f);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    data.voice = data.voice === 'on';
    if (app.net?.host && app.net.seats.length > 1 && !confirm('Start a new session? The exercise ends for every station.')) return;
    dlg.close();
    // A new session, of any kind, leaves the multiplayer exercise this page was in, and any exercise
    // still being opened or joined (its link is left once it answers).
    const turn = app.netTurn = (app.netTurn ?? 0) + 1;
    leaveNet();
    if (data.play !== 'solo') try { localStorage.setItem('bridge3d.name', data.name ?? ''); } catch { /* storage off */ }
    if (data.play === 'host') await hostExercise(data, turn);
    else if (data.play === 'join') await joinExercise(data, turn);
    else await startSession(data, { brief: true });
  });
  $('#btn-new').addEventListener('click', () => { pause(true); dlg.showModal(); });
  $('#setup-cancel').addEventListener('click', () => { if (app.session) { dlg.close(); pause(false); } });
  dlg.addEventListener('cancel', (ev) => { if (!app.session) ev.preventDefault(); });
}

/**
 * Starts a run. With `brief` the briefing opens first and the simulation waits, paused.
 * opts.familiarise starts the unscored familiarisation run (no traffic).
 */
/** Cross-track error over the run: the largest, and the worst excursion past its own leg's limit. */
function newRouteStats() {
  return { monitored: false, max: 0, maxAt: null, breach: null };
}

/**
 * Makes and shows a run. `still()`: whether the run is still wanted once its chart has loaded (a
 * station's exercise may end, or be left for another, while it loads); when not, nothing is touched
 * and null is returned.
 */
async function startSession(opts, { brief = false, net = null, area: given = null, still = () => true, rewind = null } = {}) {
  status('Loading chart…');
  // Sea trials want deep, open, calm water with nobody about: the open ocean (js/sea-trials.js).
  if (!net && !opts.familiarise && opts.trials === 'on') opts = { ...opts, area: 'ocean', sea: 'calm', visibility: 'clear', precip: 'none' };
  // The Mediterranean's area is each run's own: its frame and chart move with her (js/areas/med.js). A
  // shared sea's host gives the one its world is in (`given`): the two move together.
  const own = opts.area === 'med';
  let area = given ?? (own ? null : app.areas.get(opts.area));
  if (!area) {
    try {
      area = await loadArea(opts.area, { voyage: opts.voyage });
      // A shared sea's station: her chart where her run begins, not at the voyage's start.
      if (still()) await chartAt(area, net);
    } catch (err) {
      console.error(err);
      // A chart of her own that came only in part is let go (its tiles and its listener).
      if (own && area && area !== given) area.close?.();
      if (!still()) return null;
      status(`Chart failed to load: ${err.message}`, 'error');
      $('#setup').showModal();
      return;
    }
    if (!own) app.areas.set(opts.area, area);
  }
  if (!still()) { if (own && area !== given) area.close?.(); return null; }
  // The run before's Mediterranean area (its own) is let go: its tiles and its drawing.
  if (app.area && app.area !== area && !app.areas.has(app.area.id)) app.area.close?.();
  if (!net && !opts.familiarise && opts.heli === 'drill') opts = { ...opts, ...HELI_OPTIONS };
  if (!net && area.id === 'dover' && opts.dwr === 'drill') opts = { ...opts, ...DWR_OPTIONS };
  // A search and rescue drill brings its own daylight and visibility (js/sar-drill.js).
  const sarSc = !net && SAR_SCENARIOS[opts.sar];
  if (sarSc) opts = { ...opts, daylight: sarSc.daylight ?? opts.daylight, visibility: sarSc.visibility ?? opts.visibility };
  // The compass error by the sun wants the sun: a clear day (js/compass-error.js); by its amplitude a sea horizon
  // and the sun rising or setting; by Polaris a clear night.
  if (!OCEAN_AREAS.includes(area.id) && opts.compass === 'amplitude') opts = { ...opts, compass: 'off' };
  if (!net && !opts.familiarise && (opts.compass === 'sun' || opts.compass === 'amplitude' || opts.compass === 'polaris')) {
    opts = { ...opts, daylight: opts.compass === 'polaris' ? 'night' : 'day', visibility: 'clear', precip: 'none' };
  }
  // Celestial navigation wants a clear sky and a clear horizon: by day for the sun, by night (twilight) for the stars.
  // (Only on the open sea: a strait's shores hide the horizon. The choice is left on when she changes area.)
  if (!OCEAN_AREAS.includes(area.id) && opts.celestial && opts.celestial !== 'off') opts = { ...opts, celestial: 'off' };
  if (!net && !opts.familiarise && (opts.celestial === 'sun' || opts.celestial === 'stars')) {
    opts = { ...opts, daylight: opts.celestial === 'sun' ? 'day' : 'night', visibility: 'clear', precip: 'none' };
  }
  if (!net && heavyDrill(area.id, opts)) opts = { ...opts, ...HEAVY_START };
  const session = createSession(area, {
    heavyweather: net ? 'off' : opts.heavyweather,
    ship: opts.ship, dwr: opts.dwr, heli: opts.heli, density: opts.density, visibility: opts.visibility, sea: opts.sea, precip: opts.precip,
    ais: opts.ais, drill: Number(opts.drill) || 1, loading: opts.loading, hull: opts.hull, mob: opts.mob, sar: opts.sar, pilot: opts.pilot, anchor: opts.anchor, berth: opts.berth, sounder: opts.sounder, steer: opts.steer, handover: opts.handover, compass: opts.compass, celestial: opts.celestial, trials: opts.trials, satc: opts.satc, navtex: opts.navtex, dsc: opts.dsc, vts: opts.vts, daylight: opts.daylight, seed: opts.seed ? Number(opts.seed) : undefined,
    emsteer: opts.emsteer,
    emergency: net ? 'off' : opts.emergency,
    identify: opts.identify,
    cyclone: opts.cyclone,
    signals: opts.signals,
    // Parallel indexing (js/pindex.js): only where the drill runs (the choice is left on when she changes area).
    pindex: PINDEX_DRILL_AREAS.includes(area.id) ? opts.pindex : 'off',
    // ── Gulf of Izmit: the passage (js/areas/izmit.js) ──
    passage: opts.passage,
    coastal: opts.coastal,
    familiarise: !!opts.familiarise && !net, net,
    // The fishing fleet's craft shown at once (js/fleet-agents.js): fewer on a phone, fewest in a test browser.
    fleetCap: navigator.webdriver ? AGENT_GUIDE.caps.ci : matchMedia('(pointer: coarse)').matches ? AGENT_GUIDE.caps.phone : AGENT_GUIDE.caps.desktop
  });
  area = session.area;   // The Sandettie drill has its own chart overlay and plan.
  app.area = area;
  app.session = session;
  if (session.heli || app.paintHeli) {
    resetVhf();
    app.paintHeli = heliPanel(session, (m) => appendVhf({ ...m, k: m.at / STEP, seat: m.own ? 0 : 1 }, 0, 1, true), showVhf);
  }
  keyHints();
  startVoyageLog(session, area, opts, net);
  // The forecastle panel starts closed, the cable to pay out at the berth's guide (or 6 shackles).
  app.anchorOpen = false;
  const guideSh = session.anchorBerth ? Math.round(session.anchors.scopeGuide(session.anchorBerth.depth) / SHACKLE) : 6;
  app.anchorShackles = { port: guideSh, stbd: guideSh };
  $('#btn-anchors').setAttribute('aria-pressed', 'false');
  app.tugOpen = false;
  $('#btn-tugs').setAttribute('aria-pressed', 'false');
  // The echo sounder starts closed; the setup drill opens it on the set as the last watch left it.
  app.sounderPanel.setSounder(session.sounder, opts.daylight);
  $('#steer-gear').hidden = !session.steerTest?.drill;
  startHandover(session);
  startCompass(session);
  app.heavyPanel ??= createHeavyPanel();
  app.heavyPanel.start(session);
  startCelestial(session);
  startEmergency(session);
  startCyclone(session);
  startTrials(session);
  startEmsteer(session);
  startIdentify(session);
  startSignals(session);
  startPindex(session);
  startCoastal(session);
  sounderPanel(!!session.sounder?.drill);
  // The GMDSS station waits behind its layout button (6); the drill's brief sends her there.
  app.satcPanel.setSatC(session.satc);
  app.navtexPanel.setNavtex(session.navtex);
  app.dscPanel.setDsc(session.dsc);
  paintGmdssPip();
  // Run again repeats this run: same options, same seed (and the plan it was briefed with).
  app.opts = { ...opts, seed: String(session.seed), familiarise: false };
  app.mode = MODES[opts.mode] ? opts.mode : 'training';
  app.voice = opts.voice !== false && opts.voice !== 'off';
  app.coach = createCoach();
  app.pilotSaid = 0;
  app.ladderSide = null; app.ladderKey = null;
  lampKey(false);
  app.lamps = createLamps({ onRead: lampRead });
  // The 3D view shows the lamps from the session's (js/view3d.js).
  session.lamps = app.lamps;
  app.spoken = 0;
  app.routeStats = newRouteStats();
  app.debriefPaused = null;
  $('#coach').hidden = true;
  app.selected = null;
  app.sensorTargets = [];
  app.crewOrdered = {};
  app.helmSent = null;
  app.helmOrders = createHelmOrders();
  app.bam.reset();
  app.lastAlerts = [];
  app.ecdis.setArea(area);
  app.ecdis.setSession(session);
  // Each run starts from the radar's own settings (range, presentation, gain, clutter, vectors,
  // transmitting, no trial and nothing armed), not what the practice left them at; AUTO ACQ shows
  // the new tracker's state. The trainee's own plan, made before a familiarisation run, is put back.
  app.radar.reset();
  const rs = app.radar.state, rp = $('#radar-panel');
  for (const name of ['gain', 'sea', 'rain']) rp.querySelector(`[name="${name}"]`).value = String(Math.round(rs[name] * 100));
  rp.querySelector('[name="trialCourse"]').value = String(rs.trial.course);
  rp.querySelector('[name="trialSpeed"]').value = String(rs.trial.speed);
  rp.querySelector('[name="trialDelay"]').value = String(rs.trial.delayMin);
  session.radarTx = true;
  // A passage that moves the frame (js/rebase.js) keeps the radar's true trails on the ground under her.
  session.onRebase.push((T) => {
    const { e, n } = session.own;
    app.radar.shiftGround(e - (e - T.tx) / T.sx, n - (n - T.ty) / T.sy);
  });
  syncRadarButtons();
  // A plan kept from a run before: its waypoints by latitude and longitude, into this session's frame.
  if (opts.plan) {
    const P = session.projection;
    const into = (w) => { if (w.lat === undefined || !P) return { ...w }; const [e, n] = P.toEN(w.lat, w.lon); return { ...w, e, n }; };
    app.ecdis.setRoute(buildRoute(opts.plan.waypoints.map(into), { name: opts.plan.name }));
  }
  app.ecdis.setPalette(opts.daylight === 'day' ? 'day' : 'night');
  app.radar.setPalette(opts.daylight === 'day' ? 'day' : 'night');
  app.radar.clear();
  document.documentElement.dataset.daylight = opts.daylight === 'day' ? 'day' : 'night';
  $('#area-name').textContent = area.label;
  $('#ship-name').textContent = session.shore ? 'VTS: shore station' : session.shipLabel;
  if (app.view3d) {
    app.view3d.setSession(session);
    app.view3d.setDaylight(opts.daylight);
  }
  $('#result').close?.();
  buildTelegraph();
  if (session.anchorDrillNote) status(session.anchorDrillNote, 'warning');
  else if (session.berthDrillNote) status(session.berthDrillNote, 'warning');
  else if (session.cyclone) status(`${session.cyclone.title}: keep clear of the 34 kt winds. Up to ×72 between observations.`);
  else status(`${area.label}: ${session.berthing?.objective() ?? area.scenario.objective ?? ''}`);
  // What the bridge does from here is logged, for a rewind (js/rewind.js): a single-player run's only.
  if (!net && !session.familiarise) recordInputs(session);
  if (rewind && session.inputs) {
    // The same run again up to the moment, with the same orders: she, the traffic, the judges and the record as they were.
    replayInputs(session, rewind.log, rewind.step);
    session.runs = rewind.runs;
    session.branchAt = session.time;
    session.record.event(session.time, 'note', `Rewound to ${clock(session.time)}: the run goes on from here.`);
    setPhase('run');
    pause(true);
    status(`Rewound to ${clock(session.time)}, paused: you have the conn. Resume when ready.`, 'warning');
  } else if (net) { setPhase('run'); pause(false); }
  else if (session.familiarise) { setPhase('familiarise'); pause(false); }
  else if (brief) { setPhase('planning'); pause(true); showBriefing(); }
  else { setPhase('run'); pause(false); }
  // A layout over several screens used last time is offered again (windows open only from a click).
  app.screens?.offer();
}

/* ── Exercise: briefing, phases, coaching ─────────────────────────────── */

/** planning: briefed, paused, not yet started · familiarise: unscored run · run: the exercise · ended: a result came. */
function setPhase(phase) {
  app.phase = phase;
  const badge = $('#phase');
  badge.hidden = phase === 'run';
  badge.dataset.phase = phase;
  badge.textContent = phase === 'familiarise' ? 'Familiarisation · unscored' : phase === 'planning' ? 'Planning · paused' : phase === 'ended' ? 'Run over · see the Debrief' : '';
  $('#btn-begin').hidden = phase === 'run' || phase === 'ended';
  // Once the run is over the clock stops for good: nothing to pause or speed up.
  $('#btn-pause').disabled = phase === 'ended' || !ownClock();
  $('#btn-warp').disabled = phase === 'ended' || !(ownClock() || sharedClock());
  // The conning's own controls too: refused orders would otherwise move the slider or say nothing.
  for (const el of $$('#helm, #helm-steps button, #telegraph button, #steer-mode button, #autopilot button, #fog-prog button')) el.disabled = phase === 'ended';
  if (phase === 'ended') $('#coach').hidden = true;
  document.documentElement.dataset.phase = phase;
}

function showBriefing() {
  const s = app.session;
  if (!s) return;
  const b = briefing(s, { mode: app.mode, daylight: document.documentElement.dataset.daylight, route: !!app.ecdis.state.plan.route });
  const li = (t) => `<li>${esc(t)}</li>`;
  const kv = (rows) => rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('#briefing-title').textContent = b.title;
  $('#briefing-mode').textContent = `${b.modeLabel} mode. ${b.modeNote}`;
  $('#briefing-objective').textContent = b.objective;
  $('#briefing-tasks').innerHTML = b.tasks.map(li).join('');
  $('#briefing-criteria').innerHTML = b.criteria.map(li).join('');
  $('#briefing-ship').innerHTML = kv(b.ship);
  $('#briefing-conditions').innerHTML = kv(b.conditions);
  $('#briefing-fine').textContent = b.fine;
  $('#brief-familiarise').hidden = s.familiarise;
  $('#brief-start').textContent = s.result && !s.familiarise ? 'Run again' : app.phase === 'run' ? 'Resume' : 'Start exercise';
  $('#briefing').showModal();
}

/** Starts the scored run: from planning it just runs on; from familiarisation, or once the run is over, it starts afresh. */
async function beginExercise() {
  $('#briefing').close();
  // A multiplayer run is not run again from here: New session, or the instructor's next exercise.
  if (app.net && app.session?.result) return;
  if (app.session?.familiarise || app.session?.result) { await startSession(app.opts); return; }
  setPhase('run');
  pause(false);
}

function bindExercise() {
  $('#brief-plan').addEventListener('click', () => { $('#briefing').close(); if (app.phase === 'run') pause(false); });
  // The plan made in the planning phase is kept for the scored run; edits made while familiarising are practice.
  $('#brief-familiarise').addEventListener('click', async () => {
    if (app.net) return;
    $('#briefing').close();
    const r = app.ecdis.state.plan.route;
    // Where the frame moves with her, the waypoints by latitude and longitude: the next session's frame
    // is its own (and the area's has moved with this one's).
    const P = app.session?.movingFrame ? app.session.projection : null;
    const at = (w) => { if (!P) return { ...w }; const [lat, lon] = P.toLatLon(w.e, w.n); return { ...w, lat, lon }; };
    app.opts = { ...app.opts, plan: r ? { name: r.name, waypoints: r.waypoints.map(at) } : null };
    await startSession({ ...app.opts, familiarise: true });
  });
  $('#brief-start').addEventListener('click', () => beginExercise());
  $('#btn-begin').addEventListener('click', () => beginExercise());
  $('#btn-brief').addEventListener('click', () => { if (app.session) { pause(true); showBriefing(); } });
  $('#briefing').addEventListener('cancel', (ev) => { ev.preventDefault(); $('#briefing').close(); if (app.phase === 'run') pause(false); });
  $('#coach-ok').addEventListener('click', () => { $('#coach').hidden = true; });
  // A debrief opened mid-run pauses it; closing it runs on.
  $('#btn-debrief').addEventListener('click', () => {
    const s = app.session;
    if (!s) return;
    // The run this debrief paused: only that one runs on when it closes.
    app.debriefPaused = !s.paused && !s.result ? s : null;
    pause(true);
    showDebrief();
  });
  $('#result').addEventListener('close', () => {
    const paused = app.debriefPaused;
    app.debriefPaused = null;
    if (paused && paused === app.session && !paused.result && !document.querySelector('dialog[open]')) pause(false);
  });
  for (const b of document.querySelectorAll('[data-voyage-export]')) b.addEventListener('click', () => exportVoyage(b.dataset.voyageExport));
  for (const b of document.querySelectorAll('[data-vdr-export]')) b.addEventListener('click', () => exportVdr(b.dataset.vdrExport));
  $('#btn-again').addEventListener('click', async () => { if (app.net) return; app.debriefPaused = null; $('#result').close(); await startSession(app.opts, { brief: true }); });
  $('#btn-rewind').addEventListener('click', () => rewindRun());
  bindReplay();
  bindBlind();
}

/** Man overboard: the MOB mark at the ship's position now. */
function mobMark() {
  const s = app.session;
  if (!s || s.result) return;
  if (s.mob.state !== 'overboard') { status('Nobody is in the water.', 'warning'); return; }
  if (!s.mob.markPosition(s.time)) status('The MOB mark is already in.', 'warning');
  readoutClock = 0;
}

/** Man overboard: the order to launch the rescue boat, or why she cannot go yet. */
function launchBoat() {
  const s = app.session;
  if (!s || s.result) return;
  const why = s.mob.launch(s.time, s.sensors().stw);
  if (why) status(`${why}.`, 'warning');
  readoutClock = 0;
}

/** The man overboard panel: shown from the fall, with the MOB mark and the boat's state. */
function paintMob(s) {
  const m = s.mob, blk = readout('mob-block');
  if (blk.hidden !== (m.state === 'idle')) blk.hidden = m.state === 'idle';
  if (m.state === 'idle') return;
  const put = (id, text) => { const el = readout(id); if (el.textContent !== text) el.textContent = text; };
  put('mob-side', m.side > 0 ? 'Starboard' : 'Port');
  put('mob-status', m.status(s.time));
  const mark = readout('btn-mob');
  if (mark.hasAttribute('data-set') !== !!m.mark) mark.toggleAttribute('data-set', !!m.mark);
  const boat = readout('btn-boat'), blocked = m.boat.state !== 'stowed' || m.state !== 'overboard';
  if (boat.disabled !== blocked) boat.disabled = blocked;
}

/* ── Anchors (M14) ────────────────────────────────────────────────────── */

const ANCHOR_STATES = Object.freeze({
  stowed: 'Stowed', clearing: 'Clearing away', ready: 'Ready to let go', hanging: 'Hanging', falling: 'Running',
  down: 'On the bottom', housing: 'Home, securing', lost: 'Lost'
});
const GEAR_WORDS = Object.freeze({ brake: 'brake on', surge: 'surging', walk: 'walking back', heave: 'heaving', run: 'running' });

/**
 * Opens or closes the echo sounder. Opened from the keys (`focus`), its first control takes the focus;
 * closed with the focus in it, the focus goes back to where it came from.
 */
function sounderPanel(open, { focus = false } = {}) {
  const box = $('#sounder');
  const was = !!app.sounderOpen;
  app.sounderOpen = open && !!app.session?.sounder;
  if (app.sounderOpen && !was) app.sounderOpener = document.activeElement;
  if (!app.sounderOpen && box.contains(document.activeElement)) {
    const back = app.sounderOpener?.isConnected ? app.sounderOpener : $('#btn-sounder');
    back.focus?.();
  }
  box.hidden = !app.sounderOpen;
  $('#btn-sounder').setAttribute('aria-pressed', String(app.sounderOpen));
  if (app.sounderOpen) {
    app.sounderPanel.paint();
    if (focus) box.querySelector('button')?.focus();
  }
}

/** Opens or closes the forecastle panel (it stays open while an anchor is out of the hawse). */
function anchorPanel(open) {
  app.anchorOpen = open;
  $('#btn-anchors').setAttribute('aria-pressed', String(open));
  readoutClock = 0;
}

/** Opens or closes the tugs and bow thruster panel. */
function tugPanel(open) {
  app.tugOpen = open;
  $('#btn-tugs').setAttribute('aria-pressed', String(open));
  readoutClock = 0;
}

/** The panel's orders to a tug: [order, power, label], in its rows of four. */
const TUG_ORDERS = Object.freeze([['pull', 0.5, 'Pull ½'], ['pull', 1, 'Pull full'], ['push', 0.5, 'Push ½'], ['push', 1, 'Push full'],
  ['fast', 1, 'Make fast'], ['stop', 1, 'Stop'], ['letgo', 1, 'Let go']]);
const TUG_STATES = Object.freeze({ standby: 'Standing by', 'making fast': 'Making fast', fast: 'Fast', 'letting go': 'Letting go' });

/** An order to a tug (js/tugs.js), in SMCP on the VHF. */
function tugOrder(id, kind, power) {
  const s = app.session;
  if (!s) return;
  if (s.result) { status('The run is over: Debrief to review it, Run again or New session.', 'warning'); return; }
  const r = s.tugs.order(id, kind, power);
  if (!r.ok) status(`${r.why}.`, 'warning');
  readoutClock = 0;
}

/** Her master's word on a towline (js/net/towline.js): her tug's line passed, or her lines let go. */
function towOrder(op) {
  const s = app.session, net = app.net?.host ?? app.net?.station;
  if (!s || s.result || !net?.line) return;
  if (!net.line(op)) status('No word on the line now: try again in a moment.', 'warning');
  readoutClock = 0;
}

/** The bow thruster a step (a quarter) to port (−) or starboard (+); 0 stops it. */
function thrusterStep(step) {
  const s = app.session;
  if (!s || s.result) return;
  s.setThruster(step === 0 ? 0 : Math.round(((s.own.thruster ?? 0) + step) * 4) / 4);
  readoutClock = 0;
}

const thrusterWords = (v) => (v === 0 ? 'Stop' : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? 'port' : 'stbd'}`);

/** The tugs panel: the bow thruster, each tug's state and the orders she can take, the last word on the VHF. */
function paintTugs(s) {
  const blk = readout('tug-block'), show = !!app.tugOpen;
  if (blk.hidden === show) blk.hidden = !show;
  if (!show) return;
  const put = (id, text) => { const el = readout(id); if (el.textContent !== text) el.textContent = text; };
  const v = s.own.thruster ?? 0, slider = readout('tug-thruster'), words = thrusterWords(v);
  if (document.activeElement !== slider && Number(slider.value) !== v) slider.value = String(v);
  if (slider.getAttribute('aria-valuetext') !== words) slider.setAttribute('aria-valuetext', words);
  put('tug-thruster-out', words);
  const rows = readout('tug-rows'), tugs = s.tugs.tugs, key = tugs.map((t) => `${t.id}:${t.side}`).join();
  if (rows.dataset.key !== key) {
    rows.dataset.key = key;
    rows.innerHTML = tugs.map((t) => `<div class="tug-row" data-tug="${t.id}"><div class="tug-row-head"><b>${esc(t.name)}</b><span data-tug-state></span></div>`
      + `<div class="anchor-buttons tug-orders">${TUG_ORDERS.map(([k, p, label]) => `<button type="button" data-tug-order="${k}" data-power="${p}">${label}</button>`).join('')}</div></div>`).join('');
  }
  // A towline in a multiplayer exercise: her own as a tug, or the trainees' tugs' fast to her.
  const net = app.net?.host ?? app.net?.station, lines = s.tow ?? [], isTug = s.own.spec.type === 'tug';
  const towOn = !!net?.line && (isTug || lines.length > 0), tb = readout('tow-block');
  if (tb.hidden === towOn) tb.hidden = !towOn;
  readout('tug-none').hidden = tugs.length > 0 || towOn;
  if (towOn) {
    put('tow-state', lines.length ? `${lines.length} fast` : 'Not fast');
    put('tow-lines', lines.map((l) => (l.end === 'tug' ? `On ${l.with}'s ${l.at}` : `${l.with} on your ${l.at}`) + ` · ${Math.round(l.t)} t`).join('\n') || (isTug ? 'Close her bow or stern at her speed, then pass your line.' : ''));
    const fast = readout('tow-fast'), go = readout('tow-go');
    const noFast = !!s.result || !isTug || lines.some((l) => l.end === 'tug'), noGo = !!s.result || !lines.length;
    if (fast.disabled !== noFast) fast.disabled = noFast;
    if (go.disabled !== noGo) go.disabled = noGo;
  }
  for (const t of tugs) {
    const row = rows.querySelector(`[data-tug="${t.id}"]`), el = row.querySelector('[data-tug-state]');
    const text = `${t.side === 'port' ? 'Port' : 'Stbd'} · ${TUG_STATES[t.status]}${t.mode && t.power > 0 ? ` · ${t.mode === 'push' ? 'pushing' : 'pulling'} ${Math.round(t.power * 100)}%` : ''}`;
    if (el.textContent !== text) el.textContent = text;
    const fast = t.status === 'fast';
    const can = { fast: t.status === 'standby', pull: fast, push: fast, stop: fast, letgo: fast || t.status === 'making fast' };
    for (const b of row.querySelectorAll('[data-tug-order]')) {
      const off = !!s.result || !can[b.dataset.tugOrder];
      if (b.disabled !== off) b.disabled = off;
    }
  }
  put('tug-report', s.record.events.findLast((e) => e.id?.startsWith('tug-'))?.text ?? '');
}

/** The cable to pay out to, per anchor: one shackle more or less (the order goes to the forecastle at once when the anchor is down). */
function anchorTarget(delta) {
  const s = app.session;
  if (!s || s.result) return;
  const side = app.anchorSide ?? 'port', gear = s.anchors.gear;
  const t = app.anchorShackles ?? (app.anchorShackles = { port: 6, stbd: 6 });
  t[side] = Math.max(1, Math.min(gear.shackles, t[side] + delta));
  const a = s.anchors.anchors[side];
  // On the brake or surging, the new length goes to the forecastle; heaving or walking back, the
  // stepper only sets the next order's length (it does not cancel the one in hand).
  if (a.state === 'down' && (a.gear === 'brake' || a.gear === 'surge')) s.anchors.payOutTo(side, t[side]);
  readoutClock = 0;
}

/** An order to the forecastle for the panel's anchor. */
function anchorOrder(what) {
  const s = app.session;
  if (!s) return;
  if (s.result) { status('The run is over: Debrief to review it, Run again or New session.', 'warning'); return; }
  const side = app.anchorSide ?? 'port', A = s.anchors, a = A.anchors[side];
  const sh = (app.anchorShackles ?? { port: 6, stbd: 6 })[side];
  let ok = false;
  switch (what) {
    case 'standBy': ok = A.standBy(side); break;
    case 'letGo':
      // On the bottom (held on, say), let go means: surge the cable out to the panel's length.
      if (a.state === 'down') { ok = a.gear !== 'run' && A.payOutTo(side, sh); break; }
      if (a.state === 'ready' || a.state === 'hanging') A.payOutTo(side, sh);
      ok = A.letGo(side);
      break;
    case 'walkBack': ok = A.walkBack(side, a.state === 'down' ? sh : undefined); break;
    case 'holdOn': ok = A.holdOn(side); break;
    case 'heaveUp': ok = A.heaveUp(side); break;
  }
  if (!ok) status(`The ${side === 'port' ? 'port' : 'starboard'} anchor cannot do that now (${ANCHOR_STATES[a.state].toLowerCase()}).`, 'warning');
  app.anchorOpen = true;
  readoutClock = 0;
}

/** The forecastle panel: each anchor's state, the cable of the chosen one, the berth and the latest report. */
function paintAnchors(s) {
  const A = s.anchors, blk = readout('anchor-block');
  const out = Object.values(A.anchors).some((a) => a.state !== 'stowed');
  const show = !!app.anchorOpen || out || !!s.anchorBerth;
  if (blk.hidden === show) blk.hidden = !show;
  if (!show) return;
  const put = (id, text) => { const el = readout(id); if (el.textContent !== text) el.textContent = text; return el; };
  const side = app.anchorSide ?? 'port';
  for (const b of blk.querySelectorAll('[data-anchor-side]')) {
    const on = String(b.dataset.anchorSide === side);
    if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
  }
  for (const id of ['port', 'stbd']) {
    const a = A.anchors[id];
    const sh = a.out > 0.5 ? ` · ${(a.out / SHACKLE).toFixed(1)} sh` : '';
    const gear = a.state === 'down' || a.state === 'hanging' ? ` · ${a.stalled ? 'windlass stalled' : GEAR_WORDS[a.gear]}` : '';
    const el = put(`anchor-${id}`, `${ANCHOR_STATES[a.state]}${sh}${gear}`);
    el.toggleAttribute('data-warn', a.stalled || a.state === 'lost' || (a.isDragging && a.state === 'down'));
  }
  const r = A.report().find((x) => (x.side < 0 ? 'port' : 'stbd') === side);
  const cable = r.state !== 'down' ? '—'
    : `${r.upAndDown ? 'Up and down' : `Leads ${r.lead} o'clock`} · weight ${r.weight}${A.anchors[side].isDragging ? ' · dragging' : ''}`;
  put('anchor-cable', cable);
  put('anchor-target', String((app.anchorShackles ?? { port: 6, stbd: 6 })[side]));
  const berth = s.anchorBerth;
  readout('anchor-berth').hidden = readout('anchor-berth-key').hidden = !berth;
  if (berth) {
    const own = s.own, brg = (Math.atan2(berth.e - own.e, berth.n - own.n) * 180 / Math.PI + 360) % 360;
    put('anchor-berth', `${String(Math.round(brg) % 360).padStart(3, '0')}° ${(Math.hypot(berth.e - own.e, berth.n - own.n) / 1852).toFixed(2)} NM · ${berth.depth} m · guide ${Math.round(A.scopeGuide(berth.depth) / SHACKLE)} sh`);
  }
  const last = s.forecastle[s.forecastle.length - 1];
  put('anchor-report', last ? last.text : '');
  const a = A.anchors[side];
  const can = {
    standBy: a.state === 'stowed', letGo: a.state === 'ready' || a.state === 'hanging' || (a.state === 'down' && a.gear !== 'run'),
    walkBack: a.state === 'ready' || a.state === 'hanging' || a.state === 'down', holdOn: a.state === 'down' || a.state === 'hanging',
    heaveUp: a.state === 'down' || a.state === 'hanging'
  };
  for (const b of blk.querySelectorAll('[data-anchor]')) {
    const off = !can[b.dataset.anchor] || !!s.result;
    if (b.disabled !== off) b.disabled = off;
  }
}

/** Training mode: one coaching hint at a time, each given once per run. */
function coach(s, list) {
  // (The VTS's shore seat has no ship to be told how to handle.)
  if (!MODES[app.mode].hints || s.paused || s.result || s.shore) return;
  // A hint stays up at least 12 s before the next one replaces it.
  if (!$('#coach').hidden && performance.now() - (app.coachShown ?? 0) < 12000) return;
  const hint = app.coach.update({
    heavyweather: s.heavyweather,
    cyclone: s.cyclone,
    time: s.time, sensors: s.sensors(), alerts: list, options: s.options, vis: s.vis,
    ttCount: s.tt.tracks.length, ukc: s.ukc, keyFor, fog: s.fog, mob: s.mob, berthing: s.berthing, anchors: s.anchors, anchorBerth: s.anchorBerth,
    fleetAhead: s.fleetRules?.ahead ?? null, bank: s.bank?.state, pilot: s.pilot
  });
  if (!hint) return;
  $('#coach-text').textContent = hint.text;
  $('#coach').hidden = false;
  app.coachShown = performance.now();
  clearTimeout(app.coachTimer);
  app.coachTimer = setTimeout(() => { $('#coach').hidden = true; }, 30000);
  $('#coach').dataset.hint = hint.id;
  s.record.event(s.time, 'note', `Hint: ${hint.text}`, { level: 'info', id: `hint-${hint.id}` });
}

/** The conning panel's *Sound off* line (its button turns sound back on) and the setup's switch, as the sound is. */
function paintSound() {
  $('#sound-note').hidden = soundOn();
  const sw = $('#setup-form')?.elements.sound;
  if (sw) sw.checked = soundOn();
}

/** Training mode: new alarms and warnings read aloud (the alert sound still plays). */
function speakNew(s) {
  const fresh = s.record.since(app.spoken);
  app.spoken = s.record.total;
  if (!(MODES[app.mode].hints && app.voice) || !soundOn() || !globalThis.speechSynthesis) return;
  for (const e of fresh) {
    if (e.kind !== 'alert' || (e.level !== 'alarm' && e.level !== 'warning')) continue;
    const u = new SpeechSynthesisUtterance(spokenAlert(e));
    u.lang = 'en-GB'; u.rate = 1.05;
    speechSynthesis.speak(u);
  }
}

/* ── Layout ───────────────────────────────────────────────────────────── */

/** The GMDSS button's pip: unread EGC and NAVTEX messages and DSC calls, red while an alarm of any is on. */
function paintGmdssPip() {
  const sat = app.session?.satc, ntx = app.session?.navtex, dsc = app.session?.dsc, pip = $('#gmdss-pip');
  const unread = (sat ? sat.egc.filter((m) => m.readAt === null).length : 0) + (ntx ? ntx.messages.filter((m) => m.readAt === null && (!m.stored || ntx.drill)).length : 0)
    + (dsc ? dsc.rx.filter((m) => m.readAt === null).length : 0);
  pip.hidden = !unread;
  pip.textContent = String(unread);
  pip.classList.toggle('alarm', (!!sat?.alarm && !sat.alarmAck) || (!!ntx?.alarm && !ntx.alarmAck) || (!!dsc?.alarm && !dsc.alarmAck));
}

/** At the GMDSS station: the focus to the next unit along the rack (its key pressed again). */
function nextGmdssUnit() {
  const units = [app.satcPanel, app.navtexPanel, app.dscPanel].filter(Boolean);
  const at = units.findIndex((u) => u.has(document.activeElement));
  units[(at + 1) % units.length]?.focus();
}

function setLayout(name) {
  if (!LAYOUTS.includes(name)) return;
  // The instructor's station is the host's, in a multiplayer exercise.
  if (name === 'instructor' && !app.net?.host) {
    if (app.session) status('The instructor station is the host\'s, in a multiplayer exercise.', 'warning');
    if (app.layout) return;
    name = 'bridge';
  }
  // The VTS has no bridge: the instructor station, its radar and its ECDIS (and the window from a
  // trainee's bridge, while it looks from there).
  if (app.net?.vtsLevel && !VTS_LAYOUTS.includes(name) && !(name === 'window' && instructor.pov !== null)) {
    if (app.session && app.layout) status('The VTS has no bridge: the instructor station, the radar and the ECDIS are its.', 'warning');
    if (app.layout && VTS_LAYOUTS.includes(app.layout)) return;
    name = 'instructor';
  }
  // On a bridge with a team each role has its own displays (js/net/crew.js).
  const allowed = crewLayouts(crewRole(), crewAboard());
  if (allowed && !allowed.includes(name)) {
    if (app.session && app.layout) status(`The ${name === 'window' ? 'window' : name.toUpperCase()} is not the ${CREW_TEXT[crewRole()].toLowerCase()}'s on this bridge.`, 'warning');
    if (app.layout && allowed.includes(app.layout)) return;
    name = allowed[0];
  }
  app.layout = name;
  $('#instructor-panel').hidden = name !== 'instructor';
  $('#gmdss-panel').hidden = name !== 'gmdss';
  if (name === 'gmdss') { app.satcPanel?.paint(true); app.navtexPanel?.paint(true); app.dscPanel?.paint(true); app.satcPanel?.focus(); }
  // Off the FPS view: no display in use over it, the mouse given back.
  if (name !== 'window') { unfocusConsole(); if (fpsLocked()) document.exitPointerLock?.(); }
  $('#stations').dataset.layout = name;
  for (const b of document.querySelectorAll('[data-layout-btn]')) b.setAttribute('aria-pressed', String(b.dataset.layoutBtn === name));
  app.panes?.setLayout(name);
  app.view3d?.setVisible(name === 'bridge' || name === 'window');
  // The view from a trainee's bridge is the 3D window's: gone with it.
  if (instructor.pov !== null && name !== 'bridge' && name !== 'window') watchShip(null);
  app.radar?.clear();
  if (name === 'instructor') { app.overview?.reset(); fillWeather(); paintInstructor(true); }
}

/* ── Conning ──────────────────────────────────────────────────────────── */

function buildTelegraph() {
  const box = $('#telegraph');
  box.innerHTML = [...TELEGRAPH].reverse().map((t) => `<button type="button" data-order="${t.order}" aria-pressed="false" title="${esc(t.label)}">${esc(t.short)}</button>`).join('');
  // The handle: astern to the left, ahead to the right. While it is held, the label shows the order it is in.
  app.lever = createTelegraphLever($('#tg-lever'), {
    orders: TELEGRAPH,
    current: () => app.session?.own.telegraph ?? 0,
    set: (order) => { if (crewGate('engine')) app.session?.setTelegraph(order); },
    knock: tgKnock,
    pending: (order) => {
      app.tgPending = order;
      app.view3d?.touchGauges?.();
      $('#tg-lever').dataset.order = order ?? '';
      if (order !== null) $('#c-engine').textContent = `${telegraphEntry(order).label}?`;
    }
  });
}

function bindConning() {
  bindCyclone(app, setLayout);
  // Never a page load from the bridge team's line, whatever shows it (the words go only on a bridge with a team).
  $('#bridge-say').addEventListener('submit', (ev) => ev.preventDefault());
  app.satcPanel = createSatcPanel(document.getElementById('satc'), {
    status: (text, level) => status(text, level),
    onAck: () => acknowledge('egc-distress', { at: 'gmdss' })
  });
  app.dscPanel = createDscPanel(document.getElementById('dsc'), {
    status: (text, level) => status(text, level),
    onAck: () => acknowledge('dsc-distress', { at: 'gmdss' })
  });
  app.navtexPanel = createNavtexPanel(document.getElementById('navtex'), {
    status: (text, level) => status(text, level),
    onAck: () => acknowledge('navtex-sar', { at: 'gmdss' })
  });
  app.sounderPanel = createSounderPanel(document.getElementById('sounder'), {
    onSet: (key, value) => { if (app.session?.sounder?.set(key, value)) app.sounderPanel.paint(); },
    onAck: () => acknowledge('depth-alarm', { at: 'sounder' }),
    onClose: () => sounderPanel(false),
    alarmState: () => { const a = app.bam.list(app.bamClock).find((x) => x.id === 'depth-alarm'); return a ? (a.state === 'unack' ? 'unack' : 'ack') : null; }
  });
  const helm = $('#helm');
  helm.min = String(-RUDDER_MAX);
  helm.max = String(RUDDER_MAX);
  helm.addEventListener('input', () => { const v = Number(helm.value); if (crewGate('helm', v)) app.session?.setHelm(v); });
  $('#c-alerts').addEventListener('click', (ev) => {
    const li = ev.target.closest('[data-alert]');
    if (li) acknowledge(li.dataset.alert);
  });
  // Graded helm orders (the MID button is one of them); in NFU or AUTO they take over in hand steering.
  $('#helm-steps').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-helm]');
    if (b && app.session && crewGate('helm', Number(b.dataset.helm))) { app.session.setHelm(Number(b.dataset.helm)); helm.value = b.dataset.helm; readoutClock = 0; }
  });
  $('#steer-mode').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-steer]');
    if (b) steerMode(b.dataset.steer);
  });
  // The compass error: the sun's bearing taken, the error entered in the book, the gyro's correction set.
  $('#compass').addEventListener('click', (ev) => {
    const s = app.session, c = s?.compass, b = ev.target.closest('[data-compass]');
    if (!b || !c?.drill || s.result) return;
    const what = b.dataset.compass;
    if (what === 'fold') {
      const open = $('#compass-body').hidden;
      $('#compass-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (what === 'obs') {
      const [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n);
      const o = c.observe(s.time, { utc0: s.utc0, lat, lon, gyroErr: s.own.gyroErr ?? 0, head: s.own.heading });
      if (!o.why) s.record.event(s.time, 'note', `${c.mode === 'amplitude' ? 'Amplitude' : 'Azimuth'}: ${observationLine(o)}`);
      else status(o.why);
    } else if (what === 'book') {
      const v = Number($('#compass-err').value), two = c.mode !== 'sun';
      const m = $('#compass-mag').value === '' ? NaN : Number($('#compass-mag').value);
      const mag = two ? ($('#compass-ew').value === 'west' ? -m : m) : null;
      if (!(v >= 0) || (two && !(m >= 0)) || !c.enter(s.time, $('#compass-hl').value === 'high' ? v : -v, mag)) {
        status(!c.obs.length ? `Take the ${c.mode === 'polaris' ? "Pole Star's" : "sun's"} bearing first` : two ? 'Enter the gyro and the standard compass errors in degrees' : 'Enter the error in degrees');
        return;
      }
      const b = c.book.at(-1);
      s.record.event(s.time, 'note', `Compass error book: gyro ${errorWords(b.error)}${two ? `; standard compass ${eastWest(b.mag)}, deviation ${eastWest(b.dev)}` : ''}.`);
    } else if (what === 'corr') {
      const v = Number($('#compass-corr').value);
      if (!(v >= 0)) { status('Enter the correction in degrees'); return; }
      c.setCorr($('#compass-corr-hl').value === 'high' ? v : -v);
      s.faults.setGyro(c.err, c.corr);
      s.record.event(s.time, 'note', `Gyro correction set: ${errorWords(c.corr)}.`);
    }
    paintCompass(s);
  });
  // Fire and flooding: only the VHF set can send a call.
  $('#emergency').addEventListener('click', (ev) => {
    const s = app.session, d = s?.emergency, b = ev.target.closest('[data-em]');
    if (!d?.on || !b || s.result) return;
    const id = b.dataset.em;
    if (id === 'fold') {
      const body = $('#em-body'); body.hidden = !body.hidden;
      b.textContent = body.hidden ? 'Open' : 'Fold';
      b.setAttribute('aria-expanded', String(!body.hidden));
    } else if (id === 'radio') { setLayout('gmdss'); app.dscPanel.focus(); }
    else if (id === 'silence') app.bam.silence(app.bamClock);
    else if (id === 'ack') acknowledge('emergency');
    else if (d.act(id) && id === 'alarm') emNext = emBlast = 0;
    readoutClock = 0;
    paintEmergency(s);
  });
  // Celestial navigation: the sextant up and its arc, the index error, a sight marked, the fix and its plot.
  $('#celestial').addEventListener('click', (ev) => {
    const s = app.session, c = s?.celestial, b = ev.target.closest('[data-cel], [data-cel-step]');
    if (!b || !c?.on || s.result) return;
    if (b.dataset.celStep) { c.setReading(c.reading + Number(b.dataset.celStep)); paintCelestial(s); return; }
    const what = b.dataset.cel;
    if (what === 'fold') {
      const open = $('#cel-body').hidden;
      $('#cel-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (what === 'up') { sextantUp(!sx.up); return; }
    if (what === 'ie') {
      if (c.body !== 'Horizon') { status('Look at the horizon with the sextant first: its reflection in line with it'); return; }
      c.enterIe(s.time, c.reading);
      s.record.event(s.time, 'note', `Sextant index error: ${ieWords(c.ieFound)}.`);
    } else if (what === 'mark') {
      const g = c.mark(s.time, celPos(s), celDr(s));
      if (g.why) { status(g.why); return; }
      s.record.event(s.time, 'note', `Sight: ${g.body} ${dm(g.hs)} at ${hms(g.utcS)} UTC.`);
    } else if (what === 'polaris' || what === 'identify') {
      const out = $('#cel-fix');
      if (what === 'polaris') {
        const p = c.polarisLat();
        out.textContent = p ? `Latitude by Polaris ${dm(Math.abs(p.lat))} ${p.lat < 0 ? 'S' : 'N'} (taken at ${hms(p.utcS)} UTC)` : 'Take Polaris with the sextant first.';
        if (p) s.record.event(s.time, 'note', `Latitude by Polaris ${dm(Math.abs(p.lat))} ${p.lat < 0 ? 'S' : 'N'}.`);
      } else {
        const f = c.identify();
        out.textContent = f
          ? `${UNKNOWN} at ${hms(f.utcS)} UTC: Ho ${dm(f.ho)}, Zn ${pad3(Math.round(f.zn))}° → Dec ${f.dec < 0 ? 'S' : 'N'} ${dm(Math.abs(f.dec))}, LHA ${dm(f.lha)}, SHA ${dm(f.sha)}: ${f.name}.`
          : `Take the unknown star's altitude with the sextant first (its azimuth is read as you mark it).`;
        if (f) { s.record.event(s.time, 'note', `Star identified: ${f.name} (Dec ${f.dec < 0 ? 'S' : 'N'} ${dm(Math.abs(f.dec))}, SHA ${dm(f.sha)}).`); $('#cel-sights').replaceChildren(); }
      }
    } else if (what === 'fix' || what === 'noon') {
      const out = $('#cel-fix');
      if (what === 'noon') {
        const n = c.noonLat();
        out.textContent = n ? `Noon latitude ${dm(Math.abs(n.lat))} ${n.lat < 0 ? 'S' : 'N'} (the sun on the meridian at ${hms(n.utcS)} UTC)` : 'Take the sun as it reaches its greatest altitude on the meridian first.';
        if (n) s.record.event(s.time, 'note', `Noon latitude ${dm(Math.abs(n.lat))} ${n.lat < 0 ? 'S' : 'N'}.`);
      } else {
        const f = c.fix();
        app.celFix = f.why ? null : f;
        out.textContent = f.why ?? `Fix ${latLonText(f)} at ${hms(f.utcS)} UTC: ${f.lines.length} lines, cut ${f.cut}°. Plot it on the ECDIS.`;
      }
    } else if (what === 'plot') {
      const f = app.celFix;
      if (!f) { status('Work the fix first'); return; }
      c.plot(f);
      const [e, n] = s.projection.toEN(f.lat, f.lon);
      s.faults.setFix(e, n);
      s.record.event(s.time, 'note', `Fix by celestial observation ${latLonText(f)} plotted; DR from it.`);
      app.celFix = null;
      $('#cel-fix').textContent = `Plotted: ${latLonText(f)} at ${hms(f.utcS)} UTC. Dead reckoning goes on from it.`;
    }
    paintCelestial(s);
  });
  $('#cel-pick').addEventListener('change', () => {
    const s = app.session, c = s?.celestial;
    if (!c?.on) return;
    c.aim($('#cel-pick').value);
    if (sx.up) sextantUp(true);
    paintCelestial(s);
  });
  $('#cel-limb').addEventListener('change', () => {
    const s = app.session, c = s?.celestial;
    if (!c?.on) return;
    c.limb = $('#cel-limb').value === 'upper' ? 'upper' : 'lower';
    sx.kind = '';
    paintCelestial(s);
  });
  // Sea trials: the trial picked to run next, or the one running given up.
  $('#trials-pick').innerHTML = Object.entries(TRIALS).map(([id, t]) => `<option value="${id}">${esc(t.label)}</option>`).join('');
  $('#trials-pick').addEventListener('change', () => { if (app.session) paintTrials(app.session, true); });
  $('#trials').addEventListener('click', (ev) => {
    const s = app.session, d = s?.trials, b = ev.target.closest('[data-trials]');
    if (!b || !d?.drill || s.result) return;
    const what = b.dataset.trials;
    if (what === 'fold') {
      const open = $('#trials-body').hidden;
      $('#trials-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (what === 'pick') {
      if (!d.choose($('#trials-pick').value)) { status('A trial is running: finish it or give it up first'); return; }
    } else if (what === 'abandon' && d.abandon()) s.record.event(s.time, 'note', 'Sea trial given up.');
    paintTrials(s, true);
  });
  // The emergency steering drill: the procedure's steps, the orders by telephone to the steering gear room, the log.
  $('#emsteer').addEventListener('click', (ev) => {
    const s = app.session, e = s?.emsteer, b = ev.target.closest('[data-emsteer]');
    if (!b || !e?.drill || s.result) return;
    const what = b.dataset.emsteer;
    if (what === 'fold') {
      const open = $('#emsteer-body').hidden;
      $('#emsteer-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (what === 'note') e.noteTime(s.time);
    else if (what === 'announce') e.announce(s.time);
    else if (what === 'other') e.otherSystem(s.time);
    else if (what === 'send') e.send(s.time);
    else if (what === 'log' && !e.log(s.time)) status('Log the drill once the bridge has the steering again');
    else if (what === 'order') {
      const id = $('#emsteer-order').value, raw = $('#emsteer-course').value.trim();
      e.order(s.time, id, id === 'course' && raw !== '' ? Number(raw) : NaN);
    }
    paintEmsteer(s);
  });
  $('#emsteer-order').addEventListener('change', () => { $('#emsteer-course').hidden = $('#emsteer-order').value !== 'course'; });
  // Identify: the vessel in the binoculars (or picked) by her lights or shapes, a fog signal heard by its meaning.
  $('#identify').addEventListener('click', (ev) => {
    const s = app.session, d = s?.identify, b = ev.target.closest('[data-identify]');
    if (!b || !d?.on) return;
    const what = b.dataset.identify;
    if (what === 'fold') {
      const open = $('#id-body').hidden;
      $('#id-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result) return;
    if (what === 'open') { identifyOpen(); return; }
    if (what === 'cancel') { idp.ask = null; $('#id-ask').hidden = true; }
    else if (what === 'answer' && idp.ask) {
      const pick = $('#id-what').value, aspect = $('#id-aspect').hidden ? null : $('#id-aspect').value || null;
      if (!pick) { status('Say what she is first'); return; }
      if (!$('#id-aspect').hidden && !aspect) { status('Say which side of her you see'); return; }
      identifySaid(d.identify(s, idp.ask, { pick, aspect }));
      idp.ask = null;
      $('#id-ask').hidden = true;
    } else if (what === 'sound') {
      const id = Number($('#id-heard').value), means = $('#id-means').value;
      if (!means) { status('Say what the signal means first'); return; }
      identifySaid(d.identifySound(s, id, means));
      $('#id-means').value = '';
    }
    paintIdentify(s);
  });
  // Parallel indexing (js/pindex.js): the cross-index deviation said to the master, by the index.
  $('#pindex').addEventListener('click', (ev) => {
    const s = app.session, d = s?.pindex, b = ev.target.closest('[data-pindex]');
    if (!b || !d?.on) return;
    const what = b.dataset.pindex;
    if (what === 'fold') {
      const open = $('#pix-body').hidden;
      $('#pix-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result || !['port', 'on', 'stbd'].includes(what)) return;
    const r = d.callOut(s.time, s.own, $('#pix-nm').value === '' ? NaN : Number($('#pix-nm').value), what);
    const el = $('#pix-said');
    el.textContent = r.why;
    if (r.call) { el.dataset.right = String(r.call.ok); $('#pix-nm').value = ''; } else delete el.dataset.right;
    paintPindex(s);
  });
  // ── Coastal navigation (js/coastal.js): a bearing or range taken, named or dropped, picked for the fix, plotted.
  $('#coastal').addEventListener('click', (ev) => {
    const s = app.session, c = s?.coastal, b = ev.target.closest('[data-coastal]');
    if (!b || !c?.on) return;
    const what = b.dataset.coastal;
    if (what === 'fold') {
      const open = $('#cst-body').hidden;
      $('#cst-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result) return;
    const r = app.radar?.state;
    if (what === 'ebl' || what === 'vrm' || what === 'both') {
      // The radar's EBL (true) and VRM as set: on the object's echo by a click on it, or by the wheel.
      if ((what !== 'vrm' && !r?.ebl.on) || (what !== 'ebl' && !r?.vrm.on)) { status(`Set the radar's ${what === 'vrm' ? 'VRM' : what === 'ebl' ? 'EBL' : 'EBL and VRM'} on the object first (a click on its echo sets both)`); return; }
      if (what === 'both') coastalTake('both', 'radar', r.ebl.bearing, r.vrm.range / NM);
      else coastalTake(what === 'ebl' ? 'bearing' : 'range', 'radar', what === 'ebl' ? r.ebl.bearing : r.vrm.range / NM);
    } else if (what === 'eye') {
      const id = $('#cst-eye').value;
      if (id === '') { status('No charted object in sight'); return; }
      const dr = coastalDr(s), x = c.visual(Number(id), s.time, s.own, dr, s.own.heading);
      if (x) s.record.event(s.time, 'note', `Coastal: bearing taken, ${c.words(x)}.`);
    } else if (what === 'name') {
      const x = c.unnamed, id = $('#cst-obj').value;
      if (!x) return;
      if (id === '') { status('Say which charted object it was first'); return; }
      c.name(x, Number(id));
      s.record.event(s.time, 'note', `Coastal: ${c.words(x)}.`);
      status(`${c.words(x)}: on the list for the next fix`);
    } else if (what === 'discard') c.discard(c.unnamed);
    else if (what === 'fix') {
      const f = c.fix();
      cst.fix = f.why ? null : f;
      $('#cst-fix').textContent = f.why ?? coastalFixWords(s, f);
    } else if (what === 'plot') {
      const f = cst.fix;
      if (!f) { status('Work the fix first'); return; }
      c.plot(f);
      // The fix is for the last line's time: the DR goes on from it by her run since.
      const now = coastalDr(s);
      s.faults.setFix(f.e + now.e - f.dr.e, f.n + now.n - f.dr.n);
      s.record.event(s.time, 'note', `Coastal fix ${latLonText(celPos(s, f.e, f.n))} at ${c.clock(f.at)} plotted; DR from it.`);
      cst.fix = null;
      $('#cst-fix').textContent = `Plotted: ${latLonText(celPos(s, f.e, f.n))} at ${c.clock(f.at)}. Dead reckoning goes on from it.`;
    }
    paintCoastal(s, true);
  });
  // A line ticked in or out of the next fix.
  $('#cst-list').addEventListener('change', (ev) => {
    const s = app.session, c = s?.coastal, box = ev.target.closest('input[data-obs]');
    if (!box || !c?.on || s.result) return;
    const x = c.obs[Number(box.dataset.obs)];
    if (x) { x.use = box.checked; if (x.pair !== null && c.obs[x.pair]) c.obs[x.pair].use = box.checked; }
    cst.fix = null;
    paintCoastal(s, true);
  });
  // ── (end coastal navigation)
  // Taking over the watch: a check done, a query to the second officer, the watch taken over.
  $('#handover').addEventListener('change', (ev) => {
    const s = app.session, h = s?.handover, box = ev.target.closest('input[data-check]');
    if (!box || !h?.drill || s.result) return;
    if (!h.check(s.time, box.dataset.check)) box.checked = h.done[box.dataset.check] !== undefined;
    box.disabled = box.checked;
  });
  $('#handover').addEventListener('click', (ev) => {
    const s = app.session, h = s?.handover, b = ev.target.closest('[data-handover]');
    if (!b || !h?.drill || s.result || h.takenAt !== null) return;
    if (b.dataset.handover === 'fold') {
      const open = $('#handover-body').hidden;
      $('#handover-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (b.dataset.handover === 'query') {
      const what = $('#handover-query').value, said = h.query(s.time, what);
      s.record.event(s.time, 'note', `Queried with the second officer: ${HANDOVER_QUERIES[what].toLowerCase()}. ${said}`);
    } else if (h.takeOver(s.time, s)) {
      s.record.event(s.time, 'note', 'Watch taken over from the second officer.');
      status('You have the watch');
    }
    paintHandover(s);
  });
  // The steering gear test: a pump started or stopped, the steering gear room called, the result reported.
  $('#steer-gear').addEventListener('click', (ev) => {
    const s = app.session, t = s?.steerTest, b = ev.target.closest('[data-pump], [data-sg]');
    if (!b || !t?.drill || s.result) return;
    const fl = s.faults, own = s.own;
    if (b.dataset.pump) {
      const i = Number(b.dataset.pump);
      fl.setPump(i, !fl.pumps[i]);
      s.record.event(s.time, 'note', `Steering pump ${i + 1} ${fl.pumps[i] ? 'started' : 'stopped'}.`);
    } else if (b.dataset.sg === 'call') {
      const said = t.call(s.time, { rudder: own.rudder ?? 0, pumps: fl.pumps });
      s.record.event(s.time, 'note', said);
      status(said);
    } else if (t.decide(s.time, b.dataset.sg)) {
      s.record.event(s.time, 'note', `Steering gear test reported to the master: ${STEER_VERDICTS[t.verdict].toLowerCase()}.`);
      status(`Steering gear test: ${STEER_VERDICTS[t.verdict]}, reported to the master`);
    }
    readoutClock = 0;
  });
  $('#fog-prog').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-fog]');
    if (b) fogProgramme(b.dataset.fog);
  });
  $('#btn-whistle').addEventListener('click', (ev) => { if (!app.session?.result) app.session?.whistle(ev.shiftKey ? 'S' : 'P'); readoutClock = 0; });
  $('#btn-mob').addEventListener('click', () => mobMark());
  $('#btn-boat').addEventListener('click', () => launchBoat());
  $('#btn-anchors').addEventListener('click', () => anchorPanel(!app.anchorOpen));
  $('#btn-tugs').addEventListener('click', () => tugPanel(!app.tugOpen));
  $('#tug-close').addEventListener('click', () => tugPanel(false));
  $('#tug-block').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tug-order]');
    if (b) tugOrder(b.closest('[data-tug]').dataset.tug, b.dataset.tugOrder, Number(b.dataset.power));
  });
  $('#tow-fast').addEventListener('click', () => towOrder('fast'));
  $('#tow-go').addEventListener('click', () => towOrder('go'));
  $('#tug-thruster').addEventListener('input', (ev) => {
    const s = app.session;
    if (s && !s.result) s.setThruster(Number(ev.target.value));
    readoutClock = 0;
  });
  $('#btn-sounder').addEventListener('click', () => sounderPanel(!app.sounderOpen));
  $('#ro-depth').addEventListener('click', () => sounderPanel(true));
  $('#ro-depth').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); sounderPanel(true, { focus: true }); } });
  $('#anchor-close').addEventListener('click', () => anchorPanel(false));
  $('#anchor-block').addEventListener('click', (ev) => {
    const side = ev.target.closest('[data-anchor-side]');
    if (side) { app.anchorSide = side.dataset.anchorSide; readoutClock = 0; return; }
    const sh = ev.target.closest('[data-anchor-sh]');
    if (sh) { anchorTarget(Number(sh.dataset.anchorSh)); return; }
    const b = ev.target.closest('[data-anchor]');
    if (b) anchorOrder(b.dataset.anchor);
  });
  $('#btn-short').addEventListener('click', () => { if (!app.session?.result) app.session?.whistle('S'); readoutClock = 0; });
  // Rule 34: a whole whistle signal, and her manoeuvring light with it (js/signals.js).
  $('#whistle-sig').addEventListener('change', (ev) => {
    const p = ev.target.value;
    ev.target.value = '';
    if (p && !app.session?.result) app.session?.whistleSignal(p);
    readoutClock = 0;
  });
  $('#btn-mlight').addEventListener('click', (ev) => {
    const s = app.session;
    if (!s || s.result) return;
    const on = s.setManoeuvringLight(ev.currentTarget.getAttribute('aria-pressed') !== 'true');
    ev.currentTarget.setAttribute('aria-pressed', String(on));
  });
  // The signals drill: what a signal heard meant.
  $('#signals').addEventListener('click', (ev) => {
    const s = app.session, g = s?.signals, b = ev.target.closest('[data-signals]');
    if (!b || !g?.drill) return;
    if (b.dataset.signals === 'fold') {
      const open = $('#sig-body').hidden;
      $('#sig-body').hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? 'Fold' : 'Open';
      return;
    }
    if (s.result || b.dataset.signals !== 'answer') return;
    const k = Number($('#sig-heard').value), means = $('#sig-means').value;
    if (!means) { status('Say what she signalled first'); return; }
    const r = g.answer(k, means);
    const el = $('#sig-said');
    el.textContent = r.why;
    if (r.h?.answer) el.dataset.right = String(r.h.right); else delete el.dataset.right;
    $('#sig-means').value = '';
    sgp.key = '';
    paintSignals(s);
  });
  // The signal lamp: lit while the button is held.
  const lampBtn = $('#btn-lamp');
  lampBtn.addEventListener('pointerdown', (ev) => { if (ev.button === 0) { lampBtn.setPointerCapture?.(ev.pointerId); lampKey(true); } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) lampBtn.addEventListener(t, () => lampKey(false));
  lampBtn.addEventListener('keydown', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) { ev.preventDefault(); ev.stopPropagation(); lampKey(true); } });
  lampBtn.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); lampKey(false); } });
  $('#autopilot').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ap]');
    if (b && app.session && !app.session.result && crewGate('turn', Number(b.dataset.ap))) { app.session.steering.turnBy(Number(b.dataset.ap)); readoutClock = 0; }
  });
  $('#ap-limit').addEventListener('click', () => {
    const st = app.session?.steering;
    if (!st || app.session.result) return;
    nextRudderLimit(st);
    readoutClock = 0;
  });
  $('#btn-help').addEventListener('click', () => showHelp());
  const controls = bindControls($('#controls'), {
    input: app.input,
    onChange: () => {
      try { localStorage.setItem(INPUT_STORE, JSON.stringify(app.input.toJSON())); } catch { /* storage off: kept for this visit */ }
      $('#help-keys').replaceChildren();
      keyHints();
    },
  });
  keyHints();
  $('#btn-controls').addEventListener('click', () => { $('#help').close(); controls.open(); });
  $('#telegraph').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-order]');
    if (b && crewGate('engine')) app.session?.setTelegraph(Number(b.dataset.order));
  });
  $('#btn-pause').addEventListener('click', () => pause(!app.session?.paused));
  for (const b of document.querySelectorAll('[data-warp-answer]')) b.addEventListener('click', () => {
    const box = $('#warp-ask'), link = app.net?.host ?? app.net?.station;
    if (link && box.dataset.id) link.answerWarp(Number(box.dataset.id), b.dataset.warpAnswer === 'yes');
    box.hidden = true;
  });
  $('#btn-warp').addEventListener('click', () => {
    // A shared clock: any bridge has real time at once; more is asked of every ship (or with ]).
    if (app.session && sharedClock()) { askWarp(app.session.warpIndex > 0 ? 1 : WARPS[Math.min(1, warpLimit())]); return; }
    if (!app.session || !ownClock()) return;
    app.session.setWarp((app.session.warpIndex + 1) % (warpLimit() + 1));
    $('#btn-warp').textContent = `×${app.session.warps[app.session.warpIndex]}`;
  });
  for (const b of document.querySelectorAll('[data-layout-btn]')) b.addEventListener('click', () => setLayout(b.dataset.layoutBtn));
  // New session: the run (and any debrief's resume) holds while the setup is open.
  $('#btn-restart').addEventListener('click', () => {
    app.debriefPaused = null;
    $('#result').close();
    if (app.session) pause(true);
    $('#setup').showModal();
  });
  $('#btn-condition').addEventListener('click', () => { if (app.session) { pause(true); showCondition(); } });
  $('#btn-poster').addEventListener('click', openPoster);
  // The pilot ladder: the bridge picks its side, the height of its foot and the arrangement, and rigs it.
  $('#ladder-height').innerHTML = PILOT_GUIDE.rigHeightsM.map((h) => `<option value="${h}">${h} m above water</option>`).join('');
  $('#ladder-arr').innerHTML = Object.entries(LADDER_ARRANGEMENTS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  $('#ladder').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'), p = app.session?.pilot;
    if (!b || !p || b.disabled) return;
    if (b.dataset.ladderSide) {
      app.ladderSide = Number(b.dataset.ladderSide);
      paintLadder(app.session, true);
      return;
    }
    const r = b.id === 'ladder-in' ? p.rigLadder(null)
      : p.rigLadder({ side: app.ladderSide ?? p.side, heightM: Number($('#ladder-height').value), arrangement: $('#ladder-arr').value });
    if (!r.ok) status(r.why, 'warning');
    else status(b.id === 'ladder-in' ? 'Pilot ladder taken in.' : 'Pilot ladder rigged.');
    paintLadder(app.session, true);
  });
}

function steerMode(mode) {
  const s = app.session;
  if (!s || s.result || !STEER_MODES[mode] || !crewGate('mode', mode)) return;
  s.steering.setMode(mode);
  status(mode === 'auto' ? `Autopilot: steering ${pad3(s.steering.setHeading)}°, rudder limit ${s.steering.rudderLimit}°` : STEER_MODES[mode].title);
  readoutClock = 0;
}

/** Sets own ship's fog signal programme (js/fog.js). */
function fogProgramme(id) {
  const s = app.session, p = s?.fog.programmes[id], pending = fogPick;
  if (fogPick) { clearTimeout(fogPick.timer); fogPick = null; }
  if (!s || !p || s.result) {
    // A key choice still settling when the run ended: say what stands, not what was being picked.
    if (pending && s) status(`Fog signal: ${PROGRAMMES[s.fog.programme].label.toLowerCase()}`);
    return;
  }
  s.setFogProgramme(id);
  // Short, so the alerts block keeps its height: the interval and its guide are in the tooltip.
  status(`Fog signal: ${p.label.toLowerCase()}${p.signal ? `, ${p.signal.label} (${p.signal.rule})` : ''}`);
  readoutClock = 0;
}

/** Wall-clock time (ms) after the last press of the programme key before its choice is set. */
const FOG_KEY_SETTLE_MS = 800;
let fogPick = null;
/**
 * The programme key steps a choice that is set once the key rests: passing through a programme
 * on the way to another does not sound it (each programme's first signal is at once).
 */
function fogProgrammeKey() {
  const s = app.session;
  if (!s || s.result) return;
  const from = fogPick?.id ?? s.fog.programme;
  const id = PROGRAMME_ORDER[(PROGRAMME_ORDER.indexOf(from) + 1) % PROGRAMME_ORDER.length];
  if (fogPick) clearTimeout(fogPick.timer);
  // fogProgramme() clears the pick itself, so it knows a choice was pending when the run has ended.
  fogPick = { id, timer: setTimeout(() => { if (app.session === s) fogProgramme(id); else fogPick = null; }, FOG_KEY_SETTLE_MS) };
  status(`Fog signal programme: ${PROGRAMMES[id].label.toLowerCase()} (set when the key rests)`);
  readoutClock = 0;
}

/** Takes the true bearing of the view's centre, as with a bearing repeater. */
/* ── Signal lamp (js/lamp.js) ───────────────────────────────────────────── */

/** Where her lamp is aimed: where the bridge looks (the 3D view), else ahead. */
function lampAim() {
  const s = app.session, v = app.view3d;
  if (!s) return 0;
  return norm360(s.own.heading + (v && !v.failed ? v.look.yaw : 0));
}

/** Her lamp keyed on or off (the key or the button held): to the other bridges in multiplayer. */
function lampKey(on) {
  const s = app.session, lamps = app.lamps;
  if (!lamps) return false;
  if (on && (!s || s.result || s.paused)) return false;
  const edge = lamps.key(on, performance.now() / 1000, lampAim());
  const btn = $('#btn-lamp');
  if (btn) { if (lamps.own.on) btn.dataset.lit = ''; else delete btn.dataset.lit; }
  if (edge && app.net) (app.net.host ?? app.net.station)?.lamp(edge);
  return true;
}

/** A sending read: hers (what she keyed, as it reads) or another ship's she saw. */
function lampRead(r) {
  const s = app.session;
  if (!s) return;
  const words = r.steady ? 'a steady light' : r.text ? r.text : `${r.code} (no letters)`;
  let line;
  if (r.kind === 'sent') {
    line = `Lamp sent: ${words}`;
    if (!r.steady && callsForName(r.text)) lampAnswer(s);
  } else {
    const rel = norm360(r.brg - s.own.heading);
    const side = rel < 5 || rel > 355 ? 'ahead' : rel > 175 && rel < 185 ? 'astern' : rel < 180 ? `${rel.toFixed(0)}° to starboard` : `${(360 - rel).toFixed(0)}° to port`;
    line = r.steady ? `A light to attract attention, bearing ${r.brg.toFixed(0).padStart(3, '0')}° (${side})` : `Lamp seen bearing ${r.brg.toFixed(0).padStart(3, '0')}° (${side}): ${words}`;
  }
  const out = $('#lamp-rx');
  if (out) { out.textContent = line; out.title = line; out.dataset.kind = r.kind; }
  if (!s.familiarise && !s.result) s.record.event(s.time, 'note', line, { id: 'lamp' });
  if (r.kind === 'seen') status(line);
}

/** A ship of the traffic in her lamp's beam answers a call for her name, a few seconds on, with her own. */
function lampAnswer(s) {
  const lamps = app.lamps, own = s.own;
  const lamp = { e: own.e, n: own.n, aim: lamps.own.aim };
  const ctx = { day: s.options.daylight === 'night' ? 0 : 1, visM: (s.vis?.nm ?? 15) * 1852 };
  let best = null, bestD = Infinity;
  for (const t of s.traffic.ships) {
    if (t.alive === false || t.seat !== undefined || !t.spec?.name) continue;
    if (lampSeen(lamp, t, ctx) < 0.3) continue;
    const d = Math.hypot(t.e - own.e, t.n - own.n);
    if (d < bestD) { best = t; bestD = d; }
  }
  if (!best) return;
  const aim = norm360(Math.atan2(own.e - best.e, own.n - best.n) * 180 / Math.PI);
  lamps.play(best, `DE ${best.spec.name}`, performance.now() / 1000 + 4, aim);
}

function takeBearing() {
  const s = app.session, v = app.view3d;
  if (!s || !v || v.failed) return;
  const rel = norm360(v.look.yaw);
  const brg = norm360(s.own.heading + v.look.yaw);
  const side = rel < 0.5 || rel > 359.5 ? 'ahead' : rel > 179.5 && rel < 180.5 ? 'astern' : rel < 180 ? `${rel.toFixed(0)}° to starboard` : `${(360 - rel).toFixed(0)}° to port`;
  const text = `Bearing ${brg.toFixed(1).padStart(5, '0')}° T (${side})`;
  status(text);
  s.record.event(s.time, 'note', text, { level: 'info', id: 'bearing' });
  // Coastal navigation: the bearing goes in the panel's list, to be named (js/coastal.js).
  if (s.coastal?.on && !s.result) coastalTake('bearing', 'visual', brg);
  const mark = $('#bearing-mark');
  mark.classList.remove('is-taken'); void mark.offsetWidth; mark.classList.add('is-taken');
}

/** Every key, for the help sheet (F1). */
// Mouse and on-screen controls listed in the keys sheet beside the orders on keys.
const MOUSE_HELP = Object.freeze({
  Lookout: [['Drag · wheel', 'Look round · zoom, in the window']],
  Radar: [['Wheel · Shift+wheel · Alt+wheel', 'Range · VRM · EBL'], ['ACQ, then click', 'Acquire an echo']],
  Simulation: [
    ['Drag a divider', 'Resize the bridge layout\'s panes (arrows on a focused divider; double-click resets)'],
    ['POP OUT', 'Open the ECDIS, radar or conning in its own window, for a second screen (DOCK or closing it brings it back)']
  ]
});

/** The keys sheet's groups from the trainee's key map: [group, [[keys, what], …]]. */
/** The keys (and controller button) an order is on, in words: "A (or ←)"; none set says so. */
function keyFor(id) {
  const keys = app.input.keysOf(id).filter(Boolean).map(keyLabel);
  const b = app.input.buttonOf(id);
  if (app.input.pad.enabled && b !== null) keys.push(`Pad ${b}`);
  return !keys.length ? 'its key (none set: see Controls)' : keys.length === 1 ? keys[0] : `${keys[0]} (or ${keys.slice(1).join(', ')})`;
}

/** An order's keys in a title: "A or ←", or "no key". */
const keysIn = (id) => app.input.keysOf(id).filter(Boolean).map(keyLabel).join(' or ') || 'no key';

/**
 * Titles and hints that name keys, with the words around them: found once (a panel can move to
 * its own window later), rewritten whenever the key map changes.
 */
let keyTitled = null;
function keyHints() {
  keyTitled ??= [
    ['[data-layout-btn="bridge"]', () => `Window, ECDIS, radar and conning (${keysIn('layoutBridge')})`],
    ['[data-layout-btn="ecdis"]', () => `ECDIS full screen (${keysIn('layoutEcdis')})`],
    ['[data-layout-btn="radar"]', () => `Radar full screen (${keysIn('layoutRadar')})`],
    ['[data-layout-btn="window"]', () => `Bridge view: mouse look, click a console to use it (${keysIn('layoutWindow')})`],
    ['[data-layout-btn="instructor"]', () => `Instructor station: every ship, the weather, a man overboard, the debriefs (${keysIn('layoutInstructor')})`],
    ['#btn-warp', () => `Time warp (${keysIn('warpDown')} and ${keysIn('warpUp')})`],
    ['[data-look="-90"]', () => `Look to port (${keysIn('lookPort')} turns left)`],
    ['[data-look="90"]', () => `Look to starboard (${keysIn('lookStbd')} turns right)`],
    ['#btn-pause', () => `Pause (${keysIn('pause')})`],
    ['#btn-help', () => `Keys and controls (${keysIn('help')})`],
    ['[data-look="bino"]', () => `Binoculars (${keysIn('binoculars')})`],
    ['#look-brg', () => `True bearing of the view's centre; ${keysIn('bearing')} takes it as a bearing`],
    ['[data-radar="cancel"]', () => `Cancel the selected track (${keysIn('cancelTrack')}); Shift-click, or Shift with that key, cancels every track`],
    ['[data-steer="hand"]', () => `Hand steering, follow-up (${keysIn('hand')})`],
    ['[data-steer="nfu"]', () => `Non-follow-up: hold ${keysIn('port')} or ${keysIn('stbd')} to move the rudder (${keysIn('nfu')})`],
    ['[data-steer="auto"]', () => `Autopilot: steers to the set heading (${keysIn('auto')})`],
    ['#midships', () => `Midships (${keysIn('midships')})`],
    ['[data-fog="off"]', () => `No fog signal (${keysIn('fogProgramme')} steps the programme)`],
    ['[data-fog="way"]', () => `Making way: ${programmeWords(app.session?.fog.programmes.way ?? PROGRAMMES.way)}. ${keysIn('fogProgramme')} steps the programme.`],
    ['[data-fog="stopped"]', () => `Stopped: ${programmeWords(app.session?.fog.programmes.stopped ?? PROGRAMMES.stopped)}. ${keysIn('fogProgramme')} steps the programme.`],
    ['[data-fog="anchor"]', () => `At anchor: ${programmeWords(PROGRAMMES.anchor)}. ${keysIn('fogProgramme')} steps the programme.`],
    ['#btn-whistle', () => `Whistle: one prolonged blast (${keysIn('whistle')}; Shift for one short blast)`],
    ['#btn-short', () => `Whistle: one short blast (Shift+${keysIn('whistle')})`],
    ['#btn-lamp', () => `Signal lamp: hold to key it in Morse (${keysIn('lamp')}), aimed where the bridge looks`],
  ].map(([sel, f]) => [document.querySelector(sel), f]).filter(([el]) => el);
  for (const [el, f] of keyTitled) el.title = f();
  $('#helm-hint').textContent = `${keysIn('port')} / ${keysIn('stbd')}: 5° (Shift 1°) · ${keysIn('midships')} midships · ${keysIn('help')} keys`;
}

function helpSheet() {
  const groups = new Map();
  for (const a of ACTIONS) {
    const keys = app.input.keysOf(a.id).filter(Boolean).map(keyLabel);
    const b = app.input.buttonOf(a.id);
    if (app.input.pad.enabled && b !== null) keys.push(`Pad ${b}`);
    if (!groups.has(a.group)) groups.set(a.group, []);
    groups.get(a.group).push([keys.length ? keys.join(' or ') : 'none', a.label]);
  }
  for (const [g, rows] of Object.entries(MOUSE_HELP)) groups.get(g)?.push(...rows);
  return [...groups];
}

const helpKeysHtml = () => helpSheet().map(([group, rows]) => `<section><h3>${esc(group)}</h3><dl>${rows.map(([k, v]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(v)}</dd>`).join('')}</dl></section>`).join('');

function showHelp() {
  const dlg = $('#help');
  if (!$('#help-keys').childElementCount) $('#help-keys').innerHTML = helpKeysHtml();
  if (!dlg.open) dlg.showModal();
}

/** The keys sheet in a panel's own window (F1 pressed there), to read; changing keys is in the page. */
function showHelpIn(w) {
  const d = w.document;
  let dlg = d.getElementById('help');
  if (!dlg) {
    dlg = d.createElement('dialog');
    dlg.id = 'help';
    dlg.className = 'help';
    dlg.setAttribute('aria-labelledby', 'help-title');
    dlg.innerHTML = `<header class="help-head"><h2 id="help-title">Keys and controls</h2></header>
      <div class="help-keys">${helpKeysHtml()}</div>
      <footer class="help-foot"><p class="fine">Keys and the controller are changed in the main window (Keys and controls).</p>
      <div class="actions"><form method="dialog"><button type="submit" class="primary">Close</button></form></div></footer>`;
    d.body.append(dlg);
  }
  if (!dlg.open) {
    // Keys rebound in the page since the last look show here too.
    dlg.querySelector('.help-keys').innerHTML = helpKeysHtml();
    dlg.showModal();
  }
}

/** The autopilot's next rudder limit. */
function nextRudderLimit(st) {
  const L = STEERING_GUIDE.rudderLimits;
  st.setLimit(L[(L.indexOf(st.rudderLimit) + 1) % L.length] ?? STEERING_GUIDE.defaultLimit);
}

function pause(on) {
  if (!app.session || app.session.result || !ownClock()) return;
  if (!on && app.phase === 'planning') setPhase('run');
  app.session.paused = !!on;
  $('#btn-pause').setAttribute('aria-pressed', String(!!on));
  $('#btn-pause').textContent = on ? 'Resume' : 'Pause';
}

/** Orders to the ship and the clock: none once the run has its result. */
const SHIP_ORDERS = new Set(['port', 'stbd', 'midships', 'hardPort', 'hardStbd', 'rudderLimit', 'stop', 'fogProgramme', 'whistle', 'hand', 'nfu', 'auto', 'ahead', 'astern', 'pause', 'warpUp', 'warpDown', 'bearing', 'mobMark', 'launchBoat', 'anchorLetGo', 'anchorHoldOn', 'anchorHeaveUp']);

/**
 * Gives an order from a key or a controller button (see `ACTIONS` in js/input.js).
 * @param {string} action
 * @param {{fine?:boolean, all?:boolean}} [o] fine: 1° helm steps; all: every track
 * @returns {boolean} whether the order was given
 */
function order(action, { fine = false, all = false } = {}) {
  const s = app.session;
  if (!s) return false;
  // After the result the ship takes no more orders; looking round, layouts and alerts still work.
  if (s.result && SHIP_ORDERS.has(action)) { status('The run is over: Debrief to review it, Run again or New session.', 'warning'); return true; }
  const step = fine ? 1 : 5;
  // On a bridge with a team, the wheel and the engines are some one's (js/net/crew.js).
  if (!s.result && !crewKeyGate(action, step)) return true;
  const side = action === 'port' ? -1 : action === 'stbd' ? 1 : 0;
  const mode = s.steering.mode;
  if (side && mode === 'auto') s.steering.turnBy(side * step);
  else if (side && mode === 'nfu') s.steering.tiller = side;
  else if (side) s.setHelm((s.own.helm ?? 0) + side * step);
  else {
    switch (action) {
      case 'midships': s.setHelm(0); break;
      case 'hardPort': s.setHelm(-RUDDER_MAX); break;
      case 'hardStbd': s.setHelm(RUDDER_MAX); break;
      case 'rudderLimit': nextRudderLimit(s.steering); break;
      case 'stop': s.setTelegraph(0); break;
      case 'fogProgramme': fogProgrammeKey(); break;
      case 'whistle': s.whistle(fine ? 'S' : 'P'); break;
      case 'hand': steerMode('hand'); break;
      case 'nfu': steerMode('nfu'); break;
      case 'auto': steerMode('auto'); break;
      case 'ahead': s.setTelegraph(s.own.telegraph + 1); break;
      case 'astern': s.setTelegraph(s.own.telegraph - 1); break;
      case 'lookPort': case 'lookStbd': {
        const side = action === 'lookPort' ? -1 : 1;
        if (fine && s.berthing) app.view3d?.setWing?.(side);
        else look({ yaw: (app.view3d?.look.yaw ?? 0) + side * 15 });
        break;
      }
      case 'binoculars': toggleBinoculars(); break;
      case 'identify': if (s.identify?.on) identifyOpen(); else return false; break;
      case 'bearing': takeBearing(); break;
      case 'mobMark': mobMark(); break;
      case 'launchBoat': launchBoat(); break;
      case 'anchors': anchorPanel(!app.anchorOpen); break;
      case 'tugs': tugPanel(!app.tugOpen); break;
      case 'thrusterPort': thrusterStep(-0.25); break;
      case 'thrusterStbd': thrusterStep(0.25); break;
      case 'thrusterStop': thrusterStep(0); break;
      case 'sounder': sounderPanel(!app.sounderOpen); break;
      case 'anchorLetGo': anchorOrder('letGo'); break;
      case 'anchorHoldOn': anchorOrder('holdOn'); break;
      case 'anchorHeaveUp': anchorOrder('heaveUp'); break;
      case 'ack': acknowledge(); break;
      case 'silence': app.bam.silence(app.bamClock); break;
      case 'sound': setSound(!soundOn()); paintSound(); break;
      case 'talk': if (!ptt(true)) return false; break;
      case 'lamp': if (!lampKey(true)) return false; break;
      case 'cancelTrack': cancelTrack(all); break;
      case 'pause':
      case 'warpDown':
      case 'warpUp':
        // A shared clock: time warp down is real time at once (any bridge's); up is asked of every ship.
        if (action !== 'pause' && sharedClock()) { askWarp(action === 'warpUp' ? WARPS[Math.min(warpLimit(), s.warpIndex + 1)] : 1); break; }
        if (!ownClock()) { status('Pause and time warp are the instructor\'s in a multiplayer exercise.', 'warning'); break; }
        if (action === 'pause') { pause(!s.paused); break; }
        s.setWarp(Math.min(warpLimit(), s.warpIndex + (action === 'warpUp' ? 1 : -1))); $('#btn-warp').textContent = `×${s.warps[s.warpIndex]}`; break;
      case 'layoutBridge': setLayout('bridge'); break;
      case 'layoutEcdis': setLayout('ecdis'); break;
      case 'layoutRadar': setLayout('radar'); break;
      case 'layoutWindow': setLayout('window'); break;
      case 'layoutInstructor': setLayout('instructor'); break;
      case 'layoutGmdss': if (app.layout === 'gmdss') nextGmdssUnit(); else setLayout('gmdss'); break;
      case 'help': showHelp(); break;
      default: return false;
    }
  }
  readoutClock = 0;
  if (s.own.helm != null) $('#helm').value = String(Math.round(s.own.helm));
  return true;
}

// Whether focus last moved by the pointer (a click or a touch) or by Tab, in any of the app's
// windows: a pop-out opened with a click starts with the mouse's focus. On a button the mouse
// focused, Space and Enter are orders, never a second press of it; on one reached with Tab they
// press it, as usual. Focus a dialog hands back to its opener keeps how it last moved.
let byPointer = false;

function bindKeys(win = window) {
  // The keys down in this window (by the physical key, so a release reads the same with or
  // without Shift or Option) and the order each gave when pressed: a key's repeats and its
  // release belong to that press (not to whatever the key is on by the time it comes up).
  const down = new Map();
  const held = (ev) => ev.code || keyOf(ev);
  win.addEventListener('pointerdown', () => { byPointer = true; }, true);
  win.addEventListener('keydown', (ev) => { if (ev.key === 'Tab') byPointer = false; }, true);
  // A slider let go after a press or a drag gives the keys back to the orders (not in a dialog,
  // where the arrows still fine-step it, and not after a change made with the keys).
  const release = (ev) => {
    const el = ev.target;
    if (byPointer && el.matches?.('input[type="range"]') && !el.closest('dialog')) el.blur();
  };
  win.addEventListener('pointerup', release, true);
  win.addEventListener('change', release, true);
  win.addEventListener('keydown', (ev) => {
    // A key a panel took for itself (the chart's zoom keys) is not an order too.
    if (ev.defaultPrevented) return;
    // Keys typed in a field or a dialog are not orders. In an ECDIS panel (Chart 1 scrolls with
    // the arrows) only the alert keys work, so an alarm can be acknowledged from anywhere.
    if (ev.target.closest('input, select, textarea, dialog[open]') || !plainKey(ev)) return;
    // A dialog open in the page (briefing, debrief, keys) holds the keys of the panels' windows too.
    if (document.querySelector('dialog[open]')) return;
    if (!app.session) return;
    // At the GMDSS station F1–F6 are the Inmarsat-C terminal's menu wherever the focus is
    // (F1 is not the keys there, and F5 does not reload the page).
    // In the NAVTEX and DSC units the F-keys are theirs (NAVTEX takes F1 and F2), not the terminal's.
    if (app.layout === 'gmdss' && /^F[1-6]$/.test(ev.key)) {
      if (ev.target.closest?.('#navtex, #dsc')) { ev.preventDefault(); return; }
      if (app.satcPanel?.key(ev.key)) { ev.preventDefault(); return; }
    }
    const k = keyOf(ev);
    // A repeat of a key pressed elsewhere (in a dialog, in a field) gives nothing.
    if (ev.repeat && !down.has(held(ev))) return;
    const action = ev.repeat ? down.get(held(ev)) : app.input.actionOf(k);
    // Space and Enter on a button reached with the keyboard press that button; on one the mouse
    // focused they do not press it again (Enter is no order, so it does nothing there).
    const btn = (ev.key === ' ' || ev.key === 'Enter') ? ev.target.closest('button, a, [role="button"]') : null;
    if (btn && !byPointer) return;
    if (btn) ev.preventDefault();
    if (ev.target.closest('.ec-settings') && action !== 'ack' && action !== 'silence') return;
    if (!ev.repeat) down.set(held(ev), action);
    // A held key acknowledges one alert, not each alert in turn; it gives one blast, one programme step.
    if ((action === 'ack' || action === 'whistle' || action === 'fogProgramme' || action === 'talk' || action === 'lamp') && ev.repeat) { ev.preventDefault(); return; }
    const mod = ev.shiftKey && shiftModifies(k);
    if (mod && ev.repeat && app.session?.berthing && (action === 'lookPort' || action === 'lookStbd')) return;
    if (action === 'help' && win !== window) { ev.preventDefault(); showHelpIn(win); return; }
    if (action && order(action, { fine: mod, all: mod })) ev.preventDefault();
  });
  // Non-follow-up: the rudder stops where it is when the tiller is let go.
  const letGo = (ev) => {
    const k = held(ev), a = down.get(k);
    down.delete(k);
    // The VHF's talk key let go: her set listens again.
    if (a === 'talk') ptt(false);
    if (a === 'lamp') lampKey(false);
    const st = app.session?.steering;
    if (st && st.mode === 'nfu' && (a === 'port' || a === 'stbd')) st.tiller = 0;
  };
  win.addEventListener('keyup', letGo);
  win.addEventListener('blur', () => { down.clear(); if (app.session) app.session.steering.tiller = 0; if (app.net?.talk?.keyed) ptt(false); lampKey(false); });
  // The page hidden (another app, a phone's home screen) with the talk key down: her set listens again.
  win.document.addEventListener('visibilitychange', () => { if (win.document.hidden && app.net?.talk?.keyed) ptt(false); });
}

/** A panel's own window takes the same keys as the page, and starts the sound like it. */
function bindPanelWindow(w) {
  bindKeys(w);
  // From the moment a dialog opens in the page, the panel's window takes no clicks or edits
  // (before the next frame makes it inert).
  const hold = (ev) => { if (document.querySelector('dialog[open]')) { ev.preventDefault(); ev.stopPropagation(); } };
  for (const type of ['keydown', 'pointerdown', 'pointermove', 'click', 'dblclick', 'input', 'change', 'wheel']) w.addEventListener(type, hold, { capture: true, passive: false });
  // A hidden page (minimised, or behind a full-screen app) gets no frames: a panel's window
  // shown on another screen then drives the simulation, so its instrument stays live.
  const tick = () => {
    if (w.closed) return;
    w.requestAnimationFrame(tick);
    if (document.hidden) frame();
  };
  w.requestAnimationFrame(tick);
  for (const ev of ['pointerdown', 'keydown']) w.addEventListener(ev, () => { app.sound.unlock(); app.fogSound.unlock(); app.net?.talk?.unlock(); }, { capture: true });
}

function look(change) { app.view3d?.setLook?.(change); }

/* ── FPS view (the window layout): mouse look, and a console's display used in full ─────────────── */

/** Degrees of look per pixel of mouse, as a share of the field over the window's height. */
const FPS_LOOK = 0.6;
/** The FPS view's state: the display aimed at (the cross when locked, else the pointer), the one in use. */
// `back`: the look before a display was used, and whether the mouse was locked to it (Esc and Back return there).
const fps = { aim: null, focus: null, mx: -1, my: -1, ax: 0, ay: 0, aw: 0, ah: 0, cross: false, back: null };
const CONSOLE_NAMES = Object.freeze({ ecdis: 'ECDIS', radar: 'Radar' });
const AIM_NAMES = Object.freeze({ ecdis: 'ECDIS · click to use', radar: 'Radar · click to use', telegraph: 'Telegraph · click the top half: ahead, the bottom: astern' });
/** The telegraph's knock at each detent (js/telegraph-lever.js), the conning panel's handle's and the 3D one's. */
const tgKnock = createKnock();
/** The 3D telegraph's handle in the FPS view: one detent a click, more while held (each HOLD_MS); set when let go. */
const pull = { dir: 0, order: 0, at: 0, timer: 0 };
const PULL_HOLD_MS = 420;

function fpsOn() { return app.layout === 'window' && !!app.session && !!app.view3d && !app.view3d.failed && !fps.focus; }
function fpsLocked() { return !!document.pointerLockElement && document.pointerLockElement === $('#view3d'); }
function lockPointer(host) {
  // (A browser may refuse it: then the mouse drags the view as before.)
  try { const p = host.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* refused */ }
}

/** The thin frame round the display aimed at, with its name; written only when it changes. */
function paintFpsAim() {
  const on = fpsOn(), locked = on && fpsLocked(), host = $('#view3d');
  let which = null;
  if (on) which = locked ? app.view3d.displayAt(host.clientWidth / 2, host.clientHeight / 2) : fps.mx >= 0 ? app.view3d.displayAt(fps.mx, fps.my) : null;
  const r = which ? app.view3d.displayRect(which) : null;
  const x = r ? Math.round(r.x) : 0, y = r ? Math.round(r.y) : 0, w = r ? Math.round(r.w) : 0, h = r ? Math.round(r.h) : 0;
  if (which !== fps.aim || x !== fps.ax || y !== fps.ay || w !== fps.aw || h !== fps.ah) {
    const el = $('#fps-aim');
    if (which !== fps.aim) {
      el.hidden = !which;
      host.classList.toggle('fps-pick', !!which);
      if (which) $('#fps-aim-name').textContent = AIM_NAMES[which];
    }
    if (which) { el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.width = `${w}px`; el.style.height = `${h}px`; }
    fps.aim = which; fps.ax = x; fps.ay = y; fps.aw = w; fps.ah = h;
  }
  if (locked !== fps.cross) { fps.cross = locked; $('#fps-cross').hidden = !locked; }
}

/** The focused display's panel over the window, inside its box (on a focus and a resize). */
function placeFocus() {
  const p = $(`#${fps.focus}-panel`), w = $('#window-panel');
  if (!p || !w) return;
  p.style.left = `${w.offsetLeft + Math.round(w.offsetWidth * 0.04)}px`;
  p.style.top = `${w.offsetTop + 40}px`;
  p.style.width = `${Math.round(w.offsetWidth * 0.92)}px`;
  p.style.height = `${Math.max(120, w.offsetHeight - 48)}px`;
}

/** A click on a console's display: she steps up to it, and its own panel is used in full over the view. */
function focusConsole(which, locked = false) {
  if (!CONSOLE_NAMES[which] || fps.focus === which) return;
  if (fps.focus) unfocusConsole();
  const l = app.view3d?.look;
  fps.back = l ? { yaw: l.yaw, pitch: l.pitch, fov: l.fov, locked } : null;
  fps.focus = which;
  app.view3d?.closeUp?.(which);
  $('#stations').dataset.focus = which;
  placeFocus();
  $('#fps-focus-name').textContent = CONSOLE_NAMES[which];
  $('#fps-focus').hidden = false;
  paintFpsAim();
  status(`${CONSOLE_NAMES[which]} in full: its controls are yours. Esc or Back: the view again.`);
}

/**
 * Back from a display to the view (Esc, Back, another layout): looking where she looked before it. From Esc and
 * Back (`relock`), the mouse is locked to the look again if it was (no click needed to go on looking round).
 */
function unfocusConsole({ relock = false } = {}) {
  if (!fps.focus) return;
  const p = $(`#${fps.focus}-panel`);
  for (const k of ['left', 'top', 'width', 'height']) p.style.removeProperty(k);
  fps.focus = null;
  delete $('#stations').dataset.focus;
  $('#fps-focus').hidden = true;
  app.view3d?.stepBack?.();
  const back = fps.back;
  fps.back = null;
  if (back) look({ yaw: back.yaw, pitch: back.pitch, fov: back.fov });
  // (Allowed without a click: the page let go of the lock itself when the display was used.)
  if (relock && back?.locked && fpsOn()) lockPointer($('#view3d'));
}

/** The 3D telegraph pulled one detent towards `dir` (+1 ahead, -1 astern), with its knock; set when let go. */
function pullTelegraph(dir) {
  const s = app.session;
  if (!s || s.result || !crewGate('engine')) return;
  const now = performance.now();
  if (!pull.dir) { pull.order = s.own.telegraph; tgKnock.unlock(); }
  else if (now - pull.at < LEVER_GUIDE.stepMs) return;
  const i = TELEGRAPH.findIndex((t) => t.order === pull.order) + dir;
  pull.dir = dir;
  if (i < 0 || i >= TELEGRAPH.length) return;
  pull.order = TELEGRAPH[i].order;
  pull.at = now;
  tgKnock.play();
  app.tgPending = pull.order;
  $('#c-engine').textContent = `${telegraphEntry(pull.order).label}?`;
  app.view3d?.touchGauges?.();
  clearTimeout(pull.timer);
  pull.timer = setTimeout(() => { if (pull.dir) pullTelegraph(pull.dir); }, PULL_HOLD_MS);
}
/** The 3D telegraph let go: the order it is in is rung. */
function releaseTelegraph() {
  if (!pull.dir) return;
  clearTimeout(pull.timer);
  pull.dir = 0;
  app.tgPending = null;
  const s = app.session;
  if (s && !s.result && pull.order !== s.own.telegraph && crewGate('engine')) s.setTelegraph(pull.order);
  app.view3d?.touchGauges?.();
  readoutClock = 0;
}
/** Binocular mode: a field this narrow (degrees, vertical) is the binoculars', from the button, B or the wheel. */
const BINO_FOV = 9;
// The Console look's pitch (°): the displays on the console fill the lower half of the window.
const CONSOLE_PITCH = -22;
/** Through the binoculars (js/view3d.js `binocular`): a narrow field out of the window, not one down at the console. */
const binoculars = () => !!app.view3d?.binocular;
/** The binoculars up (at the horizon where she looks, if she was looking down at the console), or down. */
function toggleBinoculars() {
  const l = app.view3d?.look;
  if (!l) return;
  look(binoculars() ? { fov: 48 } : { fov: BINO_FOV, pitch: l.pitch <= -10 ? -1.5 : l.pitch });
  // The field and the button at once, not at the next readout (a slow page may be a while drawing it).
  if (app.session) paintBino(app.session.sensors().hdg);
}
/** Binoculars: the two-circle field with a compass bearing (`hdg` her heading), while the view is narrowed to them. */
function paintBino(hdg) {
  const v3 = app.view3d;
  const bino = !!v3 && !v3.failed && binoculars() && !sx.up;
  const binoEl = readout('bino');
  if (binoEl.hidden === bino) { binoEl.hidden = !bino; readout('look-bar').querySelector('[data-look="bino"]').setAttribute('aria-pressed', String(bino)); }
  if (bino) { const t = `${pad3(Math.round(norm360(hdg + v3.look.yaw)) % 360)}°`, el = readout('bino-brg'); if (el.textContent !== t) el.textContent = t; }
}
/* ── Fire and flooding (js/emergency.js) ─────────────────────────────────────────────────── */
const generalBlasts = timeline(GENERAL_ALARM);
let emNext = 0, emBlast = 0, emButtons;
function startEmergency(s) {
  const d = s.emergency;
  $('#emergency').hidden = !d.on;
  if (!d.on) return;
  emNext = emBlast = 0;
  emButtons = $('#em-body').querySelectorAll('[data-em]');
  $('#em-body').hidden = false;
  const fold = $('[data-em="fold"]');
  fold.setAttribute('aria-expanded', 'true'); fold.textContent = 'Fold';
  $('#em-title').textContent = d.fire ? 'Fire detection' : 'Damage control';
  $('#em-fire').hidden = $('#em-zones').hidden = $('[data-em="patrol"]').hidden = !d.fire;
  $('#em-flood').hidden = $('#em-damage').hidden = d.fire;
  paintEmergency(s);
}

function emText(id, text) {
  const el = document.getElementById(`em-${id}`);
  if (el.textContent !== text) el.textContent = text;
}

function paintEmergency(s) {
  const d = s.emergency, a = d.at, f = d.flood, c = s.keel;
  // One blast at a time, on the audible clock even at fast time. Do not put a
  // general alarm into the log of manoeuvring signals to other vessels.
  if (d.alarmOn && !s.paused && !s.result && app.bamClock >= emNext) {
    const p = generalBlasts[emBlast];
    if (soundOn() && !navigator.webdriver) app.fogSound.play({ own: true, bells: true, pattern: p.kind, hz: whistleHz(c.L) });
    emBlast = (emBlast + 1) % generalBlasts.length;
    emNext = app.bamClock + p.len + (emBlast ? 1 : 2);
  }
  emText('state', !a.start ? '' : `${d.fire ? 'FIRE' : 'FLOODING'} · ${a.ack ? 'ACK' : 'ALARM'}`);
  if ($('#em-body').hidden) return;
  for (const b of emButtons) {
    const id = b.dataset.em;
    const disabled = id === 'stop' ? !d.alarmOn : id === 'radio' ? false : !d.ready(id);
    if (b.disabled !== disabled) b.disabled = disabled;
    b.classList.toggle('done', id !== 'alarm' && !!a[id]);
  }
  $('[data-em="alarm"]').hidden = d.alarmOn;
  $('[data-em="stop"]').hidden = $('#em-signal').hidden = !d.alarmOn;
  emText('report', d.report === d.patrol ? '' : d.report);
  emText('parties', d.tally);
  const tx = d.dsc.distress;
  emText('radio', tx ? tx.cancelledAt != null ? 'Alert cancelled' : tx.maydayAt != null ? 'Distress · MAYDAY sent' : 'Distress sent · follow on 16'
    : a.distress ? 'Immediate assistance required' : d.dsc.tx.some((m) => m.category === 'urgency' && m.to === 'all') ? 'Urgency call sent' : a.assessed ? 'Contained · advise shipping' : 'Assess the danger before calling');
  if (d.fire) {
    emText('detector', a.start ? 'FIRE' : '—');
    emText('loop', a.start ? 'OPEN' : '—');
    emText('reply', d.patrol || (a.patrol ? 'Patrol checking from outside…' : ''));
    emText('lock', a.release ? 'CO₂ discharged · No entry' : d.warning ? `CO₂ warning · ${d.warning} s remaining` : a.arm ? 'Master: release CO₂.'
      : d.ready('arm') ? 'Master: prepare to release CO₂.' : `CO₂ locked · ${a.count ? 'All clear' : 'Check count'} · ${d.sealed ? 'Sealed' : 'Not sealed'} · ${a.isolate ? 'Oil isolated' : 'Oil open'}`);
  } else {
    emText('reply', d.sounding || (a.sound ? 'Waiting for soundings…' : ''));
    emText('hole', a.start ? `Hole ${f.hole.toPrecision(3)} m²` : 'Intact');
    emText('flow', `${(a.start ? f.rate : 0).toFixed(2)} m³/s`);
    emText('water', `${f.tonnes.toFixed(1)} t`);
    emText('drafts', `${c.fwd.toFixed(2)} / ${c.aft.toFixed(2)} m`);
    emText('trim', `${Math.abs(c.trim).toFixed(2)} ${c.trim < 0 ? 'F' : 'A'}`);
    emText('ukc', s.ukc ? `${s.ukc.net.toFixed(1)} m` : '—');
    emText('list', `${f.list.toFixed(2)}°${f.list ? ' STBD' : ''}`);
    emText('gm', `${c.gmFluid.toFixed(2)} m`); emText('fsc', `${c.fsc.toFixed(3)} m`);
    emText('wt', `Watertight doors · ${a.close ? 'All shut' : 'Open'}${a.patched ? ' · Patch holding' : a.patch ? ' · Patching' : ''}`);
    emText('ballast', `${f.shifted.toFixed(1)} of ${f.reserve.toFixed(1)} t shifted${d.moving ? ' · Running' : ''}`);
  }
}

/* ── Celestial navigation (js/celestial-drill.js): the sextant's telescope and the panel ─────────────── */

/** The sextant's telescope field (°, vertical): a 4×40 scope's. */
const SEXTANT_FOV = 7;
/**
 * The sextant up: what she looks at, its azimuth (each second), and what the telescope last drew (the
 * image's place is set again only when it moves half a pixel: no style strings every frame).
 */
const sx = { up: false, zn: null, img: null, at: -Infinity, y: NaN, kind: '', d: 0, fov: 0, rd: NaN, semi: 0 };
const celPos = (s, e = s.own.e, n = s.own.n) => { const [lat, lon] = s.projection.toLatLon(e, n); return { lat, lon }; };
/** Her DR: the ECDIS's position with the GNSS lost (js/faults.js). */
const celDr = (s) => { const f = s.faults?.fix; return f ? celPos(s, f[0], f[1]) : celPos(s); };

/** The celestial navigation panel at a run's start. */
function startCelestial(s) {
  const c = s.celestial, on = !!c?.on;
  $('#celestial').hidden = !on;
  sextantUp(false);
  if (!on) return;
  $('#cel-body').hidden = false;
  const fold = $('#celestial [data-cel="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#cel-sights').replaceChildren();
  $('#cel-fix').textContent = '';
  $('#celestial [data-cel="noon"]').hidden = c.mode !== 'sun';
  $('#celestial [data-cel="polaris"]').hidden = !c.polarisUp;
  $('#celestial [data-cel="identify"]').hidden = !c.unknown;
  $('#cel-pick').dataset.at = '';
  $('#cel-limb').value = 'lower';
  c.aim('Horizon');
  paintCelestial(s);
}

/** The pick list: the horizon, then the bodies up from her DR (altitude to the degree, azimuth), brightest first. */
function celestialPick(s) {
  const c = s.celestial, sel = $('#cel-pick');
  if (sel.dataset.at !== '' && (s.time - Number(sel.dataset.at) < 30 || document.activeElement === sel)) return;
  sel.dataset.at = String(s.time);
  const dr = celDr(s), keep = sel.value;
  const opts = [['Horizon', 'Horizon: the index error'], ...c.bodies(s.time, dr.lat, dr.lon).map((b) => [b.body, `${b.body} · ${Math.round(b.hc)}° · ${pad3(Math.round(b.zn))}°`])];
  sel.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  sel.value = opts.some(([v]) => v === keep) ? keep : 'Horizon';
  if (c.body !== sel.value) { c.aim(sel.value); if (sx.up) sextantUp(true); }
}

/** The chronometer, the DR, the reading, the sights worked and the fix. */
function paintCelestial(s) {
  const c = s.celestial;
  if (!c?.on || $('#celestial').hidden) return;
  celestialPick(s);
  const set = (id, t) => { const el = $(id); if (el.textContent !== t) el.textContent = t; };
  set('#cel-utc', `${hms(c.utc0 + s.time)} UTC`);
  const dr = celDr(s);
  set('#cel-dr', `DR ${latLonText(dr)} · height of eye ${c.eyeM} m (dip ${c.dip().toFixed(1)}′) · index error ${c.ieFound === null ? 'not found' : ieWords(c.ieFound)}`);
  set('#cel-reading', dm(c.reading / 60));
  const limb = $('#cel-limb'), disc = !!c.target && hasLimb(c.target);
  if (limb.hidden !== !disc) limb.hidden = !disc;
  // No 3D window: the horizon glass told in words, to the half minute.
  const glass = $('#cel-glass'), no3d = !app.view3d || app.view3d.failed;
  if (glass.hidden === no3d) glass.hidden = !no3d;
  if (no3d) {
    const p = celPos(s), im = c.image(s.time, p.lat, p.lon), r = Math.round(Math.abs(im ?? 0) * 2) / 2;
    const what = c.body === 'Horizon' ? 'The reflected horizon' : c.body === 'Sun' || c.body === 'Moon' ? `The ${c.body.toLowerCase()}'s ${c.limb} limb` : c.body;
    set('#cel-glass', im === null ? `${c.body} is not up.` : r === 0 ? `${what} on the horizon.` : `${what} ${r.toFixed(1)}′ ${im > 0 ? 'above' : 'below'} the horizon.`);
  }
  const list = $('#cel-sights');
  for (let i = list.childElementCount; i < c.sights.length; i++) {
    const g = c.sights[i], w = c.work(g), li = document.createElement('li');
    const limb = g.limb === 'centre' ? '' : g.limb === 'upper' ? ' UL' : ' LL';
    li.textContent = `${hms(g.utcS)} ${c.label(g)}${limb} Hs ${dm(g.hs)} → Ho ${dm(w.ho)}, Hc ${dm(w.hc)}, Zn ${pad3(Math.round(w.zn))}°: ${Math.abs(w.intercept).toFixed(1)}′ ${w.intercept >= 0 ? 'towards' : 'away'}`;
    list.append(li);
  }
}

/** The sextant up (looking at what the pick list has, the arc set to its altitude from the DR), or down. */
function sextantUp(on) {
  const s = app.session, c = s?.celestial, v3 = app.view3d;
  on = !!on && !!c?.on && !!v3 && !v3.failed;
  if (on) {
    const body = $('#cel-pick').value || 'Horizon';
    c.aim(body);
    c.limb = $('#cel-limb').value === 'upper' ? 'upper' : 'lower';
    const dr = celDr(s), hdg = s.sensors().hdg;
    sx.zn = null; sx.at = -Infinity; sx.kind = ''; sx.y = NaN; sx.rd = NaN;
    if (body === 'Horizon') { c.setReading(0); look({ fov: SEXTANT_FOV, pitch: 0 }); }
    else {
      const b = c.bodies(s.time, dr.lat, dr.lon).find((x) => x.body === body);
      if (b) { c.setReading(Math.round(b.hc) * 60); look({ fov: SEXTANT_FOV, pitch: 0, yaw: b.zn - hdg }); }
    }
  } else if (sx.up && v3 && !v3.failed && binoculars()) look({ fov: 48 });
  sx.up = on;
  $('#celestial [data-cel="up"]').setAttribute('aria-pressed', String(on));
  readout('sextant').hidden = !on;
  if (s) paintCelestial(s);
}

/** Each frame with the sextant up: the telescope kept on the body's bearing and its image on the horizon glass. */
function paintSextant(s) {
  if (!sx.up) return;
  const c = s.celestial, v3 = app.view3d;
  // Off the narrow field (zoomed out, the console, another look): the sextant comes down.
  if (!c?.on || !v3 || v3.failed || v3.look.fov > 20 || v3.look.pitch < -10) { sextantUp(false); return; }
  const now = performance.now();
  if (now - sx.at > 250) {
    sx.at = now;
    const p = celPos(s);
    sx.img = c.image(s.time, p.lat, p.lon);
    if (c.body !== 'Horizon') {
      sx.zn = altAz(c.target, c.msAt(s.time), p.lat, p.lon).zn;
      const yaw = norm360(sx.zn - s.sensors().hdg + 180) - 180;
      if (Math.abs(yaw - v3.look.yaw) > 0.05) look({ yaw });
    }
  }
  const el = readout('sx-image'), hz = v3.horizonY, k = v3.pxPerDeg / 60;
  const kind = c.body === 'Horizon' ? 'horizon' : c.body === 'Sun' ? 'sun' : c.body === 'Moon' ? 'moon' : 'star';
  const disc = kind === 'sun' || kind === 'moon';
  // (The camera's field follows the look at the next render: sized again when its scale has come.)
  if (kind !== sx.kind || Math.abs(k - sx.fov) > 0.01) {
    sx.kind = kind; sx.fov = k;
    el.dataset.kind = kind;
    const p = celPos(s);
    sx.semi = c.semiAt(s.time, p.lat, p.lon);
    sx.d = disc ? Math.max(6, Math.round(2 * sx.semi * k)) : 6;
    if (kind !== 'horizon') { el.style.width = el.style.height = `${sx.d}px`; el.style.margin = `${-sx.d / 2}px 0 0 ${-sx.d / 2}px`; }
    else el.style.width = el.style.height = el.style.margin = '';
    const r = readout('sx-body'), t = c.body === 'Horizon' ? 'Horizon: index error' : `${c.body}${disc ? (c.limb === 'upper' ? ' · upper limb' : ' · lower limb') : ''}`;
    if (r.textContent !== t) r.textContent = t;
  }
  // The image's middle: the limb (or the star, or the reflected horizon) `img` minutes over the horizon.
  const off = sx.img === null ? -1e4 : sx.img + (disc ? (c.limb === 'upper' ? -sx.semi : sx.semi) : 0);
  const y = hz === null ? -1e4 : hz - off * k;
  if (!(Math.abs(y - sx.y) < 0.5)) { sx.y = y; el.style.transform = `translateY(${y.toFixed(1)}px)`; }
  if (c.reading !== sx.rd) { sx.rd = c.reading; readout('sx-reading').textContent = dm(c.reading / 60); }
}

/* ── Coastal navigation (js/coastal.js): the panel ──────────────────────────────────────────────────── */

/** The panel's state: the fix worked and not yet plotted, and what its lists were last made from. */
const cst = { fix: null, eyeAt: -Infinity, askId: -1, listKey: '' };
/** Her DR in metres: the ECDIS's position with the GNSS lost (js/faults.js). */
const coastalDr = (s) => { const f = s.faults?.fix; return f ? { e: f[0], n: f[1] } : { e: s.own.e, n: s.own.n }; };
/** A charted object as the pick lists name it: its name, and its light's character when it has both. */
const coastalLabel = (o) => (o.chart && o.label !== `${o.chart} light` ? `${o.label} · ${o.chart}` : o.label);

/** The coastal navigation panel at a run's start. */
function startCoastal(s) {
  const c = s.coastal, on = !!c?.on;
  $('#coastal').hidden = !on;
  cst.fix = null; cst.eyeAt = -Infinity; cst.askId = -1; cst.listKey = '';
  if (!on) return;
  $('#cst-body').hidden = false;
  const fold = $('#coastal [data-coastal="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#cst-list').replaceChildren();
  $('#cst-fix').textContent = '';
  paintCoastal(s, true);
}

/** A bearing (°) or range (nm), or both (`kind` 'both': a, b), taken now: into the list, to be named. */
function coastalTake(kind, how, a, b) {
  const s = app.session, c = s?.coastal;
  if (!c?.on || s.result) return;
  const dr = coastalDr(s);
  const x = kind === 'both' ? c.takeBoth(a, b, how, s.time, s.own, dr, s.own.heading)?.[0] : c.take(kind, how, a, s.time, s.own, dr, s.own.heading);
  if (!x) return;
  status(`${c.words(x)}: name the object in the coastal navigation panel`);
  paintCoastal(s, true);
}

/** The fix worked, in words (not how far off it is: that is for the debrief). */
function coastalFixWords(s, f) {
  const c = s.coastal, G = COASTAL_GUIDE;
  const cut = f.cut < G.cutMin ? ` A poor cut (under ${G.cutMin}°): take objects farther apart in bearing.` : '';
  return `Fix ${latLonText(celPos(s, f.e, f.n))} at ${c.clock(f.at)}: ${f.lines.length} lines${f.running ? ', a running fix' : ''}, cut ${f.cut}°${f.hat !== null ? `, cocked hat ${f.hat.toFixed(2)} nm` : ''}.${f.special ? ` ${specialWords(f.special)}.` : ''}${cut} Plot it on the ECDIS.`;
}

/** The DR, the objects in sight (no 3D window), the line to name, the lines taken: a few times a second. */
function paintCoastal(s, force = false) {
  const c = s.coastal;
  if (!c?.on || $('#coastal').hidden) return;
  const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const dr = coastalDr(s), last = c.fixes.at(-1);
  put($('#cst-clock'), c.clock(s.time));
  const since = Math.floor((s.time - (last?.at ?? 0)) / 60);
  put($('#cst-dr'), `DR ${latLonText(celPos(s, dr.e, dr.n))} · ${last ? `last fix ${since} min ago` : `no fix for ${since} min`}`);
  // No 3D window: the charted objects in sight by eye, by name, every few seconds (not while the list is open).
  const no3d = idNo3d(), row = $('#cst-eye-row'), eye = $('#cst-eye');
  if (row.hidden === no3d) row.hidden = !no3d;
  if (no3d && (force || s.time - cst.eyeAt >= 3) && document.activeElement !== eye) {
    cst.eyeAt = s.time;
    const keep = eye.value, seen = c.inSight(s.own.e, s.own.n, { visNm: s.vis?.nm ?? 10 });
    eye.innerHTML = seen.length ? seen.map((v) => `<option value="${v.obj.id}">${esc(coastalLabel(v.obj))}</option>`).join('') : '<option value="">No charted object in sight</option>';
    if (seen.some((v) => String(v.obj.id) === keep)) eye.value = keep;
  }
  // The last line taken and not named: which charted object was it?
  const x = c.unnamed, ask = $('#cst-ask');
  if (ask.hidden !== !x) ask.hidden = !x;
  if (x && x.id !== cst.askId) {
    cst.askId = x.id;
    put($('#cst-of'), `${c.words(x)}: which charted object?`);
    const cand = c.candidates(x, dr);
    $('#cst-obj').innerHTML = `<option value="">Which object?</option>${cand.map((o) => `<option value="${o.id}">${esc(coastalLabel(o))}</option>`).join('')}`;
  } else if (!x) cst.askId = -1;
  // The lines taken (a bearing and range of one object as one), ticked for the next fix.
  let key = '';
  for (const y of c.obs) key += `${y.obj}${y.use ? '+' : '-'}${y.dropped ? 'x' : ''},`;
  if (key !== cst.listKey) {
    cst.listKey = key;
    const list = $('#cst-list');
    list.replaceChildren(...c.obs.filter((y) => !y.dropped && y.obj !== null && !(y.kind === 'range' && y.pair !== null)).map((y) => {
      const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input');
      box.type = 'checkbox'; box.dataset.obs = String(y.id); box.checked = y.use;
      label.append(box, ` ${c.words(y)}`);
      li.append(label);
      li.dataset.used = String(!y.use);
      return li;
    }));
  }
}

/** The wheelhouse poster (js/poster-view.js) for her ship; the run pauses while it is open, as for her condition. */
async function openPoster() {
  if (!app.session) return;
  pause(true);
  const { showPoster } = await import('./poster-view.js');
  if (app.session) showPoster(app.session);
}

/* ── 3D window ────────────────────────────────────────────────────────── */

/** A module that did not come, as the browsers say it (as js/loader.js NOT_FETCHED): not one that failed to run. */
const NOT_FETCHED = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

/**
 * A module of the 3D window did not come (a dropped connection, a busy server: seen on CI as status 0). It
 * stays failed in this page's module map: an import under a new URL asks for view3d.js again, not for the
 * module of its that failed. Only a reload asks for it again. As the boot does (js/loader.js refetched, the
 * same once a minute in this tab), and only while nobody is at the controls and no exercise over netplay is
 * open. Returns true when the page is reloading.
 */
function refetch3d(err, why) {
  if (!(err instanceof TypeError) || !NOT_FETCHED.test(String(err.message))) return false;
  if (document.documentElement.dataset.used || app.net) return false;
  try {
    const key = 'bridge3d.boot.refetched', last = Number(sessionStorage.getItem(key)) || 0;
    if (Date.now() - last < 60000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  console.warn('[3d] a module of the 3D window did not come: reloading.', why);
  location.reload();
  return true;
}

async function init3d() {
  const host = $('#view3d');
  const { createView3d } = await import('./view3d.js').catch((err) => {
    // Which modules did not come, and how: status 0 is no response at all; "sw" one the service worker
    // handled; [sw] a page under the service worker.
    const failed = performance.getEntriesByType('resource')
      .filter((r) => /\.m?js(\?|$)/.test(r.name) && (r.responseStatus ?? 200) !== 200)
      .map((r) => `${new URL(r.name).pathname} ${r.responseStatus}${r.workerStart > 0 ? ' sw' : ''}`);
    const why = `${err.message}${failed.length ? ` (not loaded: ${failed.join(', ')})` : ' (every module listed came)'}${navigator.serviceWorker?.controller ? ' [sw]' : ''}`;
    if (refetch3d(err, why)) return new Promise(() => {});
    throw new Error(why, { cause: err });
  });
  app.view3d = await createView3d({ host, entries: app.entries, lite: app.lite, models: app.modelSet });
  app.view3d.setMotion?.(app.steady ? STEADY_MOTION : 1);
  app.view3d.setConsoleFeed(consoleFeed);
  if (app.view3d.failed) { $('#window-note').hidden = false; return; }
  if (app.session) { app.view3d.setSession(app.session); app.view3d.setDaylight(document.documentElement.dataset.daylight); }
  app.view3d.setVisible(app.layout === 'bridge' || app.layout === 'window');
  // Drag to look round, wheel to zoom. In the FPS view the mouse looks round (pointer lock), and a click
  // on a console's display uses it.
  let drag = null;
  host.addEventListener('pointerdown', (ev) => {
    if (fpsOn() && ev.button === 0) {
      const locked = fpsLocked(), which = locked ? fps.aim : app.view3d.displayAt(ev.offsetX, ev.offsetY);
      // The telegraph: its top half pulls ahead, its bottom half astern; the look stays.
      if (which === 'telegraph') {
        const r = app.view3d.displayRect('telegraph'), y = locked ? host.clientHeight / 2 : ev.offsetY;
        pullTelegraph(y < r.y + r.h / 2 ? 1 : -1);
        return;
      }
      if (which) { if (locked) document.exitPointerLock?.(); focusConsole(which, locked); return; }
      // A mouse is locked to the look; a finger drags it as before.
      if (!fpsLocked() && ev.pointerType === 'mouse') lockPointer(host);
    }
    if (fpsLocked()) return;
    drag = { x: ev.clientX, y: ev.clientY, ...app.view3d.look };
    // (Refused while a lock asked for is pending: the drag goes on without it.)
    try { host.setPointerCapture(ev.pointerId); } catch { /* the lock's */ }
  });
  host.addEventListener('pointermove', (ev) => {
    if (fpsLocked()) {
      const k = FPS_LOOK * app.view3d.look.fov / host.clientHeight, l = app.view3d.look;
      look({ yaw: l.yaw + ev.movementX * k, pitch: l.pitch - ev.movementY * k });
      return;
    }
    fps.mx = ev.offsetX; fps.my = ev.offsetY;
    if (!drag) return;
    const k = app.view3d.look.fov / host.clientHeight;
    look({ yaw: drag.yaw - (ev.clientX - drag.x) * k, pitch: drag.pitch + (ev.clientY - drag.y) * k });
  });
  host.addEventListener('pointerup', () => { drag = null; });
  // The handle let go anywhere (a locked mouse's button comes up on the window's view, a finger's maybe elsewhere).
  document.addEventListener('pointerup', releaseTelegraph);
  document.addEventListener('pointercancel', releaseTelegraph);
  host.addEventListener('pointerleave', () => { fps.mx = -1; });
  $('#fps-back').addEventListener('click', () => unfocusConsole({ relock: true }));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && fps.focus && !document.querySelector('dialog[open]')) { ev.preventDefault(); unfocusConsole({ relock: true }); }
  });
  window.addEventListener('resize', () => { if (fps.focus) placeFocus(); });
  host.addEventListener('wheel', (ev) => { ev.preventDefault(); look({ fov: app.view3d.look.fov * (ev.deltaY > 0 ? 1.1 : 1 / 1.1) }); }, { passive: false });
  $('#look-bar').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-look]');
    if (!b) return;
    const v = b.dataset.look;
    if (v === 'console' || v === '0') app.view3d?.setWing?.(0);
    if (v === 'poster') openPoster();
    else if (v === 'bino') toggleBinoculars();
    // Down at the console: the ECDIS to port, the radar to starboard; or close up on one of them.
    else if (v === 'console') look({ yaw: 0, pitch: CONSOLE_PITCH, fov: 48 });
    else if (v === 'ecdis' || v === 'radar') app.view3d.closeUp?.(v);
    // Off the console or a close-up, the normal field again; through the binoculars, still them.
    else look({ yaw: Number(v), pitch: -1.5, ...(app.view3d.look.pitch <= -10 ? { fov: 48 } : {}) });
  });
}

/**
 * What the 3D console's displays show (js/console-displays.js): the ECDIS chart and the radar PPI as their
 * stations last drew them, and the readouts beside them.
 */
function consoleFeed() {
  const s = app.session;
  if (!s || !app.radar || !app.ecdis) return null;
  const sen = s.sensors(), r = app.radar.state, range = RADAR_RANGES[r.range];
  let tracks = 0;
  for (const t of app.shownTargets ?? []) if (t.kind === 'tt' || t.tt != null) tracks++;
  // The route monitor's last reading (js/route.js), as the station's route box shows it.
  const i = app.ecdis.state.plan.info;
  return {
    ecdis: app.ecdisCanvas ??= $('#ecdis-panel canvas'), radar: app.radarCanvas ??= $('#radar-canvas'),
    hdg: sen.hdg, cog: sen.cog, sog: sen.sog, stw: sen.stw, depth: sen.depth,
    // The overhead repeaters and the console's gyro and telegraph (js/bridge-gauges.js).
    rot: sen.rot, rotFs: rotScale(s.own.spec?.L), rudder: sen.rudder, helm: sen.helm, rudderMax: RUDDER_MAX, ukc: sen.ukc,
    windFrom: sen.windFrom, windKn: sen.windKn, steerMode: sen.steerMode, setHeading: sen.setHeading,
    telegraph: sen.telegraph, engine: sen.engine, pending: app.tgPending ?? null,
    range: String(range.nm), rings: String(range.rings), mode: r.standby ? 'STBY' : r.presentation, tracks,
    route: i ? { no: i.wp, of: i.wpCount, name: i.wpName, dist: i.dist, ttg: i.wpTtg, xtd: i.xtd, limit: i.xtdLimit, cts: i.course, next: i.nextCourse, end: i.finished } : null
  };
}

/* ── Radar station ────────────────────────────────────────────────────── */

function bindRadar() {
  const canvas = $('#radar-canvas');
  const r = app.radar;
  const panel = $('#radar-panel');
  // The target box keeps above the toolbar: how far the toolbar's top is from the panel's foot.
  const ctl = panel.querySelector('.radar-ctl');
  new ResizeObserver(() => {
    const h = Math.round(panel.getBoundingClientRect().bottom - ctl.getBoundingClientRect().top);
    if (h > 0) panel.style.setProperty('--radar-ctl-h', `${h}px`);
  }).observe(ctl);
  panel.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-radar]');
    if (!b) return;
    const s = r.state;
    switch (b.dataset.radar) {
      case 'in': r.setRange(s.range - 1); break;
      case 'out': r.setRange(s.range + 1); break;
      case 'pres': r.setPresentation(PRESENTATIONS[(PRESENTATIONS.indexOf(s.presentation) + 1) % PRESENTATIONS.length], app.session?.own); break;
      case 'ebl': s.ebl.on = !s.ebl.on; break;
      case 'ack': acknowledge(null, { at: 'radar' }); break;
      case 'vrm': s.vrm.on = !s.vrm.on; break;
      case 'stby': s.standby = !s.standby; if (s.standby) s.acq = false; if (app.session) app.session.radarTx = !s.standby; r.clear(); break;
      case 'acq': s.acq = !s.acq; if (s.acq) { s.pi.set = false; s.az.set = 0; } break;
      case 'auto': if (app.session) app.session.tt.auto = !app.session.tt.auto; break;
      case 'cancel': cancelTrack(ev.shiftKey); break;
      case 'vector': s.vector = s.vector === 'T' ? 'R' : 'T'; break;
      // Trails off, or true for relative: the picture starts afresh (paused too), as for a new range.
      case 'trails': s.trails = TRAIL_GUIDE.minutes[(TRAIL_GUIDE.minutes.indexOf(s.trails) + 1) % TRAIL_GUIDE.minutes.length]; if (!s.trails) r.clear(); break;
      case 'trailmode': s.trailMode = s.trailMode === 'T' ? 'R' : 'T'; r.clear(); break;
      // Parallel index lines: switched on, a first line lies along the present leg (or her heading).
      case 'pi': {
        s.pi.on = !s.pi.on;
        if (!s.pi.on) s.pi.set = false;
        else if (!s.pi.lines.some((l) => l.on)) Object.assign(s.pi.lines[s.pi.sel], { on: true, bearing: piLegBearing(false), offset: 0, mark: null });
        break;
      }
      case 'pisel': s.pi.sel = (s.pi.sel + 1) % PI_LINES; break;
      case 'pileg': Object.assign(s.pi.lines[s.pi.sel], { on: true, bearing: piLegBearing(ev.shiftKey), mark: null }); break;
      case 'piset': s.pi.set = !s.pi.set; if (s.pi.set) { s.acq = false; s.az.set = 0; } break;
      // Parallel indexing (js/pindex.js): the passage plan's lines, leg by leg.
      case 'piplan': piPlanToggle(); break;
      // Acquisition zones: the panel, the zone, SET (two clicks on the PPI) and CLR.
      case 'az': s.az.on = !s.az.on; s.az.set = 0; break;
      case 'azsel': s.az.sel = (s.az.sel + 1) % ZONES; s.az.set = 0; break;
      case 'azset': s.az.set = s.az.set ? 0 : 1; s.az.first = null; if (s.az.set) { s.acq = false; s.pi.set = false; } break;
      case 'azclr': app.session?.tt.setZone(s.az.sel, { on: false }); s.az.set = 0; break;
      case 'piclr': Object.assign(s.pi.lines[s.pi.sel], { on: false, bearing: 0, offset: 0, mark: null }); s.pi.set = false; break;
      case 'trial': {
        // Opening a trial starts from the present course and speed over the ground.
        s.trial.on = !s.trial.on;
        if (s.trial.on && app.session) {
          const sen = app.session.sensors();
          Object.assign(s.trial, { course: Math.round(sen.cog) % 360, speed: Math.round(sen.sog * 2) / 2 });
          panel.querySelector('[name="trialCourse"]').value = String(s.trial.course);
          panel.querySelector('[name="trialSpeed"]').value = String(s.trial.speed);
        }
        break;
      }
    }
    syncRadarButtons();
  });
  // A trial value as the trial uses it: the course whole degrees, 0–359; speed and delay in their
  // ranges, in the fields' 0.5 steps. The field shows that value once the entry is done.
  for (const [name, key, lo, hi, stepBy] of [['trialCourse', 'course', 0, 359, 1], ['trialSpeed', 'speed', 0, 30, 0.5], ['trialDelay', 'delayMin', 0, 10, 0.5]]) {
    const input = panel.querySelector(`[name="${name}"]`);
    const valueOf = (raw) => {
      if (raw.trim() === '' || !Number.isFinite(Number(raw))) return null;
      const v = Math.round(Number(raw) / stepBy) * stepBy;
      return key === 'course' ? Math.round(norm360(v)) % 360 : Math.max(lo, Math.min(hi, v));
    };
    input.addEventListener('input', () => {
      const v = valueOf(input.value);
      if (v !== null) r.state.trial[key] = v;
    });
    input.addEventListener('change', () => { input.value = String(valueOf(input.value) ?? r.state.trial[key]); });
  }
  // The selected parallel index line's bearing (0.1°) and offset (NM, + starboard): typing one shows the line.
  for (const [name, key] of [['piBearing', 'bearing'], ['piOffset', 'offset']]) {
    const input = panel.querySelector(`[name="${name}"]`);
    const valueOf = (raw) => {
      if (raw.trim() === '' || !Number.isFinite(Number(raw))) return null;
      return key === 'bearing' ? Math.round(norm360(Number(raw)) * 10) / 10 % 360 : Math.max(-24, Math.min(24, Number(raw))) * NM;
    };
    input.addEventListener('input', () => {
      const v = valueOf(input.value);
      if (v !== null) Object.assign(r.state.pi.lines[r.state.pi.sel], { on: true, [key]: v }, key === 'bearing' ? { mark: null } : null);
    });
    input.addEventListener('change', () => syncRadarButtons());
  }
  for (const name of ['gain', 'sea', 'rain']) {
    const input = panel.querySelector(`[name="${name}"]`);
    input.value = String(Math.round(r.state[name] * 100));
    input.addEventListener('input', () => { r.state[name] = Number(input.value) / 100; });
  }
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const s = r.state, dir = Math.sign(ev.deltaY);
    if (ev.shiftKey) { s.vrm.on = true; s.vrm.range = Math.max(20, s.vrm.range * (dir > 0 ? 1.05 : 1 / 1.05)); }
    else if (ev.altKey) { s.ebl.on = true; s.ebl.bearing = norm360(s.ebl.bearing + dir * 0.5); }
    else r.setRange(s.range + dir);
    syncRadarButtons();
  }, { passive: false });
  canvas.addEventListener('pointermove', (ev) => {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    const m = app.session && r.measure(x, y, app.session.own);
    r.state.cursor = m ? [x, y] : null;
    paintRadarCursor(m);
  });
  // Off the picture (onto the target box, say) the cursor has no position.
  canvas.addEventListener('pointerleave', () => {
    r.state.cursor = null;
    paintRadarCursor(null);
  });
  // The PPI drops its own readouts while the data column beside it shows (wide layouts).
  // (The own-ship box, not the column: in compact layouts the column only carries the target data.)
  const ownBox = panel.querySelector('.radar-own');
  new ResizeObserver(() => { r.state.dataColumn = ownBox.offsetWidth > 0; }).observe(ownBox);
  // HL OFF: the heading line is hidden only while the button is held.
  const hl = panel.querySelector('[data-radar="hl"]');
  const hlOff = (on) => { r.state.hlOff = on; hl.setAttribute('aria-pressed', String(on)); };
  // The primary button of one pointer holds it; that pointer's release (anywhere) lets it go.
  let hlPointer = null;
  hl.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || hlPointer !== null) return;
    hlPointer = ev.pointerId;
    hlOff(true);
    try { hl.setPointerCapture(ev.pointerId); } catch { /* a pointer the page does not track */ }
  });
  const hlLetGo = (ev) => { if (ev.pointerId !== hlPointer) return; hlPointer = null; hlOff(false); };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) hl.addEventListener(t, hlLetGo);
  // Space or Enter hold it only when the keyboard reached the button: on one the mouse focused
  // they keep their bridge meaning (Space pauses), as on every other button.
  hl.addEventListener('keydown', (ev) => {
    if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat && !byPointer) hlOff(true);
  });
  hl.addEventListener('keyup', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && hlPointer === null) hlOff(false); });
  hl.addEventListener('blur', () => { hlPointer = null; hlOff(false); });
  canvas.addEventListener('click', (ev) => {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    const s = app.session;
    const m = s && r.measure(x, y, s.own);
    if (!m) return;
    // Armed ACQ: acquire the echo nearest the click (within about 12 px or the guide's pick radius).
    if (r.state.acq) {
      const e = s.own.e + Math.sin(m.bearing * Math.PI / 180) * m.range, n = s.own.n + Math.cos(m.bearing * Math.PI / 180) * m.range;
      const [x0, y0] = r.screenOf(s.own.e, s.own.n, s.own), [x1, y1] = r.screenOf(s.own.e + 1000, s.own.n, s.own);
      const mPerPx = 1000 / Math.max(1e-6, Math.hypot(x1 - x0, y1 - y0));
      const res = s.acquire(e, n, Math.max(s.tt.guide.pickM, 12 * mPerPx));
      r.state.acq = false;
      if (res.track) app.selected = `tt${res.track.id}`;
      status(res.error ? `Acquire: ${res.error}` : `Acquired TT ${res.track.id}`, res.error ? 'error' : undefined);
      syncRadarButtons();
      return;
    }
    // Armed AZ SET: two corners, each a range and a bearing relative to her head; the zone runs clockwise
    // from the first to the second.
    if (r.state.az.set) {
      const az = r.state.az, corner = { range: m.range, bearing: m.bearing - s.own.heading };
      if (az.set === 1) {
        az.first = corner; az.set = 2;
        status(`AZ ${az.sel + 1}: now the second corner, clockwise`);
      } else {
        const res = zoneFrom(az.first, corner, s.tt.guide);
        az.set = 0; az.first = null;
        if (res.zone) s.tt.setZone(az.sel, res.zone);
        status(res.zone ? `AZ ${az.sel + 1}: ${zoneWords(res.zone)}` : `AZ ${az.sel + 1}: ${res.error}`, res.zone ? undefined : 'error');
      }
      syncRadarButtons();
      return;
    }
    // Armed PI SET: the selected parallel index line runs through the point, on its bearing.
    if (r.state.pi.set) {
      const l = r.state.pi.lines[r.state.pi.sel];
      const de = Math.sin(m.bearing * Math.PI / 180) * m.range, dn = Math.cos(m.bearing * Math.PI / 180) * m.range;
      Object.assign(l, { on: true, offset: piOffsetThrough(de, dn, l.bearing) });
      r.state.pi.set = false;
      status(`PI ${r.state.pi.sel + 1}: ${l.bearing.toFixed(1)}°T, ${Math.abs(l.offset / NM).toFixed(2)} NM ${l.offset >= 0 ? 'starboard' : 'port'}`);
      syncRadarButtons();
      return;
    }
    // A click on a target selects it; anywhere else sets EBL and VRM on the point.
    const tgt = pickTarget(app.radarTargets, (te, tn) => r.screenOf(te, tn, s.own), x, y, 12);
    if (tgt) { app.selected = app.selected === tgt.id ? null : tgt.id; return; }
    Object.assign(r.state.ebl, { on: true, bearing: m.bearing });
    Object.assign(r.state.vrm, { on: true, range: m.range });
    syncRadarButtons();
  });
  syncRadarButtons();
}

/** The compass error panel at a run's start. */
function startCompass(s) {
  const c = s.compass, on = !!c?.drill;
  $('#compass').hidden = !on;
  if (!on) return;
  $('#compass-body').hidden = false;
  const fold = $('#compass [data-compass="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#compass-err').value = '';
  $('#compass-corr').value = '0.0';
  // By the amplitude or Polaris: the standard compass's error too, and the body's bearing button named for it.
  const two = c.mode !== 'sun';
  $('#compass-mag-row').hidden = !two;
  $('#compass-mag').value = '';
  $('#compass-sky').hidden = c.mode !== 'amplitude';
  $('#compass-sky').textContent = '';
  const obs = $('#compass [data-compass="obs"]');
  obs.textContent = c.mode === 'polaris' ? "Polaris's bearing" : "Sun's bearing";
  obs.title = c.mode === 'amplitude' ? "Take the sun's bearing on the gyro repeater's azimuth circle and on the standard compass, its centre on the celestial horizon"
    : c.mode === 'polaris' ? "Take the Pole Star's bearing on the gyro repeater's azimuth circle and on the standard compass; its true azimuth comes as from the almanac"
      : "Take the sun's bearing on the gyro repeater's azimuth circle; its true azimuth comes as from the almanac or the ECDIS";
  paintCompass(s);
}

/** By the amplitude: the sun's lower limb over the sea horizon, as she sees it (a few times a second, text on change). */
function paintCompassSky(s) {
  const c = s.compass;
  if (c?.mode !== 'amplitude' || $('#compass').hidden) return;
  const [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n);
  const d = c.limbAbove(s.time, s.utc0, lat, lon);
  const t = d < -1 ? 'The sun is under the horizon.' : d < 0 ? "The sun's upper limb is showing over the horizon."
    : `The sun's lower limb ${(Math.round(d * 10) / 10).toFixed(1)} of a diameter above the horizon.`;
  const el = $('#compass-sky');
  if (el.textContent !== t) el.textContent = t;
}

/** The bearings taken, the book and the correction on the gyro. */
function paintCompass(s) {
  const c = s.compass;
  if (!c?.drill) return;
  const fill = (list, lines) => {
    for (let i = list.childElementCount; i < lines.length; i++) {
      const li = document.createElement('li');
      li.textContent = lines[i];
      list.append(li);
    }
  };
  fill($('#compass-obs'), c.obs.map(observationLine));
  fill($('#compass-book'), c.book.map((b) => (b.mag === undefined ? `Book: ${errorWords(b.error)} (sun ${b.obs.gyro.toFixed(1)}° by gyro, ${b.obs.az.toFixed(1)}° true)`
    : `Book: gyro ${errorWords(b.error)}, standard compass ${eastWest(b.mag)}: deviation ${eastWest(b.dev)} on ${pad3(b.obs.compassHead)}° C (${b.obs.body === 'Sun' ? 'sun' : 'Polaris'} ${b.obs.worked.toFixed(1)}° true)`)));
  $('#compass-now').textContent = `Gyro correction ${errorWords(c.corr)}.${c.mode === 'sun' ? '' : ` Variation ${eastWest(c.variation)}.`}`;
}

/** The sea trials panel at a run's start. */
function startTrials(s) {
  const d = s.trials, on = !!d?.drill;
  $('#trials').hidden = !on;
  if (!on) return;
  $('#trials-body').hidden = false;
  const fold = $('#trials [data-trials="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#trials-pick').value = 'turnStbd';
  const v = d.testSpeed / KN, LV = d.testSpeed > 0 ? d.L / d.testSpeed : 0;
  $('#trials-ship').textContent = `${s.shipLabel}: test speed ${v.toFixed(1)} kn (full ahead), L/V ${LV.toFixed(1)} s. Deep water, no wind or current. `
    + (d.imo ? `The IMO standards apply to her (MSC.137(76), ${IMO_STANDARDS.minL} m and over).` : `Under ${IMO_STANDARDS.minL} m the IMO standards do not apply: her figures are for reference.`);
  app.trialsPaint = { at: -Infinity, rev: -1, key: '' };
  paintTrials(s, true);
}

/**
 * The sea trials panel, once a second (`force`: now): what she is to do, the trial's track as a plot, and the
 * figures of the trial picked (the one running, or the last of it) against the standards and her poster.
 */
function paintTrials(s, force = false) {
  const d = s.trials, p = app.trialsPaint;
  if (!d?.drill || !p) return;
  const now = performance.now();
  if (!force && now - p.at < 1000) return;
  p.at = now;
  const say = trialsPrompt(d, s.own);
  $('#trials-say').textContent = say;
  $('#trials-say').toggleAttribute('data-now', /Execute now/.test(say));
  for (const b of $$('#trials [data-trials="pick"], #trials-pick')) b.disabled = !!d.run;
  $('#trials [data-trials="abandon"]').disabled = !d.run;
  if (d.run && $('#trials-pick').value !== d.run.id) $('#trials-pick').value = d.run.id;
  const id = $('#trials-pick').value, r = d.run?.id === id ? d.run : d.results[id] ?? null;
  $('#trials-plot').innerHTML = r ? trialsPlot(r.meter) : '';
  $('#trials-plot').hidden = !r;
  const done = Object.keys(TRIALS).filter((k) => d.results[k]);
  $('#trials-of').textContent = done.length ? `Run: ${done.map((k) => `${TRIALS[k].label.toLowerCase()} (${trialPassed(d, d.results[k]) ? 'passed' : 'not passed'})`).join(', ')}.` : '';
  // The table only when the trial shown has changed or finished.
  const key = `${id}:${d.rev}:${r === d.run ? Math.floor((r?.meter.t ?? 0) / 5) : 'k'}`;
  if (key === p.key) return;
  p.key = key;
  const body = $('#trials-table tbody');
  $('#trials-table').hidden = !r;
  if (!r) { body.innerHTML = ''; return; }
  const checks = trialChecks(d, r);
  const mark = (pass) => (pass === true ? ' data-pass="true"' : pass === false ? ' data-pass="false"' : '');
  body.innerHTML = `<tr class="trial"><th scope="row" colspan="4">${esc(TRIALS[r.id].label)}${r === d.run ? ' — running' : trialPassed(d, r) ? ' — passed' : ' — not passed'}</th></tr>`
    + checks.map((c) => `<tr><td>${esc(c.name)}</td><td${mark(c.pass)}>${esc(c.value)}</td><td>${esc(c.limit || '—')}</td><td>${esc(c.poster)}</td></tr>`).join('')
    + r.faults.map((f) => `<tr class="fault"><td colspan="4">${esc(f)}</td></tr>`).join('');
}

/**
 * A trial's track as SVG: a turning circle or a stop as she went (her first heading up, a grid of her
 * length); a zig-zag as her heading off the base course against time, with the angle's lines.
 */
function trialsPlot(m) {
  const W = 336, H = 150, pad = 12, n = m.points, P = m.plot;
  if (!n) return '';
  const zig = m.kind === 'zigzag';
  // x, y of point i in the plot's units: across and along (m), or time (s) and heading (°).
  const xOf = (i) => (zig ? P[4 * i] : P[4 * i + 1]), yOf = (i) => (zig ? P[4 * i + 3] : P[4 * i + 2]);
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, xOf(i)); x1 = Math.max(x1, xOf(i)); y0 = Math.min(y0, yOf(i)); y1 = Math.max(y1, yOf(i)); }
  if (zig) { const a = Math.max(m.a * 1.6, Math.abs(y0), Math.abs(y1)); y0 = -a; y1 = a; x1 = Math.max(x1, 60); }
  else { x0 -= m.L / 2; x1 += m.L / 2; y0 -= m.L / 2; y1 += m.L / 2; }
  // A turn or a stop to one scale both ways; a zig-zag fills the box.
  const kx = (W - 2 * pad) / Math.max(1e-6, x1 - x0), ky = (H - 2 * pad) / Math.max(1e-6, y1 - y0);
  const sx = zig ? kx : Math.min(kx, ky), sy = zig ? ky : sx;
  const ox = zig ? pad : (W - (x1 - x0) * sx) / 2, oy = zig ? pad : (H - (y1 - y0) * sy) / 2;
  const X = (x) => (ox + (x - x0) * sx).toFixed(1), Y = (y) => (H - oy - (y - y0) * sy).toFixed(1);
  let grid = '', note = '';
  if (zig) {
    for (const h of [m.a, -m.a]) grid += `<line class="base" x1="${X(x0)}" y1="${Y(h)}" x2="${X(x1)}" y2="${Y(h)}"/>`;
    grid += `<line class="grid" x1="${X(x0)}" y1="${Y(0)}" x2="${X(x1)}" y2="${Y(0)}"/>`;
    for (const t of m.executes) grid += `<line class="grid" x1="${X(t)}" y1="${Y(y0)}" x2="${X(t)}" y2="${Y(y1)}"/>`;
    note = `heading off the base course, ±${m.a}° · ${Math.round(x1)} s`;
  } else {
    for (let x = Math.ceil(x0 / m.L) * m.L; x <= x1; x += m.L) grid += `<line class="grid" x1="${X(x)}" y1="${Y(y0)}" x2="${X(x)}" y2="${Y(y1)}"/>`;
    for (let y = Math.ceil(y0 / m.L) * m.L; y <= y1; y += m.L) grid += `<line class="grid" x1="${X(x0)}" y1="${Y(y)}" x2="${X(x1)}" y2="${Y(y)}"/>`;
    grid += `<line class="base" x1="${X(0)}" y1="${Y(0)}" x2="${X(0)}" y2="${Y(y1)}"/>`;
    note = `grid ${Math.round(m.L)} m (her length) · first heading up`;
  }
  let pts = '';
  for (let i = 0; i < n; i++) pts += `${X(xOf(i))},${Y(yOf(i))} `;
  const last = n - 1;
  return `${grid}<polyline class="track" points="${pts}"/><circle class="start" cx="${X(xOf(0))}" cy="${Y(yOf(0))}" r="2.5"/>`
    + `<circle class="ship" cx="${X(xOf(last))}" cy="${Y(yOf(last))}" r="3"/><text x="${W - 6}" y="${H - 5}" text-anchor="end">${esc(note)}</text>`;
}

/** The emergency steering panel at a run's start. */
function startEmsteer(s) {
  const on = !!s.emsteer?.drill;
  $('#emsteer').hidden = !on;
  if (!on) return;
  $('#emsteer-body').hidden = false;
  const fold = $('#emsteer [data-emsteer="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#emsteer-phone').replaceChildren();
  $('#emsteer-order').value = 'mid';
  $('#emsteer-course').value = '';
  $('#emsteer-course').hidden = true;
  paintEmsteer(s);
}

/** The steering gear room's mimic, what is left to do, and the telephone: a few times a second, writing only what changed. */
function paintEmsteer(s) {
  const e = s.emsteer;
  if (!e?.drill || $('#emsteer').hidden) return;
  const put = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const rudder = s.own.rudder ?? 0, a = Math.round(rudder);
  $('#es-needle').style.setProperty('--a', (rudder * 2).toFixed(1));
  put($('#es-rudder'), `${Math.abs(a)}° ${a > 0 ? 'S' : a < 0 ? 'P' : 'MID'}`);
  put($('#es-gyro'), `${norm360(s.own.heading + (s.own.gyroErr ?? 0)).toFixed(1).padStart(5, '0')}°`);
  for (let i = 0; i < 2; i++) {
    const u = $(`#es-u${i}`), run = !!s.faults.pumps[i], sup = e.supply[i];
    u.dataset.on = String(run);
    u.dataset.supply = sup;
    put(u, `No. ${i + 1} ${run ? 'RUN' : 'STOP'}${sup === 'emergency' ? ' EM' : ''}`);
  }
  for (const p of $$('#emsteer .es-switch [data-pos]')) p.setAttribute('aria-current', String(p.dataset.pos === e.switch));
  put($('#emsteer-next'), e.next);
  const failed = e.state === 'failed';
  const steps = { note: e.notedAt !== null, announce: e.announcedAt !== null, other: e.otherAt !== null, send: e.sentAt !== null };
  for (const b of $$('#emsteer .es-steps [data-emsteer]')) {
    const done = steps[b.dataset.emsteer];
    b.setAttribute('aria-pressed', String(done));
    b.disabled = !failed || (done && b.dataset.emsteer !== 'other');
  }
  $('#emsteer [data-emsteer="order"]').disabled = e.failedAt === null || e.state === 'done';
  $('#emsteer [data-emsteer="log"]').disabled = e.state !== 'restored' || e.switch !== 'bridge';
  const list = $('#emsteer-phone');
  if (list.childElementCount < e.phone.length) {
    for (let i = list.childElementCount; i < e.phone.length; i++) {
      const li = document.createElement('li');
      li.dataset.from = e.phone[i].from;
      li.textContent = phoneLine(e.phone[i], s.utc0);
      list.append(li);
    }
    list.scrollTop = list.scrollHeight;
  }
}

/* ── Identify (js/identify.js): the vessel in the binoculars by her lights, shapes or fog signal ─────────── */

/**
 * The Identify panel's state: the vessel in the middle of the binoculars (looked for a few times a second,
 * with the readouts), the one being answered, and what the panel last wrote (written again only on change).
 */
const idp = { ship: null, ask: null, pickAt: -Infinity, heardKey: '', listed: 0, sel: null };
const idNo3d = () => !app.view3d || app.view3d.failed;
const idWhere = (v) => `the vessel bearing ${pad3(v.brg)}°, ${(v.range / NM).toFixed(1)} nm`;

/** The Identify panel at a run's start. */
function startIdentify(s) {
  const d = s.identify, on = !!d?.on;
  $('#identify').hidden = !on;
  idp.ship = idp.ask = idp.sel = null; idp.pickAt = -Infinity; idp.heardKey = ''; idp.listed = 0;
  readout('bino-id').hidden = true;
  if (!on) return;
  if (app.entries) d.useEntries(app.entries);
  $('#id-body').hidden = false;
  const fold = $('#identify [data-identify="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#id-what').innerHTML = `<option value="">What is she?</option>${IDENTITIES.map((i) => `<option value="${i.id}">${esc(i.label)}</option>`).join('')}`;
  $('#id-aspect').innerHTML = `<option value="">Which side of her do you see?</option>${Object.entries(ASPECTS).map(([id, t]) => `<option value="${id}">${esc(t)}</option>`).join('')}`;
  $('#id-means').innerHTML = `<option value="">What does it mean?</option>${SOUND_ANSWERS.map((a) => `<option value="${a.id}">${esc(a.label)}</option>`).join('')}`;
  $('#id-ask').hidden = true;
  $('#id-sound').hidden = true;
  $('#id-said').textContent = '';
  delete $('#id-said').dataset.right;
  $('#id-list').replaceChildren();
  paintIdentify(s);
}

/**
 * Without the 3D window: the vessels in sight to pick from (every few seconds, not while the list is open),
 * the one picked on the radar or the ECDIS taken up, and what is seen of her in words.
 */
function identifyPick(s) {
  const d = s.identify, sel = $('#id-pick');
  const picked = app.sensorTargets?.find((t) => t.id === app.selected);
  if (picked && picked.id !== idp.sel) {
    // A target picked on the radar or the ECDIS: the vessel there.
    idp.sel = picked.id;
    const e = picked.e ?? picked.report?.e, n = picked.n ?? picked.report?.n;
    const near = Number.isFinite(e) ? s.traffic.ships.find((t) => Math.hypot(t.e - e, t.n - n) < 300) : null;
    if (near) { sel.value = String(near.id); idp.pickAt = -Infinity; }
  }
  if (s.time - idp.pickAt >= 3 && document.activeElement !== sel) {
    idp.pickAt = s.time;
    const keep = sel.value;
    const seen = d.inSight(s);
    sel.innerHTML = seen.length
      ? seen.map((v) => `<option value="${v.ship.id}">${pad3(v.brg)}° · ${(v.range / NM).toFixed(1)} nm${d.tried(v.ship.id) ? ' · identified' : ''}</option>`).join('')
      : '<option value="">No vessel in sight</option>';
    if (seen.some((v) => String(v.ship.id) === keep)) sel.value = keep;
  }
  return s.traffic.ships.find((t) => String(t.id) === sel.value) ?? null;
}

/** The panel and the binoculars' cue, a few times a second: what is in the middle of the field, the signals heard, the answers. */
function paintIdentify(s) {
  const d = s.identify;
  if (!d?.on || $('#identify').hidden) return;
  // The rules data may come after the run's start: the lights and shapes then.
  if (app.entries && !d.entry('fishing-trawling')) d.useEntries(app.entries);
  const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const no3d = idNo3d(), v3 = app.view3d, bino = !no3d && binoculars() && !sx.up;
  const pickRow = $('#id-pick-row');
  if (pickRow.hidden === no3d) pickRow.hidden = !no3d;
  const ship = no3d ? identifyPick(s) : bino ? d.centred(s, s.own.heading + v3.look.yaw, v3.look.fov) : null;
  idp.ship = ship;
  const v = ship ? d.sightOf(s, ship) : null, done = ship ? d.tried(ship.id) : null;
  const how = d.night ? 'her lights' : 'her shapes';
  let now;
  if (!no3d && !bino) now = 'Raise the binoculars (B) and bring a vessel to the middle of the field.';
  else if (!v) now = no3d ? 'No vessel in sight to pick.' : 'No vessel in the middle of the field.';
  else if (done) now = `${idWhere(v)[0].toUpperCase()}${idWhere(v).slice(1)}: identified, ${done.right && done.aspectRight !== false ? 'right' : 'wrong'}.`;
  else if (!v.inSight) now = d.night ? 'A vessel there: her lights are not seen from here.' : 'A vessel there: too far to make out.';
  else now = `${idWhere(v)[0].toUpperCase()}${idWhere(v).slice(1)}: identify her by ${how}.`;
  put($('#id-now'), now);
  // No 3D window: what is seen of her, in words.
  const seenEl = $('#id-seen'), words = no3d && v?.inSight && !done ? (d.night ? lightsWords(v.lights) : `${shapesWords(v.shapes)} Her hull about ${Math.max(10, Math.round(ship.spec.L / 10) * 10)} m long.`) : '';
  if (seenEl.hidden !== !words) seenEl.hidden = !words;
  put(seenEl, words);
  const can = !!v?.inSight && !done && !idp.ask && !s.result;
  const open = $('#identify [data-identify="open"]');
  if (open.disabled === can) open.disabled = !can;
  // The cue in the binoculars.
  const cue = readout('bino-id'), cueText = bino && v?.inSight ? (done ? 'IDENTIFIED' : 'IDENTIFY ( . )') : '';
  if (cue.hidden !== !cueText) cue.hidden = !cueText;
  put(cue, cueText);
  // The fog signals heard and not yet answered (Rule 35): by ear, without the binoculars.
  const heard = d.heard(s), key = heard.map((h) => `${h.id}:${h.pattern}`).join(',');
  const soundEl = $('#id-sound');
  if (soundEl.hidden !== !heard.length) soundEl.hidden = !heard.length;
  const hsel = $('#id-heard');
  if (key !== idp.heardKey && document.activeElement !== hsel) {
    idp.heardKey = key;
    const keep = hsel.value;
    hsel.innerHTML = heard.map((h) => `<option value="${h.id}">${esc(`${h.words[0].toUpperCase()}${h.words.slice(1)}, ${sideWords(h.rel)}`)}</option>`).join('');
    if (heard.some((h) => String(h.id) === keep)) hsel.value = keep;
  }
  // The answers: right of tried, and each vessel once in the list.
  const right = d.tries.filter((x) => x.right && x.aspectRight !== false).length;
  put($('#id-count'), d.tries.length ? `${right}/${d.tries.length}` : '');
  const list = $('#id-list');
  for (let i = idp.listed; i < d.tries.length; i++) {
    const x = d.tries[i], li = document.createElement('li'), ok = x.right && x.aspectRight !== false;
    li.dataset.right = String(ok);
    const what = x.method === 'sound' ? SOUND_ANSWERS.find((a) => a.id === x.pick)?.label : IDENTITIES.find((a) => a.id === x.pick)?.label;
    const where = x.method === 'sound' ? `Heard ${sideWords(x.rel)}` : `${pad3(x.brg)}° ${(x.range / NM).toFixed(1)} nm`;
    li.textContent = `${where} · by ${x.method}: ${what} · ${ok ? 'right' : 'wrong'}`;
    list.append(li);
  }
  idp.listed = d.tries.length;
}

/** The choice for the vessel in the binoculars (or picked): what is she, and which side of her is seen. */
function identifyOpen() {
  const s = app.session, d = s?.identify;
  if (!d?.on || s.result) return;
  paintIdentify(s);
  const v = idp.ship ? d.sightOf(s, idp.ship) : null;
  if (!v?.inSight || d.tried(idp.ship.id)) {
    status(idNo3d() ? 'Pick a vessel in sight first' : 'Bring a vessel in sight to the middle of the binoculars first (B)');
    return;
  }
  idp.ask = idp.ship;
  put1($('#id-of'), `${idWhere(v)[0].toUpperCase()}${idWhere(v).slice(1)}, by ${d.night ? 'her lights' : 'her shapes'}:`);
  $('#id-what').value = '';
  $('#id-aspect').value = '';
  $('#id-aspect').hidden = !v.showsSide;
  $('#id-ask').hidden = false;
  $('#identify [data-identify="open"]').disabled = true;
  $('#id-what').focus();
}
const put1 = (el, t) => { if (el.textContent !== t) el.textContent = t; };

/** Her answer shown: right or wrong and why. */
function identifySaid(r) {
  const el = $('#id-said');
  el.textContent = r.why;
  if (r.try) el.dataset.right = String(r.try.right && r.try.aspectRight !== false);
  else delete el.dataset.right;
}

/* ── Signals (js/signals.js): the whistle signals heard in the strait, and what they mean ─────────── */

/** The Signals panel's state: what it last wrote (written again only on change). */
const sgp = { key: '', listed: 0, light: null };

/** The Signals panel at a run's start, and her manoeuvring light's button. */
function startSignals(s) {
  const g = s.signals, on = !!g?.drill;
  $('#signals').hidden = !on;
  sgp.key = ''; sgp.listed = 0; sgp.light = null;
  const ml = $('#btn-mlight');
  ml.hidden = !s.own || s.own.spec.L < SIGNALS_GUIDE.lightFromL;
  ml.setAttribute('aria-pressed', 'false');
  ml.removeAttribute('data-lit');
  if (!on) return;
  $('#sig-body').hidden = false;
  const fold = $('#signals [data-signals="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#sig-means').innerHTML = `<option value="">What did she signal, and what does she mean?</option>${SIGNAL_MEANINGS.map((m) => `<option value="${m.id}">${esc(m.short)}</option>`).join('')}`;
  $('#sig-ask').hidden = true;
  $('#sig-said').textContent = '';
  delete $('#sig-said').dataset.right;
  $('#sig-list').replaceChildren();
  $('#sig-count').textContent = '';
  paintSignals(s);
}

/** The signals heard and not yet answered to pick from, the answered ones listed; her light lit while it flashes. */
function paintSignals(s) {
  const g = s.signals;
  const lit = g.ownLit(s.time), ml = readout('btn-mlight');
  if (ml && sgp.light !== lit) { sgp.light = lit; ml.toggleAttribute('data-lit', lit); }
  if (!g.drill || $('#signals').hidden) return;
  const open = g.open();
  const key = `${g.heardTotal}/${open.length}`;
  if (key !== sgp.key) {
    sgp.key = key;
    const sel = $('#sig-heard'), was = sel.value;
    sel.innerHTML = open.map((h) => `<option value="${h.k}">${esc(`${patternMarks(h.pattern)} — ${h.name}, ${sideWords(h.rel)}, ${(h.range / NM).toFixed(1)} nm (${clock(h.t)})`)}</option>`).join('');
    if (open.some((h) => String(h.k) === was)) sel.value = was;
    $('#sig-ask').hidden = !open.length;
    put1($('#sig-now'), open.length ? `${open.length === 1 ? 'A signal' : `${open.length} signals`} heard: what did she signal, and what does she mean?` : g.heardTotal ? 'Listen for the next signal.' : 'Listen for the vessels in sight.');
    const done = g.heard.filter((h) => h.answer);
    put1($('#sig-count'), done.length ? `${done.filter((h) => h.right).length}/${done.length}` : '');
    const list = $('#sig-list');
    if (done.length !== sgp.listed) {
      sgp.listed = done.length;
      list.replaceChildren(...done.slice(-8).reverse().map((h) => {
        const li = document.createElement('li');
        const m = SIGNAL_MEANINGS.find((x) => x.id === h.meaning);
        li.dataset.right = String(h.right);
        li.innerHTML = `<span class="sig-marks">${esc(patternMarks(h.pattern))}</span> ${esc(h.name)}: ${esc(m ? `${m.short} (${m.rule})` : 'no Rule 34 signal')}`;
        return li;
      }));
    }
  }
}

/* ── Parallel indexing (js/pindex.js): the plan's index lines on the radar leg by leg; the drill's panel ─── */

/**
 * What the page last gave the radar and the drill: the ECDIS's objects' revision and route, the leg the
 * radar's planned lines are for, and the panel's text as last written (written again only on change).
 */
const pip = { rev: -1, route: null, leg: null, now: '', ask: '', listed: 0 };

/** The parallel indexing panel at a run's start. */
function startPindex(s) {
  const d = s.pindex, on = !!d?.on;
  $('#pindex').hidden = !on;
  pip.rev = -1; pip.route = null; pip.leg = null; pip.now = ''; pip.ask = ''; pip.listed = 0;
  if (!on) return;
  $('#pix-body').hidden = false;
  const fold = $('#pindex [data-pindex="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  $('#pix-ask').hidden = true;
  $('#pix-nm').value = '';
  $('#pix-said').textContent = '';
  delete $('#pix-said').dataset.right;
  $('#pix-list').replaceChildren();
  // After the run's setup has reset the radar and given the ECDIS its plan.
  queueMicrotask(() => { if (app.session === s) { pindexTick(s); paintPindex(s); } });
}

/**
 * A few times a second: the ECDIS's plan to the drill when it changed; with PLAN on, the radar's index
 * lines called up for the leg she is on and the next, stepped on at each wheel-over position; and the
 * radar's lines as they are to the drill.
 */
function pindexTick(s) {
  const O = app.ecdis.state.objects, route = app.ecdis.state.plan.route, pi = app.radar.state.pi;
  const changed = O.rev !== pip.rev || route !== pip.route;
  if (changed) {
    pip.rev = O.rev; pip.route = route;
    if (s.pindex?.on) s.pindex.setPlan(route, O.pindex);
  }
  if (pi.plan) {
    const k = route ? legAt(route, s.own.e, s.own.n, changed ? null : pip.leg) : null;
    if (changed || k !== pip.leg) piPlanLoad(k, !changed && pip.leg !== null);
  }
  if (s.pindex?.on && s.pindex.radar !== pi) s.pindex.seeRadar(pi);
}

/** The plan's lines for leg `k` (and the next) on the radar's four; `stepped`: said as a step at the wheel-over. */
function piPlanLoad(k, stepped = false) {
  const pi = app.radar.state.pi, lines = app.ecdis.state.objects.pindex ?? [];
  pip.leg = k;
  const plan = k === null ? [] : radarPlan(lines, k, PI_LINES);
  pi.lines.forEach((l, i) => {
    const p = plan[i];
    Object.assign(l, p ? { on: true, bearing: p.bearing, offset: p.offset, mark: p.mark } : { on: false, bearing: 0, offset: 0, mark: null });
  });
  syncRadarButtons();
  if (stepped) status(plan.length ? `PI PLAN: leg ${k + 1}'s index lines up` : `PI PLAN: no index lines planned for leg ${k + 1}`);
}

/** PLAN on the radar: the passage plan's index lines called up, leg by leg; off, the lines stay to set by hand. */
function piPlanToggle() {
  const pi = app.radar.state.pi;
  pi.plan = !pi.plan;
  if (app.session?.pindex?.on) app.session.pindex.seeRadar(pi);
  if (!pi.plan) return;
  pi.on = true; pi.set = false;
  if (!(app.ecdis.state.objects.pindex ?? []).length) status('PI PLAN: no index lines in the passage plan (ECDIS, Mariner\'s objects: AUTO or PI)', 'warning');
  const s = app.session, route = app.ecdis.state.plan.route;
  piPlanLoad(s && route ? legAt(route, s.own.e, s.own.n, null) : null);
}

/** The panel: the leg and its line, the wheel-over mark, the master's question, and the legs done. */
function paintPindex(s) {
  const d = s.pindex;
  if (!d?.on || $('#pindex').hidden) return;
  const r = d.plan.route, k = d.leg;
  const head = r ? `Leg ${k + 1} of ${r.legs.length}` : '';
  if ($('#pix-leg').textContent !== head) $('#pix-leg').textContent = head;
  let now = 'No passage plan on the ECDIS.';
  if (r) {
    const leg = r.legs[k], next = r.legs[k + 1], o = linesOf(d.plan.lines, k)[0];
    if (d.phase === 'turn' && next) now = `Turning for ${r.waypoints[leg.to].name}: steady her on ${pad3(next.course)}°T, the next leg's line ready.`;
    else if (o) now = `Leg ${k + 1}, ${pad3(leg.course)}°T. ${lineWords(o)}.`;
    else now = `Leg ${k + 1}, ${pad3(leg.course)}°T: no index line planned for this leg; keep her on the track by the radar and the chart.`;
  }
  if (now !== pip.now) { pip.now = now; $('#pix-now').textContent = now; }
  const ask = d.ask ? `Master: "What is your cross-index deviation off ${d.ask.name}?"` : '';
  if (ask !== pip.ask) {
    pip.ask = ask;
    $('#pix-ask').hidden = !ask;
    $('#pix-q').textContent = ask;
  }
  // The legs done: the largest cross-track error by the index and the wheel-over.
  const done = d.leg;
  if (done > pip.listed) {
    const list = $('#pix-list');
    for (let i = pip.listed; i < done; i++) {
      const L = d.legs[i];
      if (!L) continue;
      const li = document.createElement('li');
      li.textContent = `Leg ${i + 1}: ${L.onS > 0 ? `largest ${Math.round(L.max)} m off by the index` : 'no index line'}${L.wo ? `; wheel over for ${L.wo.wop} ${woWords(L.wo)}` : ''}${L.set === false ? '; its lines not up before it began' : ''}`;
      list.append(li);
    }
    pip.listed = done;
  }
}

/**
 * The plan's index references on the radar: a light structure or a beacon chosen as radar conspicuous
 * paints as a point echo (the chart's lights are not echoes of their own). Built again only when the
 * plan's lines or the echoes under them change.
 */
const piEcho = { rev: -1, base: null, out: null };
function pindexEchoes(buoys) {
  const O = app.ecdis?.state.objects;
  if (!O?.pindex?.length) return buoys;
  if (O.rev !== piEcho.rev || piEcho.base !== buoys) {
    piEcho.rev = O.rev; piEcho.base = buoys;
    piEcho.out = buoys.concat(O.pindex.filter((o) => o.ref.kind !== 'mark').map((o) => ({ e: o.ref.e, n: o.ref.n, rcs: 0.6, size: 6, height: 15 })));
  }
  return piEcho.out;
}
/* ── end Parallel indexing ───────────────────────────────────────────────────────────────────────────── */

/** The handover panel at a run's start: the checks to do and what can be queried, then its words. */
function startHandover(s) {
  const h = s.handover, on = !!h?.drill;
  $('#handover').hidden = !on;
  if (!on) return;
  $('#handover-checks').innerHTML = h.checks.map((id) => `<label><input type="checkbox" data-check="${id}"> ${esc(HANDOVER_CHECKS[id])}</label>`).join('');
  $('#handover-query').innerHTML = Object.entries(HANDOVER_QUERIES).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  $('#handover-said').replaceChildren();
  $('#handover-body').hidden = false;
  const fold = $('#handover [data-handover="fold"]');
  fold.setAttribute('aria-expanded', 'true');
  fold.textContent = 'Fold';
  paintHandover(s);
}

/** The second officer's words so far; the panel closes when the watch is taken over. */
function paintHandover(s) {
  const h = s.handover, list = $('#handover-said');
  if (!h?.drill) return;
  for (let i = list.childElementCount; i < h.said.length; i++) {
    const li = document.createElement('li');
    li.textContent = h.said[i].text;
    // (His answers by what they are, not by their time: a query before the run's first step is one too.)
    if (h.said[i].answer) li.className = 'answer';
    list.append(li);
  }
  if (h.takenAt !== null) $('#handover').hidden = true;
}

/** An acquisition zone in words: its ranges, and its bearings relative to her head or all round. */
function zoneWords(z) {
  const nm = (m) => (m / NM).toFixed(1), b = (x) => String(Math.round(((x % 360) + 360) % 360) % 360).padStart(3, '0');
  return `${nm(z.inner)}–${nm(z.outer)} NM, ${zoneSpan(z) >= 360 ? 'all round' : `${b(z.from)}°–${b(z.to)}° R`}`;
}

function syncRadarButtons() {
  const s = app.radar.state;
  const panel = $('#radar-panel');
  panel.querySelector('[data-radar="pres"]').textContent = s.presentation;
  panel.querySelector('[data-radar="ebl"]').setAttribute('aria-pressed', String(s.ebl.on));
  panel.querySelector('[data-radar="vrm"]').setAttribute('aria-pressed', String(s.vrm.on));
  panel.querySelector('[data-radar="stby"]').textContent = s.standby ? 'TX' : 'STBY';
  panel.querySelector('[data-out="rrange"]').textContent = `${RADAR_RANGES[s.range].nm} NM`;
  panel.querySelector('[data-radar="acq"]').setAttribute('aria-pressed', String(s.acq));
  panel.querySelector('[data-radar="auto"]').setAttribute('aria-pressed', String(!!app.session?.tt.auto));
  panel.querySelector('[data-radar="vector"]').textContent = `VECT ${s.vector}`;
  panel.querySelector('[data-radar="trails"]').textContent = s.trails ? `TRL ${s.trails}` : 'TRL OFF';
  panel.querySelector('[data-radar="trails"]').setAttribute('aria-pressed', String(s.trails > 0));
  panel.querySelector('[data-radar="trailmode"]').textContent = `TRL ${s.trailMode}`;
  panel.querySelector('[data-radar="trial"]').setAttribute('aria-pressed', String(s.trial.on));
  panel.querySelector('#trial-set').hidden = !s.trial.on;
  const az = s.az, zone = app.session?.tt.zones[az.sel];
  panel.querySelector('[data-radar="az"]').setAttribute('aria-pressed', String(az.on));
  panel.querySelector('#az-set').hidden = !az.on;
  panel.querySelector('[data-radar="azsel"]').textContent = `AZ ${az.sel + 1}`;
  panel.querySelector('[data-radar="azset"]').setAttribute('aria-pressed', String(az.set > 0));
  panel.querySelector('#az-out').textContent = az.set === 1 ? 'click the first corner' : az.set === 2 ? 'now the second, clockwise' : zone?.on ? zoneWords(zone) : 'off';
  const pi = s.pi, line = pi.lines[pi.sel];
  panel.querySelector('[data-radar="pi"]').setAttribute('aria-pressed', String(pi.on));
  panel.querySelector('#pi-set').hidden = !pi.on;
  panel.querySelector('[data-radar="pisel"]').textContent = `PI ${pi.sel + 1}`;
  panel.querySelector('[data-radar="piset"]').setAttribute('aria-pressed', String(pi.set));
  panel.querySelector('[data-radar="piplan"]').setAttribute('aria-pressed', String(pi.plan));
  // A field being typed in keeps what is typed.
  const piB = panel.querySelector('[name="piBearing"]'), piO = panel.querySelector('[name="piOffset"]');
  const typing = panel.ownerDocument.activeElement;
  if (typing !== piB) piB.value = line.on ? line.bearing.toFixed(1) : '';
  if (typing !== piO) piO.value = line.on ? (line.offset / NM).toFixed(2) : '';
}

/** The bearing of the route's present leg (or the next one), else her heading, for a parallel index line. */
function piLegBearing(next) {
  const i = app.ecdis.state.plan.info;
  const c = next ? i?.nextCourse ?? i?.course : i?.course;
  return Math.round(norm360(c ?? app.session?.own.heading ?? 0) * 10) / 10 % 360;
}

/** Cancels the selected track; every track only when asked for explicitly (`all`). */
function cancelTrack(all = false) {
  const s = app.session;
  if (!s) return;
  // A selected track may now be shown as the AIS target it is associated with.
  const t = app.sensorTargets.find((x) => x.id === app.selected) ?? app.sensorTargets.find((x) => x.ttId === app.selected);
  if (!all && !t) { status(`Select a track to cancel (Shift with ${keysIn('cancelTrack')}, or Shift-click CNCL TT, cancels every track)`); return; }
  const id = all ? null : t.kind === 'tt' ? t.number : t.tt ?? null;
  if (!all && id === null) { status('No track on this target to cancel'); return; }
  s.tt.cancel(id);
  if (t && !all) app.selected = null;
  status(id === null ? 'All tracks cancelled' : `TT ${id} cancelled`);
}

/** Target data readout under the PPI. */
let radarTgtHtml = '';
/**
 * Trial manoeuvre on the radar: each target's CPA and TCPA if own ship came to the trial
 * course and speed after the delay. A what-if at constant velocities: the turn and the speed
 * change are taken as instant, and the delay is counted from now. The targets are copies marked dangerous by the trial,
 * so the live alarms are not touched.
 */
const radarList = [];
/**
 * The radar's targets: those the filter shows, and with a trial any it makes dangerous (its copies, in
 * the same order as the sensor targets, as `shown` is). Sets app.radarTargets and app.radarHidden.
 */
function radarTargets(trial, shown) {
  app.radarHidden = app.hiddenTargets;
  if (!trial) { app.radarTargets = shown; return shown; }
  radarList.length = 0;
  for (let i = 0, j = 0; i < trial.targets.length; i++) {
    const t = trial.targets[i];
    if (j < shown.length && shown[j].id === t.id) { j++; radarList.push(t); }
    else if (t.dangerous) { radarList.push(t); app.radarHidden--; }
  }
  app.radarTargets = radarList;
  return radarList;
}

function trialPicture(s, targets) {
  const T = app.radar.state.trial;
  if (!T.on) return null;
  const now = s.ownNow();
  const c = now.cog * Math.PI / 180;
  const own = { e: now.e, n: now.n, ve: Math.sin(c) * now.sog, vn: Math.cos(c) * now.sog };
  const trial = { course: T.course, speed: T.speed * KN, delay: T.delayMin * 60 };
  let danger = 0;
  const list = targets.map((t) => {
    if ((t.kind === 'tt' && t.state === 'acquiring') || t.state === 'lost') return t;
    const a = trialApproach(own, trial, t);
    const dangerous = isDangerous(a);   // within the guide's TCPA window, on either leg
    if (dangerous) danger++;
    return { ...t, dangerous, trialCpa: a.cpa, trialTcpa: a.tcpa };
  });
  const tc = T.course * Math.PI / 180;
  return {
    targets: list, course: T.course, speedKn: T.speed, ve: Math.sin(tc) * trial.speed, vn: Math.cos(tc) * trial.speed,
    delayS: trial.delay, presentV: [own.ve, own.vn],
    label: `TRIAL ${pad3(T.course)}° ${T.speed.toFixed(1)} kn${T.delayMin ? ` in ${T.delayMin} min` : ''} · ${danger ? `${danger} dangerous` : 'none dangerous'}`,
    danger
  };
}

/** The radar's data column: each readout rewritten only when its text changes. */
const radarOut = {};
function radarOuts() {
  if (!radarOut.hdg) for (const el of $$('#radar-panel [data-rout]')) radarOut[el.dataset.rout] = el;
  return radarOut;
}
function setOuts(values) {
  const out = radarOuts();
  for (const k in values) if (out[k] && out[k].textContent !== values[k]) out[k].textContent = values[k];
}
function paintRadarCursor(m) {
  const line = m ? `CURSOR ${m.bearing.toFixed(1).padStart(5, '0')}°T  ${(m.range / NM).toFixed(2)} NM` : 'CURSOR ***';
  const label = $('#radar-cursor');
  if (label.textContent !== line) label.textContent = line;
  const s = app.session, P = s?.projection;
  // From her position as the GNSS (or DR) has it: a spoofed fix puts the cursor's position out too.
  const at = s && atFix(s);
  const ll = m && s && P ? P.toLatLon(at.e + Math.sin(m.bearing * Math.PI / 180) * m.range, at.n + Math.cos(m.bearing * Math.PI / 180) * m.range) : null;
  setOuts(cursorReadout(m, ll));
}
let radarAlertHtml = '';
function paintRadarData(s, alerts) {
  const P = s.projection;
  const fx = s?.faults?.fix;
  setOuts(radarReadouts(app.radar.state, s.sensors(), P ? P.toLatLon(fx ? fx[0] : s.own.e, fx ? fx[1] : s.own.n) : null, app.ecdis.state.vectorMin, !!app.trial));
  // The crosshair stays where it is while the range, the heading or own ship moves under it.
  const c = app.radar.state.cursor;
  paintRadarCursor(c ? app.radar.measure(c[0], c[1], s.own) : null);
  const html = alerts.length
    ? alerts.map((a) => `<li class="radar-${a.level ?? 'warning'}${a.flashing ? ' is-unack' : ''}${a.active === false ? ' is-rectified' : ''}" data-alert="${esc(a.id ?? '')}">${esc(a.text)}</li>`).join('')
    : '<li class="radar-quiet">No alerts</li>';
  if (html !== radarAlertHtml) { radarOuts().alerts.innerHTML = html; radarAlertHtml = html; }
  const ack = $('#radar-panel [data-radar="ack"]');
  const can = alerts.some((a) => a.state === 'unack' || a.state === 'rectified');
  if (ack.disabled === can) ack.disabled = !can;
}

function paintRadarTarget() {
  const t = app.sensorTargets.find((x) => x.id === app.selected) ?? null;
  const rows = targetData(t);
  const T = app.radar.state.trial;
  if (t && T.on && app.session && t.state !== 'lost' && !(t.kind === 'tt' && t.state === 'acquiring')) {
    const now = app.session.ownNow(), c = now.cog * Math.PI / 180;
    const a = trialApproach({ e: now.e, n: now.n, ve: Math.sin(c) * now.sog, vn: Math.cos(c) * now.sog }, { course: T.course, speed: T.speed * KN, delay: T.delayMin * 60 }, t);
    // Right after the present CPA and TCPA, so the trial's answer is never the row a short box cuts off.
    const at = rows.findIndex(([k]) => k === 'TCPA');
    rows.splice(at < 0 ? rows.length : at + 1, 0, ['TRIAL CPA', `${(a.cpa / NM).toFixed(2)} NM`], ['TRIAL TCPA', `${(a.tcpa / 60).toFixed(1)} min`]);
  }
  const html = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd${k === 'TYPE' ? ' class="tgt-type"' : ''}>${esc(v)}</dd>`).join('');
  if (html !== radarTgtHtml) { $('#radar-tgt').innerHTML = html; radarTgtHtml = html; }
  $('#radar-tgt').classList.toggle('is-danger', !!t?.dangerous);
}

/**
 * Own ship where the ECDIS has her: at the GNSS fix or her dead-reckoned position (js/faults.js), with
 * the rest of her state her own (one object a session, read through to hers).
 */
let fixView = null;
function atFix(session) {
  const own = session.own, fx = session.faults?.fix;
  if (!fx) return own;
  if (fixView?.of !== own) fixView = { of: own, view: Object.create(own) };
  fixView.view.e = fx[0];
  fixView.view.n = fx[1];
  return fixView.view;
}

/* ── Alerts ───────────────────────────────────────────────────────────── */

/**
 * The conditions that raise alerts now, each with a stable id so the alert
 * manager can follow it (raise, acknowledge, rectify). Levels follow the
 * BAM idea — alarm: act now; warning: act soon; caution: be aware — and the
 * limits are this exercise's guides.
 */
function conditions(session, targets) {
  const out = [];
  const sen = session.sensors();
  const own = session.own;
  const S = app.ecdis.state.settings;
  const k = session.ukc;
  // Emergency panel: silence and acknowledgement use the bridge's own alarm clock.
  const em = session.emergency;
  if (em?.at?.start) {
    out.push(em.alert);
    if (em.fire) out.push({ id: 'em-loop', level: 'warning', text: 'Galley detector circuit open' });
    if (em.warning) out.push({ id: 'em-co2', level: 'alarm', text: 'CO₂ warning: keep clear of the engine room' });
  }
  // Man overboard: an alarm until the person is recovered (or lost).
  // The pilot in the water off the ladder: an alarm until the pilot boat has him.
  if (session.pilot?.state === 'fell') out.push({ id: 'pilot-water', level: 'alarm', category: 'A', text: `Pilot in the water, ${session.pilot.side > 0 ? 'starboard' : 'port'} side: stop the engine` });
  // The search and rescue drill: the MRCC's relay stands until what she is searching for is found.
  if (session.sarDrill?.state === 'searching' && !session.sarDrill.firstDetection) out.push({ id: 'sar', level: 'warning', category: 'B', text: `MAYDAY RELAY: ${session.sarDrill.sc.what}; last known ${sarLkpText(session)}` });
  if (session.mob?.state === 'overboard') out.push({ id: 'mob', level: 'alarm', category: 'A', text: `Man overboard, ${session.mob.side > 0 ? 'starboard' : 'port'} side${session.mob.mark ? '' : ': put in the MOB mark'}` });
  // Anchor watch: the anchor dragging, or the ship outside her swinging circle.
  const A = session.anchors;
  if (A?.broughtUp && A.watch) {
    const off = Math.hypot(own.e - A.watch.e, own.n - A.watch.n) - A.watch.r;
    if (A.dragging || A.draggingNow || off > 0) out.push({ id: 'anchor-drag', level: 'warning', text: `Anchor watch: ${A.dragging || A.draggingNow ? 'the anchor is dragging' : 'the ship is outside her swinging circle'}${off > 0 ? `, ${Math.round(off)} m outside it` : ''}` });
  }
  if (A && Object.values(A.anchors).some((a) => a.stalled)) out.push({ id: 'anchor-windlass', level: 'caution', text: 'Windlass stalled: too much weight on the cable, ease it with the engine' });
  const ukcGuide = k?.guide ?? KEEL_GUIDE.ukcM;
  if (k && k.net < ukcGuide) out.push({ id: 'ukc', level: 'alarm', text: `Under-keel clearance ${k.ukc.toFixed(1)} m at the ${k.at}, ${k.net.toFixed(1)} m after the ${k.allowance.toFixed(1)} m wave allowance (${ukcGuide === KEEL_GUIDE.ukcM ? 'exercise' : 'the port\'s'} guide: ${ukcGuide} m)` });
  if (k && k.fnh >= KEEL_GUIDE.fnhCaution && sen.stw > 2) {
    const level = k.fnh >= KEEL_GUIDE.fnhWarning ? 'warning' : 'caution';
    out.push({ id: 'squat', level, text: `Depth Froude number ${k.fnh.toFixed(2)}: squat ${k.squat.toFixed(1)} m and rising steeply, reduce speed (exercise guide: ${(level === 'warning' ? KEEL_GUIDE.fnhWarning : KEEL_GUIDE.fnhCaution).toFixed(1)})` });
  }
  if (k && Math.abs(k.heel.total) > KEEL_GUIDE.heelDeg) out.push({ id: 'heel', level: 'caution', text: `Heel ${Math.abs(k.heel.total).toFixed(1)}° to ${k.heel.total > 0 ? 'starboard' : 'port'}: the bilge sinks ${k.heelSink.toFixed(1)} m (exercise guide: ${KEEL_GUIDE.heelDeg}°)` });
  // Anti-grounding: the safety contour inside the look-ahead corridor along COG.
  const sog = sen.sog * KN;
  const minutes = app.ecdis.state.lookAheadMin;
  const ahead = sog > 0.3 ? lookAhead(session.area, atFix(session), { cog: sen.cog, sog, minutes, safetyContour: S.safetyContour, beam: own.spec.B }) : null;
  // A hit at zero distance is a shoal already abeam: still an alarm.
  // A foundation ahead is its own alarm, so acknowledging the safety contour does not silence it.
  if (ahead) out.push({ id: ahead.tower ? 'tower-ahead' : 'antigrounding', level: 'alarm', category: 'A', source: 'ecdis', text: `${ahead.tower ? `A tower of ${ahead.tower}` : `Safety contour ${S.safetyContour} m`} ahead: ${(ahead.dist / NM).toFixed(2)} NM, ${(ahead.time / 60).toFixed(1)} min on COG (look-ahead ${minutes} min)` });
  if (session.offChartS > 0 && !session.result) out.push({ id: 'off-chart', level: 'warning', text: `Off the chart: no depth data. Steer back into the charted area; the run ends after ${AREA_GUIDE.offChartS / 60} min off it (exercise guide)` });
  // The echo sounder's shallow-depth alarm, at the depth set in the reference shown (MSC.74(69) Annex 4).
  const snd = session.sounder;
  if (snd?.alarm) out.push({ id: 'depth-alarm', level: 'alarm', text: `Echo sounder: shallow depth, under ${snd.settings.alarmAt.toFixed(1)} m ${snd.settings.ref} (${snd.settings.xdcr === 'fwd' ? 'forward' : 'aft'} transducer)${snd.lost ? '; bottom lost, no sounding to clear it' : ''}` });
  // The Inmarsat-C terminal's EGC distress relay: its alarm until the message is read.
  const sat = session.satc;
  if (sat?.alarm) out.push({ id: 'egc-distress', level: 'alarm', text: `Inmarsat-C: EGC distress relay from ${sat.plan.mrcc}, not read (GMDSS station, 6)` });
  // The NAVTEX receiver's alarm on a SAR message (D), until silenced or read.
  // The VHF DSC set's alarm on a distress alert received, until silenced.
  if (session.dsc?.alarm) out.push({ id: 'dsc-distress', level: 'alarm', text: `VHF DSC: distress alert from ${session.dsc.casualty?.name ?? 'a ship'} (GMDSS station, 6)` });
  if (session.navtex?.alarm) out.push({ id: 'navtex-sar', level: 'alarm', text: `NAVTEX: SAR message from ${session.navtex.mrcc}, not read (GMDSS station, 6)` });
  if (sen.depth !== null && sen.depth < S.safetyContour && sen.depth > 0) out.push({ id: 'safety-depth', level: 'warning', text: `Inside the ${S.safetyContour} m safety contour` });
  // Heading control: off the set heading. A warning; not acknowledged within escalateS of being
  // (re)announced, an alarm, and an alarm it stays while she is off heading (acknowledged or not).
  if (session.steering.offHeading) {
    const prev = app.bam.list(app.bamClock).find((a) => a.id === 'off-heading');
    const escalate = prev && (prev.level === 'alarm' || (prev.state === 'unack' && app.bamClock - prev.unackSince >= STEERING_GUIDE.escalateS));
    out.push({ id: 'off-heading', level: escalate ? 'alarm' : 'warning', text: `Off heading: ${Math.abs(session.steering.error).toFixed(0)}° from the set ${pad3(session.steering.setHeading)}° (exercise guide: ${STEERING_GUIDE.offHeadingDeg}° for ${STEERING_GUIDE.offHeadingS} s${escalate ? `, not acknowledged in ${STEERING_GUIDE.escalateS} s` : ''})` });
  }
  // Targets from the sensors (AIS and radar tracks), as IEC 62388 alerts on them: a dangerous
  // target is an alarm, a lost tracked or activated target a warning.
  for (const t of targets) {
    const name = targetName(t);
    if (t.dangerous) {
      // Category A (MSC.302(87)): acknowledged where the target is shown, the radar or the ECDIS.
      out.push({ id: `cpa-${t.id}`, level: 'alarm', category: 'A', source: 'target', text: `Dangerous target ${name}: CPA ${(t.cpa / NM).toFixed(2)} NM in ${(t.tcpa / 60).toFixed(1)} min, brg ${pad3(t.bearing)}° (guide ${GUIDE.cpaNm} NM / ${GUIDE.tcpaMin} min)` });
    }
    // An automatically acquired target is announced until acknowledged (its symbol flashes meanwhile).
    // The alert follows the track, also once it is shown as the AIS target it is paired with.
    if (t.announce) {
      out.push({ id: `new-tt${t.kind === 'tt' ? t.number : t.tt}`, level: 'warning', text: `New target ${name} acquired automatically, brg ${pad3(t.bearing)}° ${(t.range / NM).toFixed(2)} NM` });
    }
    // An AIS-SART received: survivors within VHF reach. A warning while it is received.
    if (t.sart && t.state !== 'lost') {
      out.push({ id: `sart-${t.mmsi}`, level: 'warning', text: `AIS-SART active: MMSI ${t.mmsi}, brg ${pad3(t.bearing)}° ${(t.range / NM).toFixed(2)} NM` });
    }
    if (t.state === 'lost' && (t.kind === 'tt' || t.activated)) {
      out.push({ id: `lost-${t.id}`, level: 'warning', text: `Lost target ${name}: last seen brg ${pad3(t.bearing)}° ${(t.range / NM).toFixed(2)} NM` });
    }
  }
  // AIS target capacity (MSC.192(79)): an indication as it is about to be exceeded, and which are shown.
  const L = session.aisLoad;
  if (L && L.received >= L.capacity * AIS_GUIDE.capacityWarn) {
    out.push({ id: 'ais-capacity', level: 'caution', text: L.received > L.capacity
      ? `AIS target capacity exceeded: ${L.received} received, the ${L.capacity} that matter most shown (dangerous, activated, then nearest)`
      : `AIS target capacity nearly reached: ${L.received} of ${L.capacity}` });
  }
  // Faults (js/faults.js): steering and power alarms, the GNSS lost a warning, DR chosen a caution. A
  // spoofed fix raises nothing: the receiver does not know.
  const F = session.faults;
  if (F?.jam) {
    const a = F.jam.angle, side = Math.abs(a) < 0.5 ? 'amidships' : `${Math.abs(a).toFixed(0)}° ${a > 0 ? 'starboard' : 'port'}`;
    out.push({ id: 'steering-gear', level: 'alarm', text: `Steering gear failure: the rudder is jammed ${side === 'amidships' ? side : `at ${side}`}. Use the engine; anchor or show NUC if she cannot be kept clear.` });
  } else if (F?.steering && !F.steering.nfu) {
    // The emergency steering drill's failure takes NFU too (js/emergency-steering.js).
    out.push({ id: 'steering-control', level: 'alarm', text: F.local !== null ? 'Steering control failure: no control from the bridge. Steered from the steering gear room on local control.' : 'Steering control failure: no control from the bridge, HAND, AUTO and NFU. Send a man to the steering gear room.' });
  } else if (F?.steering) {
    out.push({ id: 'steering-control', level: 'alarm', text: `Steering control failure: HAND and AUTO do not move the rudder${session.steering.mode === 'nfu' ? '; steering in NFU' : '. Steer in NFU'}.` });
  }
  if (F && F.power !== 'main') {
    out.push({ id: 'blackout', level: 'alarm', text: F.power === 'dead'
      ? `Blackout: the main engine has stopped and the steering gear has no power. The emergency generator takes the load within ${FAULT_GUIDE.emergencyS} s.`
      : 'Emergency power: one steering pump (half the rudder rate); the main engine is not ready yet.' });
  }
  if (F?.gnss === 'lost') out.push({ id: 'gnss-lost', level: 'warning', text: 'GNSS: position lost. The ECDIS is on dead reckoning: plot a fix (FIX) from bearings and ranges.' });
  else if (F?.source === 'dr') out.push({ id: 'pos-dr', level: 'caution', text: 'ECDIS position by dead reckoning (DR): the current is not in it. GNSS on the SENSOR box gives the fix again.' });
  // Route monitoring, on the position the ECDIS has.
  const r = app.ecdis.monitorRoute(atFix(session), { sog, cog: sen.cog });
  if (r) {
    // Each excursion is judged against the limit of the leg it happens on, while the route is monitored.
    const rs = app.routeStats;
    const x = Math.abs(r.xtd);
    // Not while planning (paused before the start): an edit to the plan is not a breach; and not
    // after the result, so the debrief's grade stays what the run earned.
    if (!r.finished && !session.familiarise && app.phase === 'run' && !session.result) {
      rs.monitored = true;
      if (x > rs.max) { rs.max = x; rs.maxAt = session.time; }
      const over = x - r.xtdLimit;
      if (over > 0 && (!rs.breach || over > rs.breach.xtd - rs.breach.limit)) rs.breach = { xtd: x, limit: r.xtdLimit, leg: r.leg, at: session.time };
    }
    // MSC.530(106) appendix 5: deviation from route is an alarm, approach to a critical point a warning.
    if (!r.finished && app.phase !== 'planning' && Math.abs(r.xtd) > r.xtdLimit) out.push({ id: 'xtd', level: 'alarm', text: `Off track: XTD ${Math.abs(r.xtd).toFixed(0)} m to ${r.xtd >= 0 ? 'starboard' : 'port'} (limit ${r.xtdLimit} m, exercise guide)` });
    if (r.wopTime !== null && r.wopTime < ROUTE_GUIDE.wopWarnS) out.push({ id: `wop-${r.wp}`, level: 'warning', text: `Wheel over for ${r.wpName} in ${Math.ceil(r.wopTime)} s — new course ${pad3(r.nextCourse)}°` });
    if (r.finished) out.push({ id: 'route-end', level: 'caution', text: `End of route: ${r.wpName} passed` });
    else if (r.lastLeg && r.element === 'leg' && r.dist < ROUTE_GUIDE.arrivalM) out.push({ id: 'arrival', level: 'caution', text: `Arriving at the last waypoint ${r.wpName}` });
  }
  // Mariner's objects (js/passage.js): no-go areas, abort points and clearing bearings, on the ECDIS position.
  const mo = app.ecdis.monitorObjects(atFix(session), { cog: sen.cog, sog, minutes, along: r && !r.finished ? r.along : null, length: own.spec.L });
  out.push(...mo.alerts);
  if (app.phase === 'run' && !session.familiarise && !session.result) {
    for (const a of mo.passed) session.record.event(session.time, 'note', `${a.name} passed: she is committed to the passage beyond it.`);
  }
  for (const w of session.warnings) out.push({ id: `rule-${w.id ?? w.text}`, level: 'caution', text: `${w.rule}: ${w.text}` });
  return out;
}

const targetName = (t) => t.kind === 'ais' ? `${t.static.name || t.mmsi}${t.tt ? ` (TT ${t.tt})` : ''}` : `TT ${t.number}`;

/** Whether a category A alert's information is on a screen now: its target on the radar or the ECDIS, the chart on the ECDIS. */
function shownFor(a) {
  // On a screen: in the page's layout while the page is shown, or in its own window while that
  // is shown; the radar's targets only while it transmits.
  const page = !document.hidden;
  const on = (name) => (app.panes?.isOut(name) ? app.panes.isOutShown(name) : page && (app.layout === 'bridge' || app.layout === name));
  const ecdis = on('ecdis'), es = app.ecdis.state;
  const radar = on('radar') && !app.radar.state.standby;
  // Targets on the ECDIS only while it shows them (AIS layer on, not CHART ONLY).
  return a.source === 'ecdis' ? ecdis : a.source === 'target' ? (ecdis && es.ais && !es.chartOnly) || radar : true;
}

/**
 * Acknowledges the named alert, or the most important one. A category A alert is acknowledged
 * only where its information is shown (from the ECDIS alert panel, or by key with that station
 * on a screen). An acknowledged loss drops the lost target; an acknowledged new target stops
 * being announced. The acknowledgement is recorded as it is given.
 * @param {string|null} id
 * @param {{at?: 'key'|'ecdis'}} [o] where the acknowledgement came from
 */
function acknowledge(id = null, { at = 'key' } = {}) {
  const before = app.bam.list(app.bamClock);
  const waiting = before.filter((a) => (id === null || a.id === id) && (a.state === 'unack' || a.state === 'rectified'));
  const pick = waiting.find((a) => a.category !== 'A' || at === 'ecdis' || shownFor(a));
  if (!pick) {
    const a = waiting[0];
    if (a) status(`Category A alert: acknowledge it at the ${a.source === 'ecdis' ? 'ECDIS' : 'radar or ECDIS'}, where it is shown`);
    return;
  }
  const done = app.bam.acknowledge(pick.id, app.bamClock);
  readoutClock = 0;
  const s = app.session;
  if (done === 'egc-distress') s?.satc?.ack();
  if (done === 'navtex-sar') s?.navtex?.ack();
  if (done === 'dsc-distress') s?.dsc?.ack();
  if (done === 'emergency' && !s?.recordClosed) s.emergency.act('ack');
  // Once the run's record is closed (see frame) the debrief's grades do not change.
  if (s && done && !s.familiarise && !s.recordClosed) noteAck(s.record, pick, s.time, app.bamClock);
  const n = /^new-tt(\d+)$/.exec(done ?? '');
  if (s && n) s.tt.confirm(Number(n[1]));
  const m = /^lost-(tt|ais)(\d+)$/.exec(done ?? '');
  if (!s || !m) return;
  const t = app.sensorTargets.find((x) => x.id === `${m[1]}${m[2]}`);
  if (m[1] === 'tt') s.tt.dismissLost(Number(m[2]));
  else s.ais.dismissLost(Number(m[2]));
  if (t?.tt) s.tt.dismissLost(t.tt);
}

/* ── Controller ───────────────────────────────────────────────────────── */

// The controller being read (its index and name), the last helm and engine orders its axes gave
// (null: not read yet), the buttons held, and the order each held button gave when pressed.
const padLast = { key: '', helm: null, engine: null, held: [], acts: [] };
/** An axis reading holds its order until it is this far past the next (axis units): noise is not an order. */
const HELM_MARGIN = 0.5 / RUDDER_MAX, ENGINE_MARGIN = 0.03;
/** From the autopilot or NFU, the wheel takes over only once turned this far (°). */
const WHEEL_TAKEOVER = 3;

/** Lets go of every button the controller holds: the NFU tiller it moves stops. */
function padRelease(s) {
  for (let i = 0; i < padLast.acts.length; i++) {
    const a = padLast.acts[i];
    padLast.acts[i] = null;
    if ((a === 'port' || a === 'stbd') && s?.steering.mode === 'nfu') s.steering.tiller = 0;
    if (a === 'talk') ptt(false);
  }
}

/** Someone is at the controls (a touch, a key, the mouse wheel, a controller's order): a new version waits for the next open (registerWorker). */
function markUsed() {
  document.documentElement.dataset.used = '1';
}

/**
 * Reads the controller: an axis gives its order when it moves (so the keys and the screen
 * still work while it rests), a button its order when pressed. A controller new to the page
 * (connected, or another taking over) is read first: where its axes rest and the buttons already
 * down give nothing until they change. While a dialog is open (the controls being set, a
 * briefing, a debrief) it gives no orders and holds nothing.
 */
function pollPad(s) {
  const p = app.input.pad;
  const pad = p.enabled ? firstPad() : null;
  if (!pad) {
    if (padLast.key) { padRelease(s); padLast.key = ''; padLast.helm = padLast.engine = null; }
    return;
  }
  const key = `${pad.index}|${pad.id}`;
  const fresh = key !== padLast.key;
  if (fresh) { padRelease(s); padLast.key = key; padLast.helm = padLast.engine = null; }
  let live = !document.querySelector('dialog[open]');
  if (!live) padRelease(s);
  if (p.helmAxis >= 0 && p.helmAxis < pad.axes.length) {
    const v = axisValue(pad.axes[p.helmAxis], p.deadZone, p.helmInvert);
    const h = steadyStep(helmFromAxis, v, padLast.helm, HELM_MARGIN);
    if (padLast.helm === null) padLast.helm = h;
    else if (h !== padLast.helm && (s.steering.mode === 'hand' || Math.abs(v * RUDDER_MAX - padLast.helm) >= WHEEL_TAKEOVER)) {
      padLast.helm = h;
      if (live && crewGate('helm', h)) { s.setHelm(h); $('#helm').value = String(h); readoutClock = 0; markUsed(); }
    }
  }
  if (p.engineAxis >= 0 && p.engineAxis < pad.axes.length) {
    const v = axisValue(pad.axes[p.engineAxis], p.deadZone, p.engineInvert);
    const e = steadyStep(telegraphFromAxis, v, padLast.engine, ENGINE_MARGIN);
    if (padLast.engine !== null && e !== padLast.engine && live && crewGate('engine')) { s.setTelegraph(e); readoutClock = 0; markUsed(); }
    padLast.engine = e;
  }
  const n = pad.buttons.length;
  for (let i = 0; i < n; i++) {
    const isDown = pad.buttons[i].pressed;
    if (fresh) { padLast.held[i] = isDown; continue; }
    if (isDown === !!padLast.held[i]) continue;
    padLast.held[i] = isDown;
    if (isDown) {
      const action = live ? app.input.actionOfButton(i) : null;
      padLast.acts[i] = action;
      // An order that opens a dialog (help) holds the rest of this reading too.
      if (action) { markUsed(); order(action); live = !document.querySelector('dialog[open]'); }
    } else {
      const a = padLast.acts[i];
      padLast.acts[i] = null;
      if ((a === 'port' || a === 'stbd') && s.steering.mode === 'nfu') s.steering.tiller = 0;
      if (a === 'talk') ptt(false);
    }
  }
}

/* ── Frame loop ───────────────────────────────────────────────────────── */

let filterChips;
function paintFilterChips() {
  // Zero hidden is still a filtered picture. Only rewrite a label when its count changes. The radar's
  // own count: a trial brings back the targets it makes dangerous.
  const on = app.targetFilter.settings.on;
  for (const chip of filterChips) {
    const count = !on ? -1 : chip.radar ? app.radarHidden : app.hiddenTargets;
    if (chip.count === count) continue;
    chip.count = count;
    chip.el.hidden = count < 0;
    chip.el.textContent = count < 0 ? '' : `FLT · ${count} HID`;
  }
}

let readoutClock = 0;
function loop() {
  requestAnimationFrame(loop);
  frame();
}

/** One frame; driven by the page, or by a panel's window while the page is hidden. */
/** A fishing fleet the instructor puts in: `n` trawlers, trawling or fishing, on a course, spread round a spot. */
const FLEET = Object.freeze({ n: 4, trawlKn: 3, fishKn: 2, spreadM: 600 });
/** Puts the fleet in round `at` on `course`: {ok, n} (how many went in) or {ok: false, why}. */
function addFleet(host, at, { course }) {
  let n = 0, why = null;
  for (let i = 0; i < FLEET.n; i++) {
    const a = (course + 90 * i + 45) * Math.PI / 180, r = i === 0 ? 0 : FLEET.spreadM * (0.7 + 0.15 * i);
    const status = i % 2 ? 'fishing' : 'trawling';
    const res = host.target('add', {
      type: 'trawler', status, e: at.e + Math.sin(a) * r, n: at.n + Math.cos(a) * r,
      course: (course + (i - 1.5) * 8 + 360) % 360, kn: status === 'trawling' ? FLEET.trawlKn : FLEET.fishKn
    });
    if (res.ok) n++;
    else why ??= res.why;
  }
  return n ? { ok: true, n } : { ok: false, why };
}

/** The instructor's orders to a ship's pilot boat (the card's menu): PILOT_ORDERS with their labels. */
const PILOT_ORDER_MENU = Object.freeze([
  ['call', 'Send the pilot boat'], ['port', 'Ladder to port'], ['starboard', 'Ladder to starboard'],
  ['late', 'Pilot late (5 min)'], ['recall', 'Recall the boat']
]);

/**
 * The pilot ladder panel (a pilot drill rigged from the bridge): what the boat asked for, her freeboard,
 * the side, height and arrangement to rig, and what is rigged. Shown once the boat calls.
 */
function paintLadder(s, force = false) {
  const p = s?.pilot, box = $('#ladder');
  const show = !!p && !p.crew && !!p.ask && !['bridge', 'picked', 'recalled'].includes(p.state);
  if (box.hidden === show) box.hidden = !show;
  if (!show) return;
  const r = p.rig, fb = freeboardM(s.own.spec);
  const key = `${p.side}|${r ? `${r.side}${r.heightM}${r.arrangement}` : '-'}|${p.rigFaults.length}|${app.ladderSide ?? ''}|${p.state}`;
  if (!force && key === app.ladderKey) return;
  app.ladderKey = key;
  const sideName = (x) => (x > 0 ? 'starboard' : 'port');
  const a = p.ask;
  $('#ladder-ask').textContent = `Pilot asks: ${sideName(p.side)} side, ${a.heightM} m above water, ${LADDER_ARRANGEMENTS[a.arrangement].toLowerCase()} · freeboard ${fb.toFixed(1)} m`;
  const pick = app.ladderSide ?? r?.side ?? p.side;
  for (const b of box.querySelectorAll('[data-ladder-side]')) b.setAttribute('aria-pressed', String(Number(b.dataset.ladderSide) === pick));
  $('#ladder-in').disabled = !r;
  const fault = p.rigFault();
  const note = $('#ladder-note');
  note.textContent = !r ? 'Not rigged.' : `Rigged: ${sideName(r.side)} side, ${r.heightM} m, ${LADDER_ARRANGEMENTS[r.arrangement].toLowerCase()} (a climb of ${(fb - r.heightM).toFixed(1)} m)${fault ? ` · ${plainWords(fault)}` : ''}`;
  note.classList.toggle('ladder-bad', !!fault);
}

function frame() {
  const now = performance.now();
  // Two drivers at once (in a hand-over) give one frame.
  if (app.lastFrame && now - app.lastFrame < 4) return;
  // A dialog in the page holds the panels' windows too.
  app.panes?.setInert(!!document.querySelector('dialog[open]'));
  const net = app.net;
  // A multiplayer exercise runs on in a hidden page too (a worker's timer drives it there).
  const dt = app.lastFrame ? Math.min(net ? (document.hidden ? 2 : 1) : 0.1, (now - app.lastFrame) / 1000) : 0;
  if (app.fxWatch) watchFx(app.lastFrame ? now - app.lastFrame : 0);
  app.lastFrame = now;
  const s = app.session;
  app.panes?.check();
  if (app.layout === 'window' || fps.aim || fps.cross) paintFpsAim();
  // A station says hello, and hears the set-up, before her session is made.
  if (net?.station && net.session !== s) net.station.tick(dt, now);
  // The host tells every station how the muster stands now and then (a word lost on the way made good).
  if (net?.host && net.host.phase === 'muster') net.host.tick(dt);
  if (!s || (document.hidden && !app.panes?.shown() && !net)) return;
  app.frames++;
  pollPad(s);
  crewTick(s);
  // A station's clock is the host's; the host's world, referee and snapshots follow its own run.
  if (net?.station && net.session === s) { net.station.tick(dt, now); showHostClock(s); }
  else s.advance(dt);
  if (net?.host && net.session === s) net.host.tick(dt);
  if (app.voyage?.session === s) app.voyage.step(s);
  paintSextant(s);
  playFog(s);
  // The antenna turns in simulated time: it stops on pause and keeps pace at a time warp.
  const simNow = s.time + s.acc;
  const radarDt = app.radarSession === s ? Math.max(0, simNow - app.radarTime) : 0;
  app.radarSession = s; app.radarTime = simNow;
  // A panel in its own window is drawn whatever the page shows.
  const showEcdis = app.layout === 'bridge' || app.layout === 'ecdis' || fps.focus === 'ecdis' || !!app.panes?.isOut('ecdis');
  const showRadar = app.layout === 'bridge' || app.layout === 'radar' || fps.focus === 'radar' || !!app.panes?.isOut('radar');
  const targets = s.sensorTargets();
  app.sensorTargets = targets;
  // A selected track that has been associated with an AIS target is selected on the fused target.
  if (app.selected && !targets.some((t) => t.id === app.selected)) app.selected = targets.find((t) => t.ttId === app.selected)?.id ?? null;
  // What the displays show: the alerts still see every target.
  const view = app.targetFilter.apply(targets, app.selected);
  const shown = view.shown;
  app.shownTargets = shown;
  app.hiddenTargets = view.hidden;
  app.radarTargets = shown;
  app.radarHidden = view.hidden;
  // Symbols of dangerous or lost targets whose alert is unacknowledged flash at 1 Hz.
  const blink = (app.blink ??= new Set());
  blink.clear();
  if ((now / 500 | 0) % 2) {
    for (const a of app.lastAlerts ?? []) if (a.flashing) blink.add(String(a.id).replace(/^(cpa|lost|new)-/, ''));
    // A track shown as the AIS target it is paired with flashes as that target.
    if (blink.size) for (const t of app.sensorTargets) if (t.kind !== 'tt' && t.tt != null && blink.has(`tt${t.tt}`)) blink.add(t.id);
  }
  // The 3D console's ECDIS and radar (js/console-displays.js) copy the stations' pictures a few times a
  // second: drawn for them then when their stations are not on the page. The antenna turns every frame.
  const consoleOn = !!app.view3d?.consoleShown;
  app.consoleClock = consoleOn ? (app.consoleClock ?? 0) - dt : 0;
  const consoleDraw = consoleOn && app.consoleClock <= 0;
  if (consoleDraw) app.consoleClock = app.lite ? 0.4 : 0.2;
  const radarOn = showRadar || app.ecdis.state.overlay || consoleOn;
  if (radarOn) {
    const env = radarEnv(s);
    app.radar.update(radarDt, env);
    const trial = showRadar ? trialPicture(s, targets) : null;
    app.trial = trial;
    if (trial) { const o = $('#trial-out'); const txt = trial.danger ? `${trial.danger} dangerous` : 'none dangerous'; if (o.textContent !== txt) { o.textContent = txt; o.dataset.danger = String(trial.danger > 0); } }
    if (showRadar || consoleDraw) app.radar.draw({ own: s.own, sensors: s.sensors(), tracked: radarTargets(trial, shown), selected: app.selected, blink, vectorMin: app.ecdis.state.vectorMin, trial, shore: s.shore, zones: s.tt.zones, autoAcq: s.tt.auto });
  }
  paintFilterChips();
  // The alert clock stops with the run: at a pause, and for good once it has a result.
  if (!s.paused && !s.result) app.bamClock += dt;
  readoutClock -= dt;
  // The frame the run ends on is read at once: its alerts are the record's last.
  if (s.result && !s.recordClosed && !s.familiarise) readoutClock = 0;
  const list = readoutClock <= 0 ? app.bam.update(conditions(s, targets), app.bamClock) : null;
  if (list) {
    app.sound.update(list);
    if (!s.familiarise && !s.recordClosed) {
      noteAlerts(s.record, list, s.time, app.bamClock);
      // Closed once the result's own frame is in: the debrief's grades do not change after it.
      if (s.result) s.recordClosed = true;
    }
    speakNew(s);
    if ((app.coachClock = (app.coachClock ?? 0) + 0.2) >= 1) { app.coachClock = 0; coach(s, list); }
  }
  // The pilot boat's calls, on the status line as they come (and on the VHF's RT log when the set hears it).
  const said = s.pilot?.said;
  if (said && said.length !== (app.pilotSaid ?? 0)) {
    if (said.length > (app.pilotSaid ?? 0)) status(said.at(-1).text.replace(/^PILOT BOAT: /, 'Pilot boat: '), s.pilot.state === 'fell' ? 'warning' : 'info');
    app.pilotSaid = said.length;
  }
  paintLadder(s);
  if (app.lamps) {
    if (app.lamps.own.on) app.lamps.aim(lampAim());
    app.lamps.step(now / 1000, { own: s.own, day: s.options.daylight === 'night' ? 0 : 1, visM: (s.vis?.nm ?? 15) * 1852 });
  }
  if (showEcdis || consoleDraw) {
    app.ecdis.update(dt, { alerts: list ?? app.lastAlerts ?? [], radar: app.radar.overlay(atFix(s), app.ecdis.state.overlay), targets: shown, selected: app.selected, blink });
  } else app.radar.overlay(s.own, false);
  if (list) app.lastAlerts = list;
  // The sea trials panel: what to do now, her track and the figures, once a second.
  if (s.trials?.drill) paintTrials(s);
  // The emergency steering panel, with the readouts (js/emergency-steering.js).
  if (readoutClock <= 0) paintEmsteer(s);
  if (readoutClock <= 0 && s.emergency.on) paintEmergency(s);
  // The Identify panel: what is in the middle of the binoculars, a few times a second (js/identify.js).
  if (readoutClock <= 0 && s.identify?.on) paintIdentify(s);
  // The Signals panel and her manoeuvring light, with the readouts (js/signals.js).
  if (readoutClock <= 0 && s.signals) paintSignals(s);
  // Parallel indexing: the plan's lines on the radar leg by leg, and the drill's panel (js/pindex.js).
  if (readoutClock <= 0) { pindexTick(s); if (s.pindex?.on) paintPindex(s); }
  // The coastal navigation panel: the DR, the objects in sight, the lines taken (js/coastal.js).
  if (readoutClock <= 0 && s.coastal?.on) paintCoastal(s);
  if (readoutClock <= 0) { readoutClock = 0.2; updateConning(s, list); paintMob(s); sarNews(s); app.paintHeli?.(); paintAnchors(s); paintTugs(s); if (app.sounderOpen) app.sounderPanel.paint(); if (app.layout === 'gmdss') { app.satcPanel.paint(); app.navtexPanel.paint(); app.dscPanel.paint(); } paintGmdssPip(); if (app.net?.talk && !$('#vhf').hidden) paintAir(); if (showRadar) { paintRadarTarget(); paintRadarData(s, list ?? app.lastAlerts ?? []); } }
  if (app.layout === 'instructor' && net?.host) paintInstructor(false, now);
  // The view from her bridge goes with her ship (out of the exercise, or no longer on the overview).
  if (instructor.pov !== null && net?.host && (app.povClock = (app.povClock ?? 0) + dt) >= 1) {
    app.povClock = 0;
    if (!net.host.cards().some((c) => c.seat === instructor.pov && Number.isFinite(c.e))) watchShip(null);
  }
  // Each result is shown once; closing the dialog leaves the session as it ended.
  if (s.result && app.shownResult !== s.result) {
    app.shownResult = s.result;
    setPhase('ended');
    // Her run is over: her set stops transmitting and the microphone goes; the instructor's set still
    // hears the ships whose runs go on.
    if (app.net?.talk) { if (app.net.host) app.net.talk.micOff(); else app.net.talk.close(); paintAir(); }
    status(`${s.result.text} The run is over: ${app.net ? 'Debrief to review it.' : 'Debrief to review it, Run again or New session.'}`, s.result.kind === 'success' || s.result.kind === 'ended' ? 'info' : 'warning');
    if (s.result.kind === 'success' && s.mob.state === 'recovered' && app.view3d && !app.view3d.failed) {
      const ended = s;
      app.view3d.playRecovery(s).then(() => {
        if (app.session === ended && !document.querySelector('dialog[open]')) showDebrief();
      });
    } else if (app.net?.host && app.layout === 'instructor') {
      // The instructor's own run is over: her row of the debriefs shows it; Debrief opens hers.
      paintInstructor(true);
    } else {
      showDebrief();
    }
  }
}

/**
 * A quick-start link's session options, each checked against the setup form's choices: what is
 * not one of them is left at its default and named in `ignored`.
 */
function linkOptions(params, area) {
  const f = $('#setup-form');
  const choices = (name) => [...f.elements[name].options].map((o) => o.value);
  const opts = { ...SESSION_DEFAULTS, area, daylight: 'day', mode: 'training', seed: '', voice: params.has('voice') ? params.get('voice') !== 'off' : voicePref() };
  const ignored = [];
  for (const name of ['daylight', 'visibility', 'ais', 'loading', 'hull', 'mode', 'ship', 'density', 'sea', 'precip', 'drill', 'voyage', 'mob', 'sar', 'dwr', 'pilot', 'heli', 'anchor', 'berth', 'sounder', 'steer', 'emsteer', 'handover', 'compass', 'celestial', 'trials', 'identify', 'coastal', 'satc', 'navtex', 'dsc', 'vts', 'heavyweather', 'cyclone', 'signals', 'pindex', 'emergency']) {
    const v = params.get(name);
    if (v === null) continue;
    if (name === 'drill' && area !== 'imazu') { ignored.push(`drill=${v}`); continue; }
    if (name === 'dwr' && area !== 'dover') { ignored.push(`dwr=${v}`); continue; }
    if (name === 'voyage' && area !== 'med') { ignored.push(`voyage=${v}`); continue; }
    if (name === 'vts' && v !== 'off' && !VTS_AREAS.includes(area)) { ignored.push(`vts=${v}`); continue; }
    if (name === 'berth' && v !== 'off' && !BERTH_AREAS.includes(area)) { ignored.push(`berth=${v}`); continue; }
    if (name === 'celestial' && v !== 'off' && !OCEAN_AREAS.includes(area)) { ignored.push(`celestial=${v}`); continue; }
    if (name === 'compass' && v === 'amplitude' && !OCEAN_AREAS.includes(area)) { ignored.push(`compass=${v}`); continue; }
    if (name === 'heavyweather' && v !== 'off' && area !== 'ocean' && area !== 'med') { ignored.push(`heavyweather=${v}`); continue; }
    if (name === 'cyclone' && v !== 'off' && area !== 'ocean') { ignored.push(`cyclone=${v}`); continue; }
    if (name === 'signals' && v !== 'off' && !SIGNALS_AREAS.includes(area)) { ignored.push(`signals=${v}`); continue; }
    if (name === 'pindex' && v !== 'off' && !PINDEX_DRILL_AREAS.includes(area)) { ignored.push(`pindex=${v}`); continue; }
    if (name === 'coastal' && v !== 'off' && !COASTAL_AREAS.includes(area)) { ignored.push(`coastal=${v}`); continue; }
    if (choices(name).includes(v)) opts[name] = v;
    else ignored.push(`${name}=${v}`);
  }
  const seed = params.get('seed');
  if (seed !== null && seed !== '') {
    if (/^\d{1,10}$/.test(seed) && Number(seed) < 2 ** 32) opts.seed = seed;
    else ignored.push(`seed=${seed}`);
  }
  // ── Gulf of Izmit: ?passage= (js/areas/izmit.js), in that area only ──
  const passage = params.get('passage');
  if (passage !== null) {
    if (area === 'izmit' && Object.hasOwn(IZMIT_PASSAGES, passage)) opts.passage = passage;
    else ignored.push(`passage=${passage}`);
  }
  // ── end Gulf of Izmit ──
  return { opts, ignored };
}

/* ── Multiplayer (M15): the muster, and an exercise over the site's netplay ───────────── */

/** Whether this page's clock is its own: not at a station of a multiplayer exercise once it runs. */
const ownClock = () => !(app.net?.station && app.net.session && app.net.session === app.session);
/** On a sea whose frame moves (the Mediterranean, the open ocean) the clock is every ship's: time warp by their leave (js/net/warp.js). */
function sharedClock() {
  const n = app.net, link = n?.host ?? n?.station;
  return !!(link?.sharedClock && n.session && n.session === app.session);
}
/** Asks every ship for time warp ×`want` (×1: real time, at once). */
function askWarp(want) {
  const n = app.net, link = n?.host ?? n?.station, warped = app.session?.warpIndex > 0;
  if (!link || link.askWarp(want) === false) return;
  status(want > 1 ? `Time warp ×${want} asked for: it comes on once every ship has agreed.` : warped ? 'Real time: every ship is told.' : 'Real time already: your ask for time warp, or the one you were shown, is withdrawn.');
}
/** Another ship's ask for time warp, for her yes or no (null: none standing). */
function showWarpAsk(a) {
  const box = $('#warp-ask');
  if (!box) return;
  box.hidden = !a || !!a.mine;
  if (box.hidden) return;
  box.dataset.id = String(a.id);
  $('#warp-ask-text').textContent = `${a.by} asks for time warp ×${a.want}.`;
}
/** The fastest time warp (an index of WARPS): the link's, for the host of a multiplayer exercise. */
const warpLimit = () => {
  const link = app.net?.host ?? app.net?.station;
  return link?.maxWarp && app.net.session === app.session ? link.maxWarp() : (app.session?.warps ?? WARPS).length - 1;
};

/** The conditions the host sends its stations (codec SETUP_CHOICES), from the setup form. */
function netConditions(data) {
  const o = {};
  for (const key of Object.keys(SETUP_CHOICES)) if (data[key] !== undefined) o[key] = key === 'drill' ? Number(data[key]) || 1 : data[key];
  return o;
}

const SEAT_STATES = { human: 'On the bridge', bot: 'Steered by the host', out: 'Out of the exercise' };

/** The connection line: what netplay says, and which road the link is on. */
function netStatusText(net) {
  const road = net.link.transport?.kind === 'local' ? 'in this browser' : onRelays(net.link) ? 'via relays' : 'direct';
  return `${net.status ? `${net.status[0].toUpperCase()}${net.status.slice(1)} · ` : ''}Connected ${road}.`;
}

function watchLink(net) {
  const say = (m) => { net.status = String(m ?? ''); paintMuster(); };
  net.offs.push(net.link.on('net:status', say));
  net.offs.push(net.link.on('net:error', (m) => { say(m); status(`Multiplayer: ${m}`, 'warning'); }));
  net.offs.push(net.link.on('net:up', () => say('connected again')));
}

/** Opens a multiplayer exercise as its host (the instructor's station) and shows the muster. */
async function hostExercise(data, turn = app.netTurn) {
  status('Opening the exercise…');
  // The Mediterranean's area is the exercise's own, on its voyage: the host's world and her run share it.
  const own = data.area === 'med';
  let area = own ? null : app.areas.get(data.area);
  try {
    if (!area) { area = await loadArea(data.area, { voyage: data.voyage }); if (!own) app.areas.set(data.area, area); }
  } catch (err) {
    if (turn !== app.netTurn) return;
    status(`Chart failed to load: ${err.message}`, 'error');
    $('#setup').showModal();
    return;
  }
  // An area of the exercise's own that is not wanted after all: its tiles let go.
  const unwanted = () => { if (own) area.close?.(); };
  if (turn !== app.netTurn) { unwanted(); return; }
  let link;
  try { link = await hostRoom({ mode: data.net, onStatus: (m) => status(`Multiplayer: ${m}`) }); }
  catch (err) { unwanted(); if (turn === app.netTurn) { status(err.message, 'error'); $('#setup').showModal(); } return; }
  // Another session was started while the room opened: this one is not wanted.
  if (turn !== app.netTurn) { unwanted(); try { link.leave(); } catch { /* gone */ } return; }
  const seed = data.seed ? Number(data.seed) >>> 0 : (Math.random() * 2 ** 32) >>> 0;
  // As the VTS the instructor has no ship: a shore station, named for the area's centre where it has one.
  const vts = data.hostas === 'vts';
  const host = createNetHost(link, {
    area, areaId: data.area, seed, opts: netConditions(data),
    me: { ship: data.ship, loading: data.loading, name: data.name || (vts ? vtsName(data.area) ?? 'VTS' : 'Instructor'), vts }
  });
  const net = app.net = {
    host, link, code: link.code, mode: data.net, area, offs: [], seats: host.seats.public(), status: '',
    vtsLevel: vts ? (Object.hasOwn(VTS_LEVELS, data.vtslevel) ? data.vtslevel : VTS_DEFAULT_LEVEL) : null,
    opts: { ...data, seed: String(seed), emergency: 'off', heavyweather: 'off', mob: 'off', sar: 'off', pilot: 'off', anchor: 'off', sounder: 'off', satc: 'off', navtex: 'off', dsc: 'off', vts: 'off', cyclone: 'off' },
    want: { ship: data.ship, loading: data.loading, name: data.name ?? '' }
  };
  net.offs.push(host.on('seats', (list) => { net.seats = list; paintMuster(); fillWeatherWhere(); }));
  net.offs.push(host.on('note', (text) => status(text, 'warning')));
  net.offs.push(host.on('sar', (m) => hearOsc(m)));
  net.offs.push(host.on('bridge', onBridge));
  net.offs.push(host.on('warp-ask', showWarpAsk));
  net.offs.push(host.on('debrief', () => paintInstructor(true)));
  net.offs.push(host.on('vhf', (m) => hearVhf(m)));
  // The muster's words and the places locked (or a station let back): the muster shows them.
  net.offs.push(host.on('muster', () => paintMuster()));
  watchLink(net);
  // On the site's open lobby list or off it (the list itself takes it off when the exercise fills).
  net.offs.push(link.on('listing', () => paintMuster()));
  status(`Exercise ${net.code} open: share the code or the invite link, then Start exercise.`);
  showMuster();
}

/** The host starts the exercise: the instructor's ship's run, and every mustered trainee's. */
async function startNetExercise() {
  const net = app.net;
  if (!net?.host || net.host.phase !== 'muster') return;
  // Netplay never sees this exercise start, so its open lobby listing is taken off here; a shared sea's
  // stays on while it runs (strangers join it under way), marked so.
  if (!sharedSea(net)) net.link.listing?.stop('started');
  else net.link.listing?.set?.({ running: true });
  $('#muster').close();
  // The set-up's options with the weather as the instructor left it in the muster.
  await startSession({ ...net.opts, ...net.host.conditions }, { net: net.host.prepare(), area: sharedSea(net) ? net.area : null });
  if (app.net !== net) return;
  net.session = app.session;
  radioOn(net, app.session);
  net.host.begin(app.session);
  // The VTS watches the traffic from the instructor station, its radar and its ECDIS.
  if (net.vtsLevel) setLayout('instructor');
  paintMuster();
}

/** Joins a multiplayer exercise as a ship's station and shows the muster until the host starts it. */
async function joinExercise(data, turn = app.netTurn) {
  status('Joining the exercise…');
  let link;
  try { link = await joinRoom(data.room, { mode: data.net, onStatus: (m) => status(`Multiplayer: ${m}`) }); }
  catch (err) { if (turn === app.netTurn) { status(err.message, 'error'); $('#setup').showModal(); } return; }
  const code = roomCode(link.code ?? data.room);
  // Her rejoin key for this exercise, kept in the tab: back after a reload, her ship is hers again.
  let keys = {};
  try { keys = await rejoinKeys(code); } catch (err) { console.warn('[net] rejoin key', err); }
  // Another session was started while she joined: this one is not wanted.
  if (turn !== app.netTurn) { try { link.leave(); } catch { /* gone */ } return; }
  // Aboard a ship already in the exercise as one of her crew: `name` is hers (or any's, left blank).
  const crew = data.crew === 'helm' || data.crew === 'oow' ? data.crew : null;
  const station = createNetStation(link, { ship: data.ship, loading: data.loading, name: crew ? data.name ?? '' : data.name || 'Trainee', crew, ...keys });
  const net = app.net = { station, link, code, mode: data.net, offs: [], seats: [], status: '', voice: data.voice, want: { ship: data.ship, loading: data.loading, name: crew ? '' : data.name ?? '' } };
  net.offs.push(station.on('seats', (list) => { net.seats = list; paintMuster(); }));
  net.offs.push(station.on('setup', (m) => { net.setup = m; net.placeKey = placeKey(net); net.condKey = JSON.stringify(m.opts); paintMuster(); paintPick(net, true); }));
  // In the muster the instructor's set-up again: her place asked for (or kept), or the conditions changed.
  net.offs.push(station.on('place', (m) => {
    net.setup = m;
    const key = placeKey(net), cond = JSON.stringify(m.opts);
    if (key !== net.placeKey) {
      const s = station.seat;
      status(station.crew ? `You are the ${CREW_TEXT[station.crew].toLowerCase()} aboard ${s.name}.` : `Your ship: ${s.name}, ${OWN_SHIPS[s.ship]?.label ?? s.ship}.`);
    } else if (cond !== net.condKey) status('The instructor has changed the conditions.');
    net.placeKey = key;
    net.condKey = cond;
    paintMuster();
    paintPick(net, true);
  }));
  net.offs.push(station.on('start', (x) => stationStart(net, x)));
  net.offs.push(station.on('refused', (text) => { leaveNet(); status(text, 'error'); $('#setup').showModal(); }));
  net.offs.push(station.on('note', (text) => status(text)));
  net.offs.push(station.on('muster', () => paintMuster()));
  net.offs.push(station.on('bridge', onBridge));
  net.offs.push(station.on('warp-ask', showWarpAsk));
  net.offs.push(station.on('vhf', (m) => hearVhf(m)));
  net.offs.push(station.on('sar', (m) => hearOsc(m)));
  // Her run is over from outside (the host's end, or the host gone): the debrief shows it.
  net.offs.push(station.on('ended', (text) => { net.status = text; paintMuster(); }));
  net.offs.push(station.on('revived', () => runGoesOn(net)));
  net.offs.push(station.on('down', (text) => {
    net.status = `the instructor's station is not answering (${text})`;
    status(`Multiplayer: ${net.status}.`, 'warning');
    paintMuster();
  }));
  watchLink(net);
  status(`Joined exercise ${net.code}: waiting for the instructor to start it.`);
  showMuster();
}

/** The host started the exercise: a station's run, with the host's set-up, her seat's ship and its start. */
async function stationStart(net, { setup, seat, net: n }) {
  if (app.net !== net) return;
  const opts = {
    ...SESSION_DEFAULTS, ...setup.opts, drill: String(setup.opts.drill ?? 1), area: setup.area, seed: String(setup.seed), voyage: setup.vy,
    heavyweather: 'off',
    cyclone: 'off',
    ship: seat.ship, loading: seat.loading, emergency: 'off', mob: 'off', sar: 'off', pilot: 'off', anchor: 'off', sounder: 'off', satc: 'off', navtex: 'off', dsc: 'off', vts: 'off', voice: net.voice
  };
  const was = app.session;
  await startSession(opts, { net: n, still: () => app.net === net });
  // The exercise ended, refused her or was left while her chart loaded: no run was made for it (nor is
  // the run of any exercise she joined since touched).
  if (app.net !== net) return;
  // Her chart failed to load: no run of hers to attach (startSession said why).
  if (!app.session || app.session === was) { leaveNet(); return; }
  const s = app.session;
  // Her debrief's summary goes to the instructor's table once her run is over.
  // A ship she takes over under way far off: her chart ready round her first (a shared sea's).
  const area = app.area;
  net.station.attach(s, { summary: () => debriefSummary(s), prepare: (lat, lon) => (area.basin?.readyLL?.(lat, lon) ? true : area.prepareAt?.(lat, lon) ?? true) });
  net.session = s;
  radioOn(net, s);
  setPhase('run');
  if ($('#muster').open) $('#muster').close();
  paintMuster();
}

// ---- A bridge team (js/net/crew.js): the master, the helmsman and the officer of the watch ----

/** This station's role on her ship's bridge ('master', 'helm', 'oow'), or null out of a multiplayer exercise. */
function crewRole() {
  const n = app.net;
  if (!n || (!n.host && !n.station)) return null;
  return n.station?.crew ?? 'master';
}

/** The roles aboard this station's ship beyond her master. */
function crewAboard() {
  const n = app.net;
  if (!n) return [];
  const mine = n.host ? n.host.mine?.seat : n.station?.seat?.seat;
  return n.seats.find((x) => x.seat === mine)?.crew ?? [];
}

/** A word or an order on this ship's bridge, through the host. */
function bridgeSend(o) {
  const n = app.net;
  return !!(n && (n.host ? n.host.order(o) : n.station.order(o)));
}

/**
 * Whether this station may move the wheel or the engines itself (`kind`: 'helm', 'mode', 'turn', 'tiller',
 * 'limit' or 'engine'). A master with a helmsman aboard gives the order instead; what is not her role's is
 * refused, with a word why.
 */
function crewGate(kind, v) {
  const role = crewRole();
  if (!role) return true;
  const aboard = crewAboard();
  if (kind === 'engine') {
    if (role === 'master') return true;
    status('The engines are the master\'s: report to him.', 'warning');
    return false;
  }
  if (role === 'helm') { app.net.station?.holdWheel(); return true; }
  if (role === 'master' && !aboard.includes('helm')) return true;
  if (role === 'master') {
    const s = app.session, o = app.crewOrdered ?? {};
    let order = null;
    if (kind === 'helm') order = { kind: 'helm', v: Math.max(-RUDDER_MAX, Math.min(RUDDER_MAX, Math.round(v))) };
    else if (kind === 'mode') order = { kind: 'mode', v };
    else if (kind === 'turn' && s) order = { kind: 'set', v: Math.round(norm360((o.set ?? s.steering.setHeading) + v)) % 360 };
    if (order) giveOrder(order);
    else status('The helmsman has the wheel: give him a helm order.', 'warning');
    return false;
  }
  status(aboard.includes('helm') ? 'The wheel is the helmsman\'s.' : 'The wheel is the master\'s.', 'warning');
  return false;
}

/** A key's order on a bridge with a team: whether it goes on to the ship here (see `crewGate`). */
function crewKeyGate(action, step) {
  const role = crewRole();
  if (!role || (!HELM_ACTIONS.includes(action) && !ENGINE_ACTIONS.includes(action))) return true;
  if (ENGINE_ACTIONS.includes(action)) return crewGate('engine');
  if (action === 'hand' || action === 'nfu' || action === 'auto') return true;   // steerMode() asks
  const s = app.session, o = app.crewOrdered ?? {};
  const side = action === 'port' ? -1 : action === 'stbd' ? 1 : 0;
  const ordering = role === 'master' && crewAboard().includes('helm');
  const mode = ordering ? (o.mode ?? s.steering.mode) : s.steering.mode;
  if (side && mode === 'auto') return crewGate('turn', side * step);
  if (side && mode === 'nfu' && !ordering) return crewGate('tiller', side);
  if (side) return crewGate('helm', (ordering ? o.helm ?? Math.round(s.own.helm ?? 0) : s.own.helm ?? 0) + side * step);
  if (action === 'midships') return crewGate('helm', 0);
  if (action === 'hardPort') return crewGate('helm', -RUDDER_MAX);
  if (action === 'hardStbd') return crewGate('helm', RUDDER_MAX);
  return crewGate('limit');
}

/** The master's order to the helmsman: keys held or a slider dragged give the one it comes to. */
function giveOrder(order) {
  const o = app.crewOrdered ??= {};
  o[order.kind] = order.v;
  o.mode = order.kind === 'helm' ? 'hand' : order.kind === 'set' ? 'auto' : order.v;
  const text = orderWords(order, RUDDER_MAX);
  status(`To the helmsman: ${text}`);
  clearTimeout(app.crewOrderTimer);
  app.crewOrderTimer = setTimeout(() => { if (bridgeSend(order)) bridgeLog('master', text); }, 250);
}

/** A word heard on this ship's bridge: the helmsman's wheel (run here, on the master's station), an order, or a report. */
function onBridge(o) {
  const s = app.session, role = crewRole();
  if (o.kind === 'word') { bridgeLog(o.from, o.text); return; }
  if (!s || s.result) return;
  if (o.from === 'helm' && role === 'master') {
    const st = s.steering;
    if (o.kind === 'mode') { if (st.mode !== o.v) st.setMode(o.v); }
    else if (o.kind === 'helm') { if (st.mode !== 'hand') st.setMode('hand'); s.setHelm(o.v); $('#helm').value = String(o.v); }
    else if (o.kind === 'set') { if (st.mode !== 'auto') st.setMode('auto'); st.turnBy(((o.v - st.setHeading + 540) % 360) - 180); }
    else if (o.kind === 'tiller') st.tiller = o.v;
    readoutClock = 0;
    return;
  }
  if (o.from === 'master' && role === 'helm') {
    app.helmOrders.give(o, s.time);
    bridgeLog('master', orderWords(o, RUDDER_MAX));
    paintBridgeTeam();
  }
}

/**
 * Each frame, on a helmsman's station: her wheel goes to her master's (where the ship is run), and an order
 * of his she has carried out is reported back.
 */
function crewTick(s) {
  if (crewRole() !== 'helm' || s.result) return;
  const st = s.steering, was = app.helmSent;
  const now = { mode: st.mode, helm: Math.round(s.own.helm ?? 0), set: Math.round(st.setHeading ?? 0) % 360, tiller: st.tiller };
  // Her wheel as her master's report put it (his already): nothing to send back. Unless her own hand moved
  // it since her last frame: that stood over his reports (js/net/session.js holdWheel), however long ago.
  const moved = app.net.station?.wheelMoved() ?? false;
  const followed = s.followN !== app.followN && !moved;
  app.followN = s.followN;
  if (was && !followed) {
    if (now.mode !== was.mode) bridgeSend({ kind: 'mode', v: now.mode });
    if (now.mode === 'hand' && (now.helm !== was.helm || now.mode !== was.mode)) bridgeSend({ kind: 'helm', v: now.helm });
    if (now.mode === 'auto' && (now.set !== was.set || now.mode !== was.mode)) bridgeSend({ kind: 'set', v: now.set });
    if (now.mode === 'nfu' && now.tiller !== was.tiller) bridgeSend({ kind: 'tiller', v: now.tiller });
  }
  app.helmSent = now;
  const done = app.helmOrders?.check(s.own, st, s.time);
  if (done) {
    const said = reportWords(done, RUDDER_MAX);
    bridgeSend({ kind: 'word', text: said });
    bridgeLog('helm', said);
    paintBridgeTeam();
  }
}

/** The OOW's report on the target picked on the radar or the ECDIS: who, where and how close she comes. */
function reportTarget() {
  const t = app.sensorTargets.find((x) => x.id === app.selected) ?? app.sensorTargets.find((x) => x.ttId === app.selected);
  if (!t) { status('Pick a target on the radar or the ECDIS first.', 'warning'); return; }
  const rows = Object.fromEntries(targetData(t));
  const who = rows.NAME && rows.NAME !== '—' ? rows.NAME : rows.TT ? `Target ${rows.TT}` : 'Target';
  const text = [who, rows.BRG && `bearing ${rows.BRG}`, rows.RNG && `range ${rows.RNG}`, rows.CPA && `CPA ${rows.CPA}`, rows.TCPA && `TCPA ${rows.TCPA}`].filter(Boolean).join(', ');
  if (bridgeSend({ kind: 'word', text })) bridgeLog(crewRole(), text);
}

/** The search and rescue drill's last known position, as the MRCC's relay gives it: where and when (UTC). */
function sarLkpText(s) {
  const a = s.sarDrill?.alert;
  if (!a) return '';
  const [lat, lon] = s.projection.toLatLon(a.lkp.e, a.lkp.n);
  return `${formatLat(lat, 1)} ${formatLon(lon, 1)} at ${utcText((s.utc0 ?? 0) + a.lkp.t).slice(0, 5)} UTC`;
}

/** The search and rescue drill's news (js/sar-drill.js): the MRCC's relay, and what found it first. */
function sarNews(s) {
  const d = s.sarDrill;
  if (!d?.news.length) return;
  for (const n of d.news.splice(0)) {
    if (n.kind === 'alert') {
      const text = `MAYDAY RELAY from the MRCC: ${d.sc.what}, last known position ${sarLkpText(s)}. All ships in the vicinity keep a sharp lookout, assist and report.`;
      if (!s.familiarise) s.record.event(s.time, 'note', text);
      status(app.mode === 'training' ? `${text} The ECDIS's SAR planner takes the relay's position (ALERT).` : text, 'warning');
    } else if (n.kind === 'detected') {
      const where = `bearing ${String(Math.round(n.brg) % 360).padStart(3, '0')}°, ${n.rangeNm.toFixed(1)} NM`;
      const text = n.sensor === 'eye' ? `Lookout: ${d.sc.label} in sight, ${where}.` : d.sc.kind === 'sart' ? `Radar: a SART's twelve dots, ${where}.` : `Radar: a small echo, ${where}: ${d.sc.label}?`;
      if (!s.familiarise) s.record.event(s.time, 'note', text);
      // The lookout reports; the radar is hers to watch, told only in training.
      if (n.sensor === 'eye' || app.mode === 'training') status(text, 'warning');
    } else if (n.text) status(n.text, 'info');
  }
}

/** Her own ship's seat id on the exercise's link (js/net/codec.js `seatId`), or null (the VTS, or none). */
function mySeatId() {
  const net = app.net;
  if (!net || !app.session) return null;
  if (net.host) return net.host.vts ? null : seatId(net.host.mine.seat);
  return net.station?.seat ? seatId(net.station.seat.seat) : null;
}

/** The ships in the exercise for the On-Scene Coordinator's assignment: hers and every bridge's, { id, name, e, n }; null solo. */
function sarShips() {
  const s = app.session, me = mySeatId();
  if (me === null || s.result) return null;
  const out = [{ id: me, name: s.own.spec.name, e: s.own.e, n: s.own.n }];
  for (const t of s.targets()) {
    const id = t.ship.seat !== undefined ? seatId(t.ship.seat) : seatOf(t.id) !== null ? t.id : null;
    if (id !== null && id !== me) out.push({ id, name: t.ship.spec?.name ?? `Ship ${id}`, e: t.e, n: t.n });
  }
  return out;
}

/** The On-Scene Coordinator's assignment, on her ECDIS: every ship's sub-area, and her own. */
function hearOsc(m) {
  const me = mySeatId(), names = new Map((sarShips() ?? []).map((x) => [x.id, x.name]));
  const name = (id) => names.get(id) ?? (id === m.osc ? 'OSC' : `Ship ${-10 - id + 1}`);
  app.ecdis.setSarAssigned(m, { name, me });
  const i = m.ids.indexOf(me);
  if (m.osc === me) status(`Search assignment ${m.no} sent to ${m.ids.length} ship${m.ids.length === 1 ? '' : 's'}: on the ECDIS's SAR panel.`, 'info');
  else if (i >= 0) status(`${name(m.osc)}, On-Scene Coordinator: your search area is ${i + 1} of ${m.ids.length}, track spacing ${(m.spacingM / 1852).toFixed(1)} NM. ECDIS SAR: MY AREA loads it as the route.`, 'warning');
  else status(`${name(m.osc)} is On-Scene Coordinator: search assignment ${m.no}.`, 'info');
}

/** The bridge's words, last few: who said what. */
function bridgeLog(from, text) {
  const log = app.bridgeWords ??= [];
  log.push({ from: from ?? 'master', text });
  if (log.length > 5) log.shift();
  paintBridgeTeam();
}

/** The bridge team's strip: shown on a bridge with a team, with the helmsman's order standing. */
function paintBridgeTeam() {
  const box = $('#bridge-team');
  if (!box) return;
  const role = crewRole(), aboard = crewAboard();
  const on = !!role && (role !== 'master' || aboard.length > 0);
  box.hidden = !on;
  if (!box.dataset.wired) {
    box.dataset.wired = '1';
    $('#bridge-say').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const input = ev.target.elements.say, text = input.value.trim();
      if (text && bridgeSend({ kind: 'word', text })) { bridgeLog(crewRole(), text); input.value = ''; }
    });
    $('[data-bridge-report]').addEventListener('click', reportTarget);
  }
  // Displays not the role's are off; the one shown is one of hers.
  const allowed = on ? crewLayouts(role, aboard) : null;
  for (const b of document.querySelectorAll('[data-layout-btn]')) b.disabled = !!allowed && !allowed.includes(b.dataset.layoutBtn);
  if (!on) return;
  if (allowed && app.layout && !allowed.includes(app.layout)) setLayout(allowed[0]);
  box.dataset.role = role;
  $('#bridge-role').textContent = `${CREW_TEXT[role]}${aboard.length ? ` · aboard: ${['master', ...aboard].filter((r) => r !== role).map((r) => CREW_TEXT[r]).join(', ')}` : ''}`;
  $('[data-bridge-report]').hidden = role !== 'oow';
  const standing = role === 'helm' ? app.helmOrders?.standing : null;
  $('#bridge-standing').hidden = !standing;
  if (standing) $('#bridge-standing').textContent = `Order: ${standing.text}`;
  const html = (app.bridgeWords ?? []).map((w) => `<li><b>${esc(CREW_TEXT[w.from] ?? w.from)}</b> ${esc(w.text)}</li>`).join('');
  const log = $('#bridge-log');
  if (log.innerHTML !== html) { log.innerHTML = html; log.scrollTop = log.scrollHeight; }
}

/** Leaves the multiplayer exercise (the host's leaving ends it for every station). */
function leaveNet() {
  const net = app.net;
  if (!net) return;
  app.net = null;
  net.talk?.close();
  net.talk = null;
  paintAir();
  for (const off of net.offs.splice(0)) off();
  if (app.layout === 'instructor') setLayout('bridge');
  resetVhf();
  net.link.listing?.stop('left');
  (net.host ?? net.station).close();
  // A shared sea's area the host's run never took up (left in the muster): its tiles let go.
  if (sharedSea(net) && net.area !== app.area) net.area.close?.();
  try { net.link.leave(); } catch (err) { console.warn('[net] leave', err); }
  // A run that was the exercise's is over where it is: alone, with no referee, it can't go on (the
  // debrief still has it).
  if (net.session && !net.session.result) net.session.end('You left the multiplayer exercise.');
  paintMuster();
}

function showMuster() {
  paintMuster();
  if (!$('#muster').open) $('#muster').showModal();
}

/** The station's pause button shows the host's clock. */
function showHostClock(s) {
  const b = $('#btn-pause'), t = s.paused ? 'Paused' : 'Pause';
  if (b.textContent !== t) { b.textContent = t; b.setAttribute('aria-pressed', String(s.paused)); }
}

/** The muster dialog and the app bar's chip: the code, the connection, and who is in the exercise. */
function paintMuster() {
  const net = app.net, chip = $('#net-chip');
  document.documentElement.dataset.net = net ? (net.host ? 'host' : 'station') : 'off';
  document.documentElement.dataset.vts = net?.vtsLevel ? '1' : '0';
  for (const b of document.querySelectorAll('[data-layout-btn="instructor"]')) b.hidden = !net?.host;
  for (const b of document.querySelectorAll('[data-layout-btn]')) if (b.dataset.layoutBtn !== 'instructor') b.hidden = !!net?.vtsLevel && !VTS_LAYOUTS.includes(b.dataset.layoutBtn);
  $('#btn-vhf').hidden = !net?.session;
  paintBridgeTeam();
  chip.hidden = !net;
  if (!net) { if ($('#muster').open) $('#muster').close(); return; }
  // (The VTS's seat is ashore: no ship.)
  const ships = net.seats.filter((x) => x.state !== 'out' && x.role !== 'vts').length;
  chip.textContent = `${net.code} · ${ships} ${ships === 1 ? 'ship' : 'ships'}`;
  $('#muster-code').textContent = net.code;
  $('#muster-status').textContent = netStatusText(net);
  const mine = net.host ? net.host.mine.seat : net.station.seat?.seat;
  // In the muster: who is ready (the instructor's own ship aside), and the instructor's hand on each trainee.
  const mustering = net.host ? net.host.phase === 'muster' && !net.host.ended : !net.session && !net.setup?.on && !!net.station.seat;
  const handOn = !!net.host && mustering;
  $('#muster-ready-col').hidden = !mustering;
  $('#muster-hand-col').hidden = !handOn;
  $('#muster-roster').innerHTML = net.seats.map((x) => `
    <tr data-seat="${x.seat}" data-state="${x.state}"${x.seat === mine ? ' data-mine="1"' : ''}${handOn && net.hand?.seat === x.seat ? ' data-hand="1"' : ''}>
      <td>${x.seat}</td><td>${esc(x.name)}${x.seat === mine ? ` (you${crewRole() && crewRole() !== 'master' ? `, ${CREW_TEXT[crewRole()].toLowerCase()}` : ''})` : ''}</td><td>${esc(OWN_SHIPS[x.ship]?.label ?? x.ship)}</td>
      <td class="mono">${x.mmsi}</td><td class="mono">${esc(x.call)}</td><td>${x.role === 'instructor' ? 'Instructor' : x.role === 'vts' ? 'VTS' : 'Trainee'}${x.crew?.length ? ` · ${x.crew.map((r) => CREW_TEXT[r]).join(', ')}` : ''}</td>
      ${mustering ? `<td class="muster-rd">${readyText(x)}</td>` : ''}
      ${handOn ? `<td>${x.role === 'ship' && x.state === 'human' ? `<button type="button" class="muster-arrange" data-arrange="${x.seat}">Arrange</button>` : ''}</td>` : ''}
      <td>${SEAT_STATES[x.state] ?? esc(x.state)}</td>
    </tr>`).join('');
  const setup = net.host ? { area: net.opts.area, opts: netConditions(net.opts) } : net.setup;
  const area = setup && AREA_LIST.find((a) => a.id === setup.area);
  $('#muster-brief').textContent = setup
    ? `${area?.label ?? setup.area}: ${setup.opts.density ?? '—'} traffic, ${VISIBILITY[setup.opts.visibility]?.label ?? '—'}, ${SEA_STATES[setup.opts.sea]?.label ?? '—'} sea, ${setup.opts.daylight === 'night' ? 'night' : 'day'}, ${setup.opts.mode === 'assessment' ? 'assessment' : 'training'} mode.`
    : 'Waiting for the instructor\'s set-up…';
  $('#muster-start').hidden = !net.host || net.host.phase !== 'muster';
  // An instructor can always start: the button says how many have not marked themselves ready.
  if (net.host && net.host.phase === 'muster') {
    const n = net.host.notReady(), t = n ? `Start exercise (${n} not ready)` : 'Start exercise';
    if ($('#muster-start').textContent !== t) $('#muster-start').textContent = t;
  }
  $('#muster-wait').hidden = !net.station || !!net.session;
  // Strangers can join an Internet exercise only, and only while it musters.
  $('#muster-list-row').hidden = !listable(net);
  // While the list loads the box stays as ticked.
  if (!net.listingBusy) $('#muster-list').checked = !!net.link.listing;
  $('#muster-list').disabled = !!net.listingBusy;
  paintMusterHand(net, mustering);
  paintPick(net);
}

/** Who aboard a ship in the roster has marked herself ready: her master, and each of her crew. */
function readyText(x) {
  if (x.role !== 'ship' || x.state !== 'human') return '—';
  const mark = (on, who) => `<span data-ready="${on ? 1 : 0}">${who}${on ? 'ready' : 'not yet'}</span>`;
  if (!x.crew?.length) return mark(x.ready, '');
  return [mark(x.ready, 'Master '), ...x.crew.map((r) => mark(x.crewReady?.includes(r), `${CREW_TEXT[r]} `))].join(' · ');
}

/**
 * The muster arranged live: the station's ready mark, the places locked, the instructor's hand on a trainee
 * and those he sent out, and a word in the muster (shown as text, never as markup).
 */
function paintMusterHand(net, mustering) {
  const host = net.host, station = net.station;
  const ready = $('#muster-ready');
  ready.hidden = !station || !mustering;
  if (station && mustering) {
    const on = station.readyAsked ?? station.ready;
    ready.setAttribute('aria-pressed', String(on));
    const t = on ? 'Ready: take it back' : 'I am ready';
    if (ready.textContent !== t) ready.textContent = t;
  }
  const locked = host ? host.locked : !!station.muster.locked;
  $('#muster-lock-row').hidden = !host || !mustering;
  if (host) $('#muster-lock').checked = locked;
  $('#muster-locked').hidden = !station || !mustering || !locked;
  // The sent-out list, each with a way back.
  const out = host && mustering ? host.sentOut : [];
  const so = $('#muster-sent-out');
  so.hidden = !out.length;
  const soKey = out.map((x) => `${x.id}:${x.name}`).join('|');
  if (so.dataset.key !== soKey) {
    so.dataset.key = soKey;
    so.innerHTML = out.length ? `Sent out: ${out.map((x) => `<b>${esc(x.name)}</b> <button type="button" data-let-back="${x.id}">Let her back</button>`).join(' ')}` : '';
  }
  // The instructor's hand: on the trainee whose Arrange he pressed, while her ship is in the muster.
  if (net.hand && !(host && mustering && net.seats.some((s) => s.seat === net.hand.seat && s.state === 'human' && s.role === 'ship'))) net.hand = null;
  $('#muster-hand').hidden = !net.hand;
  if (net.hand) paintHand(net);
  // A word in the muster.
  $('#muster-talk').hidden = !mustering;
  if (mustering) paintLines(net);
}

/** The muster's lines: built as text nodes (a station's words are never markup), afresh only when they change. */
function paintLines(net) {
  const m = net.host ? net.host.muster : net.station.muster;
  const list = $('#muster-lines');
  const key = m.lines.length ? `${m.lines[0].n}-${m.lines.at(-1).n}` : '';
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  const me = net.host ? (net.host.vts ? 'VTS' : 'Instructor') : musterName(net);
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
  list.replaceChildren(...m.lines.map((l) => {
    const li = document.createElement('li');
    const from = document.createElement('span');
    from.className = 'muster-from';
    from.textContent = `${l.from}: `;
    li.append(from, document.createTextNode(l.text));
    if (l.from === me) li.dataset.mine = '1';
    return li;
  }));
  if (atEnd) list.scrollTop = list.scrollHeight;
}

/** The station's name as the muster's lines give it (her ship's, and her place aboard as one of her crew). */
function musterName(net) {
  const s = net.station?.seat;
  if (!s) return '';
  return net.station.crew ? `${s.name}, ${CREW_TEXT[net.station.crew].toLowerCase()}` : s.name;
}

/** The instructor's hand: the stations aboard the ship he chose (her master, her crew) and the places to give. */
function paintHand(net) {
  const ship = net.seats.find((s) => s.seat === net.hand.seat);
  const who = $('#muster-hand-who');
  const stations = [['master', `${ship.name}, master`], ...(ship.crew ?? []).map((r) => [r, `${ship.name}, ${CREW_TEXT[r].toLowerCase()}`])];
  const whoHtml = stations.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  if (who.dataset.html !== whoHtml) { who.innerHTML = whoHtml; who.dataset.html = whoHtml; who.value = stations.some(([v]) => v === net.hand.role) ? net.hand.role : 'master'; }
  net.hand.role = who.value;
  const role = who.value;
  // Her own ship (as she has it, or another), or aboard any other ship with a person on her bridge.
  const places = [['own', role === 'master' ? 'Master of her own ship' : 'Master of a ship of her own']];
  for (const s of net.seats) {
    if (s.state !== 'human' || s.role === 'vts' || (role === 'master' && s.seat === ship.seat)) continue;
    for (const r of ['helm', 'oow']) if (!(s.seat === ship.seat && r === role)) places.push([`${r}:${s.seat}`, `${CREW_TEXT[r]} aboard ${s.name}`]);
  }
  const place = $('#muster-hand-place');
  const html = places.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  if (place.dataset.html !== html) {
    const was = place.value;
    place.innerHTML = html; place.dataset.html = html;
    place.value = places.some(([v]) => v === was) ? was : 'own';
  }
  if (net.hand.fresh) {
    net.hand.fresh = false;
    $('#muster-hand-ship').value = role === 'master' ? ship.ship : 'container';
    $('#muster-hand-loading').value = role === 'master' ? ship.loading ?? 'loaded' : 'loaded';
    $('#muster-hand-name').value = role === 'master' ? ship.name : '';
  }
  for (const el of document.querySelectorAll('#muster-hand [data-hand-own]')) el.hidden = place.value !== 'own';
}

/** The instructor opens his hand on the trainee in seat `seat` (or closes it). */
function arrange(seat) {
  const net = app.net;
  if (!net?.host) return;
  net.hand = seat === null || net.hand?.seat === seat ? null : { seat, role: 'master', fresh: true };
  paintMuster();
  if (net.hand) $('#muster-hand-who').focus();
}

/** The instructor moves the station chosen in his hand to the place chosen for her. */
function handMove() {
  const net = app.net, hand = net?.hand;
  if (!net?.host || !hand) return;
  const ship = net.seats.find((s) => s.seat === hand.seat);
  const [kind, no] = $('#muster-hand-place').value.split(':');
  const h = kind === 'own'
    ? { ship: $('#muster-hand-ship').value, loading: $('#muster-hand-loading').value, name: $('#muster-hand-name').value.trim() }
    : { crew: kind, name: net.seats.find((s) => s.seat === Number(no))?.name ?? '' };
  const who = $('#muster-hand-who').selectedOptions[0]?.textContent ?? ship?.name ?? 'She';
  const why = net.host.moveStation(`${hand.seat}:${hand.role}`, h);
  if (why) { status(why, 'warning'); return; }
  status(`${who}: moved.`);
  net.hand = null;
  paintMuster();
}

/** The instructor sends the station chosen in his hand out of the exercise. */
function handOut() {
  const net = app.net, hand = net?.hand;
  if (!net?.host || !hand) return;
  const name = net.host.sendOut(`${hand.seat}:${hand.role}`);
  if (!name) { status('That station is no longer in the muster.', 'warning'); return; }
  status(`${name} is out of this exercise: Let her back to have her join again.`);
  net.hand = null;
  paintMuster();
}

/** A line said in the muster, from the box under its lines. */
function sayInMuster() {
  const net = app.net, box = $('#muster-say');
  const text = box.value.trim();
  if (!net || !text) return;
  const said = net.host ? net.host.chat(text) : net.station.chat(text);
  if (said) box.value = '';
}

/** Her place as the host last said it (to tell her when it changes). */
const placeKey = (net) => { const s = net.station?.seat; return s ? `${net.station.crew ?? ''}:${s.seat}:${s.ship}:${s.loading}:${s.name}` : ''; };

/**
 * The muster's place and conditions: her ship (type, loading, name) or a place aboard another as one of her
 * crew, and for the instructor the exercise's conditions, until it starts. `force`: the controls as the
 * exercise has them now, over what she has chosen and not yet asked for.
 */
function paintPick(net, force = false) {
  const host = net.host, station = net.station;
  const mustering = host ? host.phase === 'muster' && !host.ended : !net.session && !net.setup?.on;
  const mine = host ? host.mine : station.seat;
  const show = mustering && !!mine && mine.role !== 'vts' && !net.vtsLevel;
  $('#muster-place-box').hidden = !show;
  $('#muster-conds').hidden = !(host && mustering && !net.vtsLevel);
  if (host && mustering) for (const el of document.querySelectorAll('#muster-conds [data-cond]')) {
    if (net.opts[el.dataset.cond] !== undefined && (force || document.activeElement !== el)) el.value = net.opts[el.dataset.cond];
  }
  if (!show) return;
  const role = host ? null : station.crew;
  // Her own ship, or a place aboard a ship with a person on her bridge (the instructor's too).
  const places = [['own', 'Master of my own ship']];
  if (!host) {
    for (const s of net.seats) {
      if (s.state !== 'human' || s.role === 'vts' || (!role && s.seat === mine.seat)) continue;
      for (const r of ['helm', 'oow']) places.push([`${r}:${s.seat}`, `${CREW_TEXT[r]} aboard ${s.name}`]);
    }
  }
  const place = $('#muster-place');
  const html = places.map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
  const was = place.value;
  if (place.dataset.html !== html) { place.innerHTML = html; place.dataset.html = html; if (!force && net.pickDirty) place.value = was; }
  if (force || !net.pickDirty || !place.value) {
    net.pickDirty = false;
    place.value = role ? `${role}:${mine.seat}` : 'own';
    const own = role ? net.want : mine;
    $('#muster-ship').value = own.ship ?? net.want.ship;
    $('#muster-loading').value = own.loading ?? net.want.loading;
    $('#muster-name').value = role ? net.want.name ?? '' : mine.name;
  }
  for (const el of document.querySelectorAll('#muster-place-box [data-own]')) el.hidden = place.value !== 'own';
  place.disabled = !!host;
  // Her ask on its way, or the places locked by the instructor: her place stays as it is.
  const busy = !!station?.picking || !!station?.muster.locked;
  for (const el of document.querySelectorAll('#muster-place-box :is(select, input, button)')) if (el !== place) el.disabled = busy;
  if (!host) place.disabled = busy;
}

/** Asks for the place she has chosen in the muster (the instructor's own ship: done at once). */
function askPlace() {
  const net = app.net;
  if (!net) return;
  const [kind, no] = $('#muster-place').value.split(':');
  const own = { ship: $('#muster-ship').value, loading: $('#muster-loading').value, name: $('#muster-name').value.trim() };
  if (net.host) {
    if (!net.host.setMine({ ...own, name: own.name || net.host.mine.name })) return;
    Object.assign(net.opts, { ship: own.ship, loading: own.loading, name: net.host.mine.name });
    net.want = { ...own, name: net.host.mine.name };
    net.pickDirty = false;
    status(`Your ship: ${net.host.mine.name}, ${OWN_SHIPS[own.ship]?.label ?? own.ship}.`);
    paintMuster();
    return;
  }
  let asked = false;
  if (kind === 'own') { net.want = own; asked = net.station.repick(own); }
  else {
    const s = net.seats.find((x) => x.seat === Number(no));
    asked = !!s && net.station.repick({ crew: kind, name: s.name });
  }
  if (!asked) return;
  net.pickDirty = false;
  status('Asking the instructor for that place…');
  paintMuster();
}

/** The instructor changes a condition in the muster: every station is told. */
function setCondition(el) {
  const net = app.net;
  if (!net?.host) return;
  const patch = { [el.dataset.cond]: el.value };
  if (net.host.setConditions(patch)) { Object.assign(net.opts, patch); status('Conditions changed: every station has them.'); }
  paintMuster();
  paintPick(net, true);
}

/** A sea whose frame moves with each ship (the Mediterranean, js/net/frame.js): its lobby stays open while it runs. */
const sharedSea = (net) => !!net?.host && !!net.area?.scenario?.rebases;
const listable = (net) => !!net?.host && net.mode === 'auto' && (net.host.phase === 'muster' || (sharedSea(net) && !net.host.ended));

/** Puts the host's exercise on the site's open lobby list, or takes it off. */
async function listExercise(on) {
  const net = app.net;
  if (!listable(net)) return;
  if (!on) {
    net.link.listing?.stop('hidden');
    status(`Exercise ${net.code} is off the open lobbies: only the code gets in now.`);
    return;
  }
  net.listingBusy = true;
  paintMuster();
  try {
    // A shared sea's listing stays when every seat is taken ("Full"), and says once it is under way.
    const shared = sharedSea(net);
    const listing = await listRoom(net.link, { area: net.opts.area, name: net.host.listName || net.opts.name || 'Instructor', keepFull: shared, running: shared && net.host.phase === 'run' });
    // Started or left while the list loaded: not listed after all.
    if (app.net !== net || !listable(net)) { listing?.stop(app.net === net ? 'started' : 'left'); return; }
    // Started while the list's code loaded: under way after all; and its first word has the seats a
    // stranger could not have (one kept for a trainee who dropped).
    if (shared) listing?.set?.({ running: net.host.phase === 'run', taken: net.host.seats.taken() });
    if (listing) status(shared ? `Exercise ${net.code} is in the site's open lobbies while it runs.` : `Exercise ${net.code} is in the site's open lobbies until it starts.`);
  } catch (err) {
    if (app.net === net) status(err.message, 'warning');
  } finally {
    net.listingBusy = false;
    if (app.net === net) paintMuster();
  }
}

function bindMuster() {
  $('#muster-start').addEventListener('click', () => startNetExercise());
  // Her place and the conditions: the same lists as the set-up's.
  const f = $('#setup-form');
  $('#muster-ship').innerHTML = f.elements.ship.innerHTML;
  $('#muster-loading').innerHTML = f.elements.loading.innerHTML;
  for (const el of document.querySelectorAll('#muster-conds [data-cond]')) {
    if (el.dataset.cond !== 'daylight') el.innerHTML = f.elements[el.dataset.cond].innerHTML;
    el.addEventListener('change', () => setCondition(el));
  }
  for (const el of document.querySelectorAll('#muster-place-box :is(select, input)')) {
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => { if (app.net) app.net.pickDirty = true; if (app.net) paintPick(app.net); });
  }
  $('#muster-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); askPlace(); } });
  $('#muster-apply').addEventListener('click', askPlace);
  // The muster arranged live: her ready mark, a word said, the instructor's hand, the places locked.
  $('#muster-hand-ship').innerHTML = f.elements.ship.innerHTML;
  $('#muster-hand-loading').innerHTML = f.elements.loading.innerHTML;
  $('#muster-ready').addEventListener('click', () => {
    const st = app.net?.station;
    if (!st) return;
    if (st.setReady(!(st.readyAsked ?? st.ready))) paintMuster();
  });
  $('#muster-say-form').addEventListener('submit', (e) => { e.preventDefault(); sayInMuster(); });
  $('#muster-lock').addEventListener('change', (e) => {
    const net = app.net;
    if (!net?.host?.lock(e.target.checked)) return;
    status(e.target.checked ? 'Places locked: trainees keep the place they have.' : 'Places free: trainees may change places again.');
    paintMuster();
  });
  $('#muster-roster').addEventListener('click', (e) => {
    const b = e.target.closest('[data-arrange]');
    if (b) arrange(Number(b.dataset.arrange));
  });
  $('#muster-sent-out').addEventListener('click', (e) => {
    const b = e.target.closest('[data-let-back]');
    if (!b || !app.net?.host) return;
    const x = app.net.host.sentOut.find((s) => s.id === Number(b.dataset.letBack));
    if (x && app.net.host.letBack(x.id)) status(`${x.name} may join the exercise again.`);
    paintMuster();
  });
  for (const id of ['#muster-hand-who', '#muster-hand-place']) {
    $(id).addEventListener('change', () => { if (app.net?.hand) { app.net.hand.role = $('#muster-hand-who').value; if (id === '#muster-hand-who') app.net.hand.fresh = true; paintMuster(); } });
  }
  $('#muster-hand-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handMove(); } });
  $('#muster-hand-move').addEventListener('click', handMove);
  $('#muster-hand-out').addEventListener('click', handOut);
  $('#muster-hand-done').addEventListener('click', () => arrange(null));
  $('#muster-close').addEventListener('click', () => $('#muster').close());
  $('#muster-list').addEventListener('change', (e) => listExercise(e.target.checked));
  $('#muster-leave').addEventListener('click', () => {
    const host = !!app.net?.host;
    if (host && app.net.seats.length > 1 && !confirm('Leave the exercise? It ends for every station.')) return;
    leaveNet();
    status('You left the multiplayer exercise.');
    $('#setup').showModal();
  });
  $('#muster-copy').addEventListener('click', async () => {
    const net = app.net;
    if (!net) return;
    const link = inviteLink(net.code, net.mode);
    try { await navigator.clipboard.writeText(link); status(`Invite link copied: ${link}`); }
    catch { status(`Invite link: ${link}`); }
  });
  $('#net-chip').addEventListener('click', () => showMuster());
  // The site's games window asks a framed game to pause when it is minimised: a solo run does;
  // a multiplayer exercise runs on (its clock is not this page's alone).
  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin || ev.data?.type !== 'game-pause') return;
    if (!app.net && app.session && !app.session.paused) pause(true);
  });
  // A hidden page gets no animation frames, and its own timers slow to one a second and less: a
  // worker's timer keeps a multiplayer exercise going there (the page's, where workers fail).
  const hiddenFrame = () => { if (app.net && document.hidden) frame(); };
  try {
    const ticker = new Worker(new URL('./net/ticker.js', import.meta.url));
    ticker.onmessage = hiddenFrame;
    ticker.postMessage(250);
  } catch (err) {
    console.warn('[net] ticker', err);
    setInterval(hiddenFrame, 250);
  }
}

/* ── Instructor station ───────────────────────────────────────────────── */

const instructor = { mapAt: -Infinity, panelAt: -Infinity, selected: null, cardsKey: '', tableKey: '', own: null, placing: null, targetsKey: '', pov: null };

/**
 * The instructor's eye on a trainee's bridge (`seat`, or null for his own): the 3D window from her ship,
 * with a bar that says whose it is. His radar, ECDIS and conning stay his own ship's.
 */
function watchShip(seat) {
  const host = app.net?.host;
  const card = seat === null || !host ? null : host.cards().find((c) => c.seat === seat && !c.mine);
  if (seat !== null && (!card || !app.view3d || app.view3d.failed)) {
    status(!card ? 'She is not in the exercise.' : 'The 3D window is off on this station: no view from her bridge.', 'warning');
    return;
  }
  instructor.pov = card ? card.seat : null;
  // (Her ship has the traffic's own id in the host's world; her seat's is the wire's.)
  app.view3d?.watch(card ? host.world.shipOf(card.seat)?.id ?? null : null);
  $('#pov-bar').hidden = !card;
  if (card) {
    $('#pov-name').textContent = `From the bridge of ${card.name}`;
    if (app.layout !== 'window' && app.layout !== 'bridge') setLayout('window');
    status(`You see what ${card.name}'s bridge sees. Esc or Back: your own station.`);
  }
  paintInstructor(true);
}

/** The instructor has put her ship back at a start (a respawn): her run goes on, its debrief put away. */
function runGoesOn(net) {
  const s = app.session;
  if (app.net !== net || !s || s.result) return;
  app.shownResult = null;
  if ($('#result').open) $('#result').close();
  setPhase('run');
  status('The instructor has put you back at a start: your run goes on, on the autopilot.', 'warning');
  // A station's set closed with her run (the host's only lost its microphone): on the air again.
  if (net.station) radioOn(net, s);
  paintAir();
}

/**
 * The instructor's station (layout 5, the host's): the overview at 10 Hz and the panel at 4 Hz, or at
 * once (`force`) after something the instructor did or a debrief that came.
 */
function paintInstructor(force = false, now = performance.now()) {
  const net = app.net, host = net?.host;
  if (!host || app.layout !== 'instructor') return;
  const s = app.session;
  let cards = null;
  if (force || now - instructor.mapAt >= 100) {
    instructor.mapAt = now;
    cards = host.cards();
    app.overview ??= createOverview($('#overview'));
    app.overview.draw({ area: net.area, cards, traffic: net.session ? s?.traffic?.ships ?? [] : [], targets: host.targets(), objects: host.objects(), selected: instructor.selected });
  }
  if (!force && now - instructor.panelAt < 250) return;
  instructor.panelAt = now;
  cards ??= host.cards();
  const run = host.phase === 'run', ended = host.ended;
  const mineOver = !!(net.session && s === net.session && s.result);

  // The exercise's time is the world's: it runs on after her own run is over.
  $('#ov-time').textContent = clock(run ? host.world?.time ?? s?.time ?? 0 : 0);
  $('#ov-clock-state').textContent = !run ? 'Muster: Start exercise when the ships are in.' : ended ? 'Exercise ended.'
    : mineOver ? 'Your run is over: the world runs on.' : s?.paused ? 'Paused.' : `Time warp ×${s?.warps[s.warpIndex] ?? 1}.`;
  const clockOff = !run || ended || mineOver;
  for (const b of document.querySelectorAll('[data-ov]')) b.disabled = clockOff;
  const pb = $('[data-ov="pause"]');
  if (pb) pb.textContent = s?.paused && !clockOff ? 'Resume' : 'Pause';
  $('#ov-weather button[type="submit"]').disabled = ended;
  $('#ov-end').disabled = !run || ended;
  $('#ov-end').textContent = ended ? 'Exercise ended' : 'End exercise';

  // The cards: made again when a seat comes, goes or changes; else their readouts are written in.
  // (Her passage made: on a voyage's cards only; null for every card in free sailing.)
  const voyaging = cards.some((c) => c.made !== null && c.made !== undefined);
  const key = `${voyaging}|` + cards.map((c) => `${c.seat}:${c.state}:${c.name}:${c.ship}`).join('|');
  const list = $('#ov-cards');
  if (key !== instructor.cardsKey) {
    instructor.cardsKey = key;
    list.innerHTML = cards.map((c) => `
      <li class="ov-card" data-seat="${c.seat}" data-state="${esc(c.state)}"${c.mine ? ' data-mine="1"' : ''}>
        <div class="ov-card-head">
          <button type="button" class="ov-pick" data-pick="${c.seat}" aria-pressed="false" title="Show her on the overview">${esc(c.name)}${c.mine ? ' (you)' : ''}</button>
          <span class="ov-type">${esc(OWN_SHIPS[c.ship]?.label ?? c.ship)}</span>
          <span class="ov-state" data-k="state"></span>
        </div>
        <dl class="ov-read mono">
          <dt>HDG</dt><dd data-k="hdg"></dd><dt>SOG</dt><dd data-k="sog"></dd><dt>COG</dt><dd data-k="cog"></dd>
          <dt>Rudder</dt><dd data-k="rudder"></dd><dt>Engine</dt><dd data-k="telegraph"></dd><dt>Steering</dt><dd data-k="steering"></dd>
          <dt>UKC</dt><dd data-k="ukc"></dd>${voyaging ? '<dt>Passage</dt><dd data-k="made"></dd>' : ''}
          <dt>Faults</dt><dd data-k="faults"></dd>
        </dl>
        <div class="ov-ship">
          <button type="button" data-pov="${c.seat}" title="See what her bridge sees: the 3D window from her bridge"${c.mine ? ' hidden' : ''}>View</button>
          <button type="button" data-move="${c.seat}" title="Then click the overview where she should be: on her heading, at her speed, on the autopilot">Move</button>
          <button type="button" data-respawn="${c.seat}" title="Back to a start, stopped; a run a grounding, a collision or leaving the area ended goes on">Respawn</button>
        </div>
        <div class="ov-mob">
          <button type="button" data-mob="${c.seat}" data-side="-1" title="Man overboard from her port side">MOB port</button>
          <button type="button" data-mob="${c.seat}" data-side="1" title="Man overboard from her starboard side">MOB stbd</button>
        </div>
        <div class="ov-fault">
          <select data-fault-pick="${c.seat}" aria-label="Fault to inject on ${esc(c.name)}">${FAULT_MENU.map((f) => `<option value="${f.value}">${esc(f.label)}</option>`).join('')}</select>
          <button type="button" data-fault="${c.seat}" title="Put the fault on her: her bridge has its alarm (a spoofed fix gives none)">Inject</button>
          <button type="button" data-fault-clear="${c.seat}" title="Clear every fault on her (a blackout restores itself)">Clear</button>
        </div>
        <div class="ov-fault ov-pilot">
          <select data-pilot-pick="${c.seat}" aria-label="Order to ${esc(c.name)}'s pilot boat">${PILOT_ORDER_MENU.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select>
          <button type="button" data-pilot="${c.seat}" title="Give the order to her pilot boat: her bridge hears it on the VHF">Order</button>
        </div>
      </li>`).join('') || '<li class="ov-none">No ships yet.</li>';
  }
  for (const c of cards) {
    const el = list.querySelector(`[data-seat="${c.seat}"]`);
    if (!el) continue;
    const r = cardReadout(c);
    for (const dd of el.querySelectorAll('[data-k]')) { const v = r[dd.dataset.k]; if (dd.textContent !== v) dd.textContent = v; }
    const mob = canMob(c, { run, ended });
    for (const b of el.querySelectorAll('[data-mob]')) b.disabled = !mob;
    const can = canFault(c, { run, ended });
    for (const b of el.querySelectorAll('[data-fault], [data-fault-clear], [data-fault-pick]')) b.disabled = !can;
    el.querySelector('[data-fault-clear]').disabled = !can || !c.faults?.length;
    for (const b of el.querySelectorAll('[data-pilot], [data-pilot-pick]')) b.disabled = !can && !(c.mine && run && !ended);
    // Moved while her run goes on, put back at a start once it is over; seen from her bridge while she sails.
    const live = run && !ended && (c.mine || c.state === 'human' || c.state === 'out');
    el.querySelector('[data-move]').disabled = !live || !!c.over;
    el.querySelector('[data-respawn]').disabled = !live;
    const pov = el.querySelector('[data-pov]');
    pov.disabled = !run || c.mine || !Number.isFinite(c.e);
    pov.setAttribute('aria-pressed', String(instructor.pov === c.seat));
    const pick = el.querySelector('[data-pick]');
    pick.setAttribute('aria-pressed', String(c.seat === instructor.selected));
    el.dataset.selected = c.seat === instructor.selected ? '1' : '0';
  }

  // The targets: one row each, made again when one comes or goes; course and speed written in.
  const targets = host.targets();
  const tlist = $('#ov-targets');
  const tkey0 = targets.map((t) => `${t.id}:${t.name}`).join('|');
  if (tkey0 !== instructor.targetsKey) {
    instructor.targetsKey = tkey0;
    tlist.innerHTML = targets.map((t) => `
      <li class="ov-target" data-target="${t.id}">
        <span class="ov-target-name">${esc(t.name)}</span> <span class="ov-type">${esc(targetLabel(t.type))}${t.status === TARGET_SIGNALS[t.type]?.[0] ? '' : ` · ${esc(signalLabel(t.status))}`}</span>
        <span class="mono" data-k="order"></span>
        <span class="mono ov-target-now" data-k="now"></span>
        <span class="ov-target-act">
          <button type="button" data-tgt="steer" data-id="${t.id}" title="Her course and speed from the form above">Steer</button>
          <button type="button" data-tgt="move" data-id="${t.id}" title="Then click where she should be">Move</button>
          <button type="button" data-tgt="remove" data-id="${t.id}">Remove</button>
        </span>
      </li>`).join('');
  }
  const course3 = (d) => String(Math.round(d) % 360).padStart(3, '0');
  for (const t of targets) {
    const row = tlist.querySelector(`[data-target="${t.id}"]`);
    if (!row) continue;
    const el = row.querySelector('[data-k="order"]'), now = row.querySelector('[data-k="now"]');
    const v = `${course3(t.course)}° ${t.kn.toFixed(1)} kn`;
    if (el.textContent !== v) el.textContent = v;
    // What she is doing when it is not what she was told: turning, at the shore, or held by the traffic.
    const off = Math.abs(((t.heading - t.course + 540) % 360) - 180) > 2 || Math.abs(t.sog - t.kn) > 0.3;
    const w = off ? `making ${course3(t.heading)}° ${t.sog.toFixed(1)} kn` : '';
    if (now.textContent !== w) now.textContent = w;
  }
  const canTarget = run && !ended;
  // A placing ends with the run, or with the target she was for.
  const pl = instructor.placing;
  if (pl && (!canTarget || (pl.what === 'move' && !targets.some((t) => t.id === pl.id)) || (pl.what === 'ship' && !cards.some((c) => c.seat === pl.seat)))) {
    instructor.placing = null;
    if (canTarget) status(pl.what === 'ship' ? 'That ship has left the exercise.' : 'That target has left the exercise.', 'warning');
  }
  // The drifting objects: one row each, with where it is now.
  const objs = host.objects();
  const olist = $('#ov-objects');
  const okey = objs.map((o) => o.id).join('|');
  if (okey !== instructor.objectsKey) {
    instructor.objectsKey = okey;
    olist.innerHTML = objs.map((o) => `
      <li class="ov-target" data-object="${o.id}">
        <span class="ov-target-name">${esc(FLOTSAM_KINDS[o.kind].label)}</span>
        <span class="mono" data-k="at"></span>
        <span class="ov-target-act"><button type="button" data-obj="remove" data-id="${o.id}">Remove</button></span>
      </li>`).join('');
  }
  for (const o of objs) {
    const el = olist.querySelector(`[data-object="${o.id}"] [data-k="at"]`);
    const v = `${(Math.hypot(o.e - s.own.e, o.n - s.own.n) / 1852).toFixed(1)} NM from you`;
    if (el && el.textContent !== v) el.textContent = v;
  }
  if ((pl?.what === 'object' || pl?.what === 'fleet') && !canTarget) instructor.placing = null;
  for (const b of document.querySelectorAll('#ov-target button, #ov-targets button, #ov-object button, #ov-objects button')) b.disabled = !canTarget;
  const note = instructor.placing ? (instructor.placing.id ? 'Click where she should be.' : 'Click the overview where she should be.')
    : `${targets.length} of ${MAX_TARGETS} · ${objs.length} of ${FLOTSAM_GUIDE.max} objects`;
  if ($('#ov-target-note').textContent !== note) $('#ov-target-note').textContent = note;
  $('#overview').dataset.placing = instructor.placing ? '1' : '0';

  // The debriefs: the instructor's own from this page, the trainees' as they come.
  if (mineOver && instructor.own?.result !== s.result) instructor.own = { result: s.result, sum: debriefSummary(s) };
  else if (!mineOver) instructor.own = null;
  const rows = debriefTable(cards, host.debriefs, instructor.own);
  const tkey = rows.map((r) => `${r.seat}:${r.state}:${r.done}:${r.name}`).join('|');
  if (force || tkey !== instructor.tableKey) {
    instructor.tableKey = tkey;
    const mark = (p) => (p === true ? '✓' : p === false ? '✗' : '–');
    $('#ov-debrief').innerHTML = rows.map((r) => `
      <tr data-seat="${r.seat}" data-done="${r.done ? 1 : 0}"${r.kind ? ` data-kind="${esc(r.kind)}"` : ''}>
        <th scope="row">${esc(r.name)}${r.mine ? ' (you)' : ''}</th>
        <td title="${esc(r.text)}">${esc(r.result)}</td><td class="mono">${r.time}</td><td class="mono">${r.distance}</td>
        <td class="mono">${r.closest}</td><td class="mono">${r.minUkc}</td>
        <td>${r.criteria.length ? `<details><summary>${r.score}</summary><ul>${r.criteria.map((c) => `<li data-pass="${c.pass}">${mark(c.pass)} ${esc(c.label)}: ${esc(c.value)}</li>`).join('')}</ul></details>` : r.score}</td>
      </tr>`).join('') || '<tr><td colspan="7">No ships yet.</td></tr>';
  }
}

/** The weather form shows the conditions as they are now. */
function fillWeather() {
  const host = app.net?.host, f = $('#ov-weather');
  if (!host || !f) return;
  const c = host.conditions;
  for (const name of ['visibility', 'sea', 'precip']) if (c[name]) f.elements[name].value = c[name];
  fillWeatherWhere();
}

/** On a shared sea the weather may be round one ship: hers, and whoever sails into it. */
function fillWeatherWhere() {
  const host = app.net?.host, f = $('#ov-weather');
  if (!host || !f) return;
  const at = f.elements.at, was = at.value;
  at.closest('label').hidden = !host.sharedClock;
  at.innerHTML = `<option value="">Every ship</option>${(app.net.seats ?? []).filter((x) => x.state === 'human').map((x) => `<option value="${x.seat}">Round ${esc(x.name)}</option>`).join('')}`;
  if ([...at.options].some((o) => o.value === was)) at.value = was;
}

function bindInstructor() {
  const f = $('#ov-weather');
  for (const [name, table] of [['visibility', VISIBILITY], ['sea', SEA_STATES], ['precip', PRECIP]]) {
    f.elements[name].innerHTML = Object.entries(table).map(([id, v]) => `<option value="${id}">${esc(v.label)}</option>`).join('');
  }
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const host = app.net?.host;
    if (!host) return;
    const patch = { visibility: f.elements.visibility.value, sea: f.elements.sea.value, precip: f.elements.precip.value };
    const at = host.sharedClock && f.elements.at.value !== '' ? Number(f.elements.at.value) : null;
    const where = at === null ? 'for every ship' : `round ${f.elements.at.selectedOptions[0]?.textContent.replace(/^Round /, '') ?? 'her'} (${REGION_GUIDE.nm} nm)`;
    if (host.weather(patch, at === null ? {} : { seat: at })) {
      status(`Weather changed ${where}: ${VISIBILITY[patch.visibility].label}; sea ${SEA_STATES[patch.sea].label.toLowerCase()}; ${PRECIP[patch.precip].name.toLowerCase()}.`);
    } else status('That weather could not be set.', 'warning');
  });
  const tf = $('#ov-target');
  tf.elements.type.innerHTML = TARGET_TYPES.map((t) => `<option value="${t}">${esc(targetLabel(t))}</option>`).join('');
  const targetOrder = () => ({ type: tf.elements.type.value, status: tf.elements.status.value, course: Number(tf.elements.course.value), kn: Number(tf.elements.kn.value) });
  // Her signals by her type; not under command or restricted, a slow top speed.
  const signals = () => {
    const type = tf.elements.type.value, was = tf.elements.status.value;
    tf.elements.status.innerHTML = TARGET_SIGNALS[type].map((st) => `<option value="${st}">${esc(signalLabel(st))}</option>`).join('');
    if (TARGET_SIGNALS[type].includes(was)) tf.elements.status.value = was;
    tf.elements.kn.max = String(targetMaxKn(type, tf.elements.status.value));
  };
  tf.elements.type.addEventListener('change', signals);
  tf.elements.status.addEventListener('change', signals);
  signals();
  $('#pov-back').addEventListener('click', () => { watchShip(null); setLayout('instructor'); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !instructor.placing && instructor.pov !== null && !document.querySelector('dialog[open]')) { watchShip(null); setLayout('instructor'); return; }
    if (ev.key !== 'Escape' || !instructor.placing) return;
    status(instructor.placing.what === 'ship' ? 'Not moved.' : instructor.placing.what === 'object' ? 'Nothing put in the sea.' : 'No target placed.');
    instructor.placing = null;
    paintInstructor(true);
  });
  const of = $('#ov-object');
  of.elements.kind.innerHTML = [...Object.entries(FLOTSAM_KINDS), ...Object.entries(FLOTSAM_GROUPS)].map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  of.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!app.net?.host) return;
    instructor.placing = { what: 'object', kind: of.elements.kind.value };
    const what = (FLOTSAM_KINDS[of.elements.kind.value] ?? FLOTSAM_GROUPS[of.elements.kind.value]).label.replace(/ \(.*\)$/, '').toLowerCase();
    const fixed = FLOTSAM_GROUPS[of.elements.kind.value]?.parts || FLOTSAM_KINDS[of.elements.kind.value]?.fixed;
    status(`Click the overview where the ${what} should ${fixed ? 'be' : 'drift from'} (Esc: not now).`);
    paintInstructor(true);
  });
  // A fishing fleet: trawlers on the target form's course, at the click.
  $('#ov-fleet').addEventListener('click', () => {
    if (!app.net?.host || !tf.elements.course.reportValidity()) return;
    instructor.placing = { what: 'fleet', course: Number(tf.elements.course.value) || 0 };
    status(`Click the overview where the fishing fleet should be: ${FLEET.n} trawlers (Esc: not now).`);
    paintInstructor(true);
  });
  tf.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!app.net?.host) return;
    instructor.placing = { what: 'add', ...targetOrder() };
    status('Click the overview where the target should be (Esc: not now).');
    paintInstructor(true);
  });
  $('#instructor-panel').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    const host = app.net?.host;
    if (!b || !host || b.disabled) return;
    if (b.dataset.obj) {
      const r = host.object('remove', Number(b.dataset.id));
      if (!r.ok) status(r.why, 'warning');
      else status('The object is out of the sea.');
    } else if (b.dataset.tgt) {
      const id = Number(b.dataset.id), name = host.targets().find((t) => t.id === id)?.name ?? 'The target';
      if (b.dataset.tgt === 'move') { instructor.placing = { what: 'move', id }; status(`Click the overview where ${name} should be (Esc: not now).`); }
      else if (b.dataset.tgt === 'steer' && !tf.reportValidity()) return;
      else {
        const o = targetOrder();
        const r = b.dataset.tgt === 'steer' ? host.target('steer', id, o) : host.target('remove', id);
        if (!r.ok) status(r.why, 'warning');
        else status(b.dataset.tgt === 'steer' ? `${name}: course ${String(o.course).padStart(3, '0')}°, ${o.kn} kn.` : `${name} is out of the exercise.`);
      }
    } else if (b.dataset.ov) order(b.dataset.ov);
    else if (b.dataset.move) {
      const seat = Number(b.dataset.move);
      const name = host.cards().find((c) => c.seat === seat)?.name ?? 'her';
      instructor.placing = { what: 'ship', seat };
      status(`Click the overview where ${name} should be (Esc: not now).`);
    } else if (b.dataset.respawn) {
      const seat = Number(b.dataset.respawn);
      const name = host.cards().find((c) => c.seat === seat)?.name ?? 'her';
      const r = host.move(seat, {}, { respawn: true });
      if (!r.ok) status(r.why, 'warning');
      else { status(`${name} is back at a start, stopped, on the autopilot.`); if (host.cards().find((c) => c.seat === seat)?.mine) runGoesOn(app.net); }
    } else if (b.dataset.pov) {
      const seat = Number(b.dataset.pov);
      if (instructor.pov === seat) watchShip(null);
      else watchShip(seat);
    } else if (b.dataset.mob) {
      const seat = Number(b.dataset.mob), side = Number(b.dataset.side) < 0 ? -1 : 1;
      const name = host.cards().find((c) => c.seat === seat)?.name ?? 'her';
      if (host.mob(seat, side)) status(`Man overboard from ${name}, ${side < 0 ? 'port' : 'starboard'} side: her bridge has the alarm.`, 'warning');
      else status(`No man overboard from ${name} now: her run is over, or one is already in the water.`, 'warning');
    } else if (b.dataset.fault || b.dataset.faultClear) {
      const seat = Number(b.dataset.fault ?? b.dataset.faultClear);
      const name = host.cards().find((c) => c.seat === seat)?.name ?? 'her';
      if (b.dataset.faultClear) {
        if (host.fault(seat, 'all', { clear: true })) status(`Faults on ${name} cleared.`);
        else status(`No faults can be cleared on ${name} now.`, 'warning');
      } else {
        const pick = FAULT_MENU.find((f) => f.value === b.parentElement.querySelector('[data-fault-pick]')?.value) ?? FAULT_MENU[0];
        if (host.fault(seat, pick.fault, { ...pick.opts })) status(`${pick.label} on ${name}.`, 'warning');
        else status(`No fault on ${name} now: her run is over.`, 'warning');
      }
    } else if (b.dataset.pilot) {
      const seat = Number(b.dataset.pilot);
      const name = host.cards().find((c) => c.seat === seat)?.name ?? 'her';
      const order = b.parentElement.querySelector('[data-pilot-pick]')?.value;
      const label = PILOT_ORDER_MENU.find(([v]) => v === order)?.[1] ?? order;
      if (host.pilot(seat, order)) status(`Pilot boat for ${name}: ${label.toLowerCase()}.`);
      else status(`The pilot boat for ${name} cannot take that now.`, 'warning');
    } else if (b.dataset.pick) {
      const seat = Number(b.dataset.pick);
      const focused = app.overview?.focusIfOffscreen?.(seat);
      instructor.selected = !focused && instructor.selected === seat ? null : seat;
    } else if (b.id === 'ov-end') {
      if (!confirm('End the exercise for every ship? Each run is over and its debrief comes back here.')) return;
      if (host.end()) { app.net.link.listing?.stop('ended'); status('You ended the exercise: the debriefs come in.'); }
    } else return;
    paintInstructor(true);
  });
  const ovCanvas = $('#overview');
  ovCanvas.addEventListener('pointermove', (ev) => {
    if (instructor.placing) { delete ovCanvas.dataset.over; return; }
    const r = ovCanvas.getBoundingClientRect();
    const hit = app.overview?.pickMarker?.(ev.clientX - r.left, ev.clientY - r.top);
    if (hit != null) ovCanvas.dataset.over = 'marker';
    else delete ovCanvas.dataset.over;
  });
  ovCanvas.addEventListener('pointerleave', () => { delete ovCanvas.dataset.over; });
  ovCanvas.addEventListener('click', (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const host = app.net?.host, p = instructor.placing;
    if (p && host) {
      const at = app.overview?.toWorld(ev.clientX - r.left, ev.clientY - r.top);
      const res = !at ? { ok: false, why: 'Not yet: the overview is not drawn.' }
        : p.what === 'ship' ? host.move(p.seat, at)
        : p.what === 'object' ? host.object('add', { kind: p.kind, e: at.e, n: at.n, heading: Math.random() * 360 })
        : p.what === 'fleet' ? addFleet(host, at, p)
        : p.what === 'add' ? host.target('add', { type: p.type, status: p.status, e: at.e, n: at.n, course: p.course, kn: p.kn }) : host.target('move', p.id, at);
      if (res.ok && p.what === 'object') {
        instructor.placing = null;
        const g = FLOTSAM_GROUPS[p.kind];
        const k = FLOTSAM_KINDS[p.kind];
        status(g?.parts ? `The wreck is on the bottom, ${FLOTSAM_KINDS.wreck.overM} m of water over it; its emergency wreck marking buoy is moored by it (Al.Bu.Y).`
          : g ? `${res.n} pieces of wreckage are in the sea: the current and the wind drift them.`
          : k.fixed ? `The ${k.label.replace(/ \(.*\)$/, '').toLowerCase()} is in place.`
          : k.cell ? `The ${k.label.replace(/ \(.*\)$/, '').toLowerCase()} is out: the wind moves it, and a ship in it has its ${k.cell.visibility ? 'fog' : 'heavy rain and gusts'}.`
          : `The ${k.label.toLowerCase()} is in the sea: the current and the wind drift it.`);
      } else if (res.ok && p.what === 'fleet') {
        instructor.placing = null;
        status(`A fishing fleet of ${res.n} is in the exercise, ${String(p.course).padStart(3, '0')}° (trawling ${FLEET.trawlKn} kn, fishing ${FLEET.fishKn} kn).`);
      } else if (res.ok && p.what === 'ship') {
        instructor.placing = null;
        status(`${host.cards().find((c) => c.seat === p.seat)?.name ?? 'She'} is where you put her, on the autopilot.`);
      } else if (res.ok) {
        instructor.placing = null;
        const name = host.targets().find((t) => t.id === res.id)?.name ?? 'The target';
        status(p.what === 'add' ? `${name} is in the exercise: ${String(p.course).padStart(3, '0')}°, ${p.kn} kn.` : `${name} is where you put her.`);
      } else status(res.why, 'warning');
      paintInstructor(true);
      return;
    }
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    const markerSeat = app.overview?.pickMarker?.(x, y) ?? null;
    if (markerSeat !== null) {
      app.overview.focus(markerSeat);
      instructor.selected = markerSeat;
      delete ovCanvas.dataset.over;
    } else {
      instructor.selected = app.overview?.pick(x, y) ?? null;
    }
    paintInstructor(true);
    if (instructor.selected != null) $(`#ov-cards [data-seat="${instructor.selected}"]`)?.scrollIntoView({ block: 'nearest' });
  });
}

/* ── VHF ──────────────────────────────────────────────────────────────── */

/** IMO Standard Marine Communication Phrases for a passage among other ships, offered for a call. */
const SMCP = Object.freeze([
  'What are your intentions? Over.',
  'I am altering my course to starboard. Over.',
  'I am altering my course to port. Over.',
  'I am reducing my speed. Over.',
  'I am stopping my engines. Over.',
  'I will pass astern of you. Over.',
  'Do not cross ahead of me. Over.',
  'Keep clear of me. Over.',
  'Received, understood. Over.',
  'Stand by on this channel. Over.'
]);
/** The calls kept in the log. */
const VHF_LOG = 60;
/** A ship's voice calls go in the VHF window at most once in this long (ms). */
const VOICE_LOG_MS = 3000;
const vhf = { unread: 0, sentAt: -Infinity, voiceAt: new Map() };

/** A call heard on the exercise's channel: in the log, and on the status line if not one's own. */
/** Her GMDSS set on the exercise's air: its RT and DSC calls go to every ship, with where she is (js/gmdss/dsc.js `fromNet`). */
function radioOn(net, s) {
  s.dsc.out = (m) => { if (app.net === net) (net.host ?? net.station).say({ ...m, at: [s.dsc.nav.lat, s.dsc.nav.lon] }); };
  // VHF voice on the set's RT (a direct link only: js/net/session.js `voiceOn`).
  const end = net.host ?? net.station;
  net.talk?.close();
  net.talk = end.voice ? createVoice({ send: (b) => { if (app.net === net) end.talk({ ...b, at: [s.dsc.nav.lat, s.dsc.nav.lon] }); }, onState: () => paintAir() }) : null;
  if (net.talk && !net.voiceOn) { net.voiceOn = true; net.offs.push(end.on('voice', (m) => hearVoice(m))); }
  // Other bridges' signal lamps, edge by edge (js/lamp.js shows and reads them).
  if (!net.lampOn) { net.lampOn = true; net.offs.push(end.on('lamp', (m) => app.lamps?.remote(m.ship, m, performance.now() / 1000))); }
  paintAir();
}

/** A block of another ship's voice: her set hears it on its RT channel within its reach (js/gmdss/vhf.js). */
function hearVoice(m) {
  const net = app.net, s = net?.session;
  if (!net?.talk || !s?.dsc) return;
  const mine = net.host ? net.host.mine.seat : net.station.seat?.seat;
  if (m.seat === mine) return;
  const q = s.dsc.signal({ at: m.at, ah: m.ah, pw: m.pw, ch: m.ch });
  if (net.talk.hear(m, q, s.dsc.air()) !== 'new') return;
  // A call her set starts hearing: the VHF window says who is talking (once in a while per ship, however
  // her blocks come).
  const t = performance.now();
  if (t - (vhf.voiceAt.get(m.seat) ?? -Infinity) < VOICE_LOG_MS) return;
  vhf.voiceAt.set(m.seat, t);
  const log = $('#vhf-log');
  const li = document.createElement('li');
  li.dataset.seat = String(m.seat);
  li.dataset.voice = '1';
  li.innerHTML = `<span class="vhf-t mono">${clock(s.time)}</span> <b class="vhf-from">${esc(m.from)}</b> <span class="vhf-text">Ch ${m.ch}: voice${q < 1 ? ', weak' : ''}</span>`;
  log.append(li);
  while (log.children.length > VHF_LOG) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
}

/** The VHF voice's line: her set's channel, power and reach, what it transmits or hears. */
function paintAir() {
  const net = app.net, s = net?.session, bar = $('#vhf-voice'), btn = $('#btn-vhf');
  const on = !!(net?.talk && s?.dsc && !s.result);
  bar.hidden = !on;
  if (!on) { btn.removeAttribute('data-air'); return; }
  const st = net.talk.state, d = s.dsc;
  const air = st.tx ? 'tx' : st.rx ? 'rx' : '';
  if (air) btn.dataset.air = air; else btn.removeAttribute('data-air');
  $('#vhf-ptt').setAttribute('aria-pressed', String(st.tx));
  // The talk key as she has it (Keys and controls).
  const k = app.input.keysOf('talk').find(Boolean);
  const label = k ? `Talk · hold ${keyLabel(k)}` : 'Talk';
  if ($('#vhf-ptt').textContent !== label) $('#vhf-ptt').textContent = label;
  $('#vhf-power').textContent = `${d.power} W`;
  $('#vhf-power').setAttribute('aria-label', `Power ${d.power} W: switch to ${d.power === 25 ? 1 : 25} W`);
  // Her reach to a ship like hers: both antennas as high as hers.
  const reach = Math.round(vhfRangeNm(d.antennaM, d.antennaM, d.power));
  const text = st.error ? st.error
    : st.tx ? `TX · Ch ${d.channel} · ${d.power} W`
    : st.rx ? `RX · ${st.rx.from} · Ch ${st.rx.ch}`
    : `Ch ${d.channel} · ${d.power} W · reach ~${reach} NM`;
  const el = $('#vhf-air');
  if (el.textContent !== text) el.textContent = text;
  el.dataset.air = st.error ? 'error' : air;
}

/** Press (`on`) or let go of the VHF's talk key: her set transmits on its RT channel. */
function ptt(on) {
  const net = app.net, s = net?.session;
  if (!net?.talk) return false;
  if (!on) { net.talk.release(); return true; }
  if (!s?.dsc || s.result) return false;
  net.talk.press({ ch: s.dsc.channel, pw: s.dsc.power }).then((ok) => { if (!ok && net.talk?.state.error) status(net.talk.state.error, 'warning'); });
  return true;
}

function hearVhf(m) {
  const net = app.net;
  if (!net) return;
  const mine = net.host ? net.host.mine.seat : net.station.seat?.seat;
  // A GMDSS set's call (an RT channel's, a DSC call): her set hears it within VHF range (and on its RT
  // channel); in the VHF window it shows where her set heard it, and always at the instructor's station.
  const set = m.ch !== undefined || !!m.dsc;
  const onSet = m.seat !== mine && set && !!net.session?.dsc?.fromNet(m);
  if (set && m.seat !== mine && !onSet && !net.host) return;
  // A call in the VHF window: heard within her VHF reach too (js/gmdss/vhf.js), weak near its edge; the
  // instructor's station hears every one, and once her run is over she reads them all.
  const s = net.session;
  const q = !set && m.seat !== mine && m.at && s?.dsc && !s.result ? s.dsc.signal({ at: m.at, ah: m.ah, pw: m.pw }) : 1;
  if (!(q > 0) && !net.host) return;
  appendVhf(m, mine, q, onSet);
}

function appendVhf(m, mine, q, onSet) {
  const log = $('#vhf-log');
  const li = document.createElement('li');
  li.dataset.seat = String(m.seat);
  if (m.seat === mine) li.dataset.mine = '1';
  const said = m.ch !== undefined ? `Ch ${m.ch}: ${m.text}` : `${m.text}${q > 0 && q < 1 ? ' (weak)' : ''}`;
  li.innerHTML = `<span class="vhf-t mono">${clock(m.k * STEP)}</span> <b class="vhf-from">${esc(m.from)}</b> <span class="vhf-text">${esc(said)}</span>`;
  log.append(li);
  while (log.children.length > VHF_LOG) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
  if (m.seat === mine) return;
  status(`VHF, ${m.from}: ${said}`, m.dsc?.cat === 'distress' && onSet ? 'warning' : undefined);
  if ($('#vhf').hidden) { vhf.unread++; paintVhfBadge(); }
}

function paintVhfBadge() {
  const b = $('#vhf-unread');
  b.hidden = !vhf.unread;
  b.textContent = String(vhf.unread);
}

/** The VTS's VHF: the message markers its service allows first, and its phrases (js/net/vts-seat.js). */
function syncVhfVts() {
  const level = app.net?.vtsLevel ?? null, marker = $('#vhf-marker'), phrase = $('#vhf-phrase');
  if (marker.dataset.level === (level ?? '')) return;
  marker.dataset.level = level ?? '';
  marker.hidden = !level;
  const said = level ? VTS_PHRASES.filter((p) => VTS_LEVELS[level].markers.includes(p.marker)) : null;
  marker.innerHTML = level ? `<option value="">No marker</option>${VTS_LEVELS[level].markers.map((m) => `<option>${m}</option>`).join('')}` : '';
  phrase.innerHTML = level
    ? `<option value="">VTS phrase…</option>${said.map((p) => `<option value="${esc(p.text)}" data-marker="${p.marker}">${p.marker}: ${esc(p.text)}</option>`).join('')}`
    : `<option value="">SMCP phrase…</option>${SMCP.map((p) => `<option>${esc(p)}</option>`).join('')}`;
}

function showVhf(on) {
  if (on) syncVhfVts();
  $('#vhf').hidden = !on;
  $('#btn-vhf').setAttribute('aria-pressed', String(on));
  if (on) { vhf.unread = 0; $('#vhf-log').scrollTop = $('#vhf-log').scrollHeight; }
  paintVhfBadge();
  paintAir();
}

function resetVhf() {
  $('#vhf-log').innerHTML = '';
  $('#vhf-text').value = '';
  vhf.unread = 0;
  vhf.sentAt = -Infinity;
  vhf.voiceAt.clear();
  showVhf(false);
}

function bindVhf() {
  const phrase = $('#vhf-phrase'), text = $('#vhf-text');
  phrase.innerHTML = `<option value="">SMCP phrase…</option>${SMCP.map((p) => `<option>${esc(p)}</option>`).join('')}`;
  phrase.addEventListener('change', () => {
    if (phrase.value) {
      text.value = phrase.value;
      // A VTS phrase comes with its marker.
      const m = phrase.selectedOptions[0]?.dataset.marker;
      if (m) $('#vhf-marker').value = m;
      text.focus();
    }
    phrase.value = '';
  });
  $('#btn-vhf').addEventListener('click', () => showVhf($('#vhf').hidden));
  // Press to talk: hold V (not in a field), or hold the window's key.
  const key = $('#vhf-ptt');
  key.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !ev.isPrimary) return;
    try { key.setPointerCapture?.(ev.pointerId); } catch {}
    ptt(true);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) key.addEventListener(t, () => ptt(false));
  // A long press on a touch screen is the talk key held, not the page's menu.
  key.addEventListener('contextmenu', (ev) => ev.preventDefault());
  key.addEventListener('keydown', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) { ev.preventDefault(); ptt(true); } });
  key.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') ptt(false); });
  $('#vhf-power').addEventListener('click', () => {
    const d = app.net?.session?.dsc;
    if (!d) return;
    d.setPower(d.power === 25 ? 1 : 25);
    paintAir();
  });
  $('#vhf-close').addEventListener('click', () => showVhf(false));
  text.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); showVhf(false); } });
  $('#vhf-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const net = app.net;
    let call = text.value.trim();
    if (!net || !call) return;
    const now = performance.now();
    if (now - vhf.sentAt < VHF_GAP_MS) { status('One call a second on the channel: wait a moment.', 'warning'); return; }
    // The VTS's call: its marker first, one its service allows.
    if (net.vtsLevel) {
      const r = vtsCall($('#vhf-marker').value, call, net.vtsLevel);
      if (!r.ok) { status(r.why, 'warning'); return; }
      call = r.text;
    }
    // At her set's power: who hears it is her VHF reach (js/gmdss/vhf.js).
    if (!(net.host ?? net.station).say({ text: call, pw: net.session?.dsc?.power })) { status('The channel is closed: the exercise is not running.', 'warning'); return; }
    vhf.sentAt = now;
    text.value = '';
    $('#vhf-marker').value = '';
  });
}

/** Fog signals given and heard since the last frame, through the speakers (not above ×2: they would overlap). */
function playFog(s) {
  const f = s.fog;
  if (app.fogFor !== s) { app.fogFor = s; app.fogCursor = f.soundsTotal; }
  if (f.soundsTotal === app.fogCursor) return;
  const n = Math.min(f.sounds.length, f.soundsTotal - app.fogCursor);
  app.fogCursor = f.soundsTotal;
  const warp = s.warps[s.warpIndex];
  if (warp > 2) return;
  for (let i = f.sounds.length - n; i < f.sounds.length; i++) app.fogSound.play(f.sounds[i], Math.max(0, (f.sounds[i].at - s.time) / warp));
}

/** The sound reception system: the sectors heard lately, and the latest signal in words. */
function updateSoundRx(s) {
  const f = s.fog, h = f.heard, now = s.time;
  const lit = app.rxLit ??= new Array(FOG_GUIDE.receptionSectors).fill(false);
  lit.fill(false);
  for (let i = h.length - 1; i >= 0 && now - h[i].t <= FOG_GUIDE.rxShowS; i--) lit[h[i].sector] = true;
  for (const el of $$('#sound-rx [data-sector]')) el.toggleAttribute('data-on', lit[Number(el.dataset.sector)]);
  // Direction first, then the signal as marks: it fits three lines. Its age is a separate figure.
  const last = h[h.length - 1];
  const live = !last || now - last.t > FOG_GUIDE.rxTextS;
  const txt = live ? 'Nothing heard' : `${sideWords(last.rel, true)} · ${patternMarks(last.pattern)}`;
  const el = readout('sound-rx-text');
  // Another bridge's signal is on the reception from its first blast; its meaning when it is complete.
  const title = live || !last.label ? '' : `${last.label[0].toUpperCase()}${last.label.slice(1)} (${last.rule}), ${sideWords(last.rel)}`;
  if (el && el.textContent !== txt) el.textContent = txt;
  if (el && el.parentElement.title !== title) el.parentElement.title = title;
  // The hidden live region changes once per signal heard (when its meaning is known), with its time,
  // so a screen reader reads every one, the same signal again included.
  const said = live ? -1 : last.label ? f.heardTotal : app.rxSaid;
  if (app.rxSaid !== said) {
    app.rxSaid = said;
    const say = readout('sound-rx-say');
    if (say) say.textContent = live ? 'Nothing heard' : `${clock(last.t)} ${last.whistle ? 'whistle' : 'fog'} signal heard: ${last.label}, ${sideWords(last.rel)}.`;
  }
  const age = live ? '' : `${Math.max(0, Math.round(now - last.t))} s`;
  const ageEl = readout('sound-rx-age');
  if (ageEl && ageEl.textContent !== age) ageEl.textContent = age;
  // Own whistle sounding now: the WHISTLE button lit (a light as well as the sound).
  let sounding = false;
  for (const x of s.fog.sounds) if (x.own && now >= x.at && now <= x.at + signalSpan(x.pattern)) { sounding = true; break; }
  const wb = readout('btn-whistle');
  if (wb && wb.hasAttribute('data-sounding') !== sounding) wb.toggleAttribute('data-sounding', sounding);
}
const spanCache = new Map();
const signalSpan = (p) => spanCache.get(p) ?? (spanCache.set(p, signalLength(p)), spanCache.get(p));

const echoCache = new WeakMap();
/**
 * The drifting container NAVTEX reported: a box awash, a weak, low echo that comes and goes from scan
 * to scan and is lost beyond about 2 NM in a calm sea, nearer as the sea rises (the exercise's guide).
 */
function withContainer(s, buoys) {
  const hz = s.navtex?.hazard;
  if (!hz) return buoys;
  const sea = Math.min(1, s.sea.chop / 2.4), d = Math.hypot(hz.e - s.own.e, hz.n - s.own.n), reach = 1852 * (2.2 - 1.2 * sea);
  if (d > reach || Math.random() > 0.95 - 0.55 * (d / reach)) return buoys;
  return [...buoys, { e: hz.e, n: hz.n, rcs: 0.2 * (0.5 + Math.random()), size: 12, height: 1 }];
}
/** The instructor's drifting objects (js/flotsam.js): weak, low echoes besides the buoys. */
const NO_SARTS = Object.freeze([]);
function withFlotsam(s, buoys) {
  return s.flotsam?.length ? buoys.concat(flotsamEchoes(s.flotsam)) : buoys;
}
/** The chart's buoys and the stow nets' marker buoys (weak, low echoes), made anew once a second. */
function withMarkers(s, fixed) {
  const a = s.agents;
  if (!a?.markers.length) return fixed.buoys;
  if (fixed.markerStamp !== a.markerStamp || fixed.markerOf !== a) {
    fixed.withMarkers = fixed.buoys.concat(a.markers);
    fixed.markerStamp = a.markerStamp; fixed.markerOf = a;
  }
  return fixed.withMarkers;
}
function radarEnv(s) {
  const area = s.area;
  let fixed = echoCache.get(area);
  if (!fixed) {
    const c = area.chart;
    fixed = {
      // Echo top of each bridge: its deck above the clearance (closed opening bridges sit low).
      bridges: (c.bridges ?? []).map((b) => Object.assign(b.line.slice(), { top: (b.opening ? 0 : b.clearance ?? 0) + 8 }))
        // Each suspension tower echoes as the round outline of its foundation, up to the tower top.
        .concat((c.bridges ?? []).flatMap((b) => (b.towers ?? []).map(([e, n]) => Object.assign(
          Array.from({ length: 13 }, (_, i) => [e + TOWER_RADIUS * Math.sin(i * Math.PI / 6), n + TOWER_RADIUS * Math.cos(i * Math.PI / 6)]).flat(),
          { top: b.towerTop ?? 100 })))),
      buoys: [...(c.buoys ?? []), ...(c.beacons ?? [])].map((b) => ({ e: b.e, n: b.n, rcs: 0.45, size: 4, height: 4 }))
    };
    echoCache.set(area, fixed);
  }
  const spec = s.own.spec;
  return {
    own: s.own,
    heightAt: area.sampleCovered,
    antenna: Math.min(45, Math.max(10, spec.D - spec.T + spec.L * 0.11)),
    targets: (s.agents ? s.agents.withTraffic(s.traffic.ships) : s.traffic.ships).filter((t) => t.alive !== false).map((t) => ({ e: t.e, n: t.n, ...shipEcho(t.spec, t.heading) })),
    bridges: fixed.bridges, buoys: pindexEchoes(withFlotsam(s, withContainer(s, withMarkers(s, fixed)))),
    // Rafts with a SART switched on: their replies (js/radar.js).
    sarts: s.flotsam?.length ? s.flotsam.filter((o) => FLOTSAM_KINDS[o.kind]?.sart) : NO_SARTS,
    squalls: s.flotsam?.length ? s.flotsam.filter((o) => o.kind === 'squall') : NO_SARTS,
    seaState: s.sea.chop / 2.4, rain: s.weather.rain,
    rng: Math.random
  };
}

// The readouts' elements, found once: they keep their identity when the panel moves to its own window.
const readoutEls = new Map();
function readout(id) {
  let el = readoutEls.get(id);
  if (!el?.isConnected) { el = $(`#${id}`); readoutEls.set(id, el); }
  return el;
}

function updateConning(s, list) {
  const sen = s.sensors();
  const set = (id, v) => { const el = readout(id); if (el && el.textContent !== v) el.textContent = v; };
  set('c-hdg', `${sen.hdg.toFixed(1).padStart(5, '0')}°`);
  set('c-cog', `${sen.cog.toFixed(1).padStart(5, '0')}°`);
  set('c-sog', `${sen.sog.toFixed(1)} kn`);
  set('c-stw', `${sen.stw.toFixed(1)} kn`);
  set('c-rot', `${sen.rot >= 0 ? '+' : '−'}${Math.abs(sen.rot).toFixed(0)}°/min`);
  set('c-rudder', `${Math.abs(sen.rudder).toFixed(0)}° ${sen.rudder > 0.5 ? 'STBD' : sen.rudder < -0.5 ? 'PORT' : 'MID'}`);
  const st = s.steering;
  set('c-helm', st.mode === 'auto' ? 'AUTO'
    : st.mode === 'nfu' ? `NFU${st.tiller < 0 ? ' ◀' : st.tiller > 0 ? ' ▶' : ''}`
    : `${Math.abs(sen.helm).toFixed(0)}° ${sen.helm > 0 ? 'STBD' : sen.helm < 0 ? 'PORT' : 'MID'}`);
  for (const b of $$('#steer-mode [data-steer]')) b.setAttribute('aria-pressed', String(b.dataset.steer === st.mode));
  const sgt = s.steerTest;
  if (sgt?.drill) {
    for (const b of $$('#steer-gear [data-pump]')) b.setAttribute('aria-pressed', String(s.faults.pumps[Number(b.dataset.pump)]));
    set('steer-test-line', sgt.verdict ? `Reported: ${STEER_VERDICTS[sgt.verdict]}. ${steerTestLine(sgt)}` : steerTestLine(sgt));
    for (const b of $$('#steer-gear [data-sg]:not([data-sg="call"])')) {
      b.disabled = !sgt.timed || !!sgt.verdict;
      b.setAttribute('aria-pressed', String(sgt.verdict === b.dataset.sg));
    }
  }
  const auto = st.mode === 'auto';
  if ($('#autopilot').hidden === auto) { $('#autopilot').hidden = !auto; $('#helm-steps').hidden = auto; }
  $('#helm').disabled = st.mode === 'nfu' || app.phase === 'ended';
  set('ap-set', `SET ${pad3(st.setHeading)}°`);
  set('ap-limit', `LIM ${st.rudderLimit}°`);
  for (const b of $$('#helm-steps [data-helm]')) b.setAttribute('aria-pressed', String(st.mode === 'hand' && Number(b.dataset.helm) === sen.helm));
  // Engine order against output, as fractions of full (ahead +, astern −).
  const pct = (f) => `${f < 0 ? '−' : ''}${Math.round(Math.abs(f) * 100)}%`;
  set('eng-order', pct(sen.engineOrder));
  set('eng-out', pct(sen.engine));
  $('#eng-order-bar').style.setProperty('--v', sen.engineOrder.toFixed(3));
  $('#eng-out-bar').style.setProperty('--v', sen.engine.toFixed(3));
  // Bearing of the view's centre.
  const v3 = app.view3d;
  set('look-brg', v3 && !v3.failed ? `BRG ${norm360(sen.hdg + v3.look.yaw).toFixed(1).padStart(5, '0')}° T` : 'BRG —');
  paintBino(sen.hdg);
  app.heavyPanel.paint(s, set);
  if (s.cyclone) paintCyclone(s);
  paintCelestial(s);
  paintCompassSky(s);
  set('c-depth', sen.depth === null ? 'no data' : `${sen.depth.toFixed(1)} m`);
  set('c-ukc', sen.ukc === null ? '—' : `${sen.ukc.toFixed(1)} m`);
  const ratio = sen.depth / s.keel?.mean;
  set('c-depth-ratio', ratio > 0 && Number.isFinite(ratio) ? `${ratio.toFixed(2)} · ${depthClass(ratio)}` : '—');
  set('c-squat', sen.squat === null ? '—' : `${sen.squat.toFixed(2)} m`);
  set('c-draft', `${sen.draftFwd.toFixed(1)}/${sen.draftAft.toFixed(1)} m`);
  set('c-heel', sen.heel === null ? '—' : `${Math.abs(sen.heel).toFixed(1)}° ${sen.heel > 0.05 ? 'S' : sen.heel < -0.05 ? 'P' : ''}`.trim());
  set('c-wind', `${pad3(sen.windFrom)}° ${sen.windKn.toFixed(0)} kn`);
  if (!app.lever?.held && !pull.dir) set('c-engine', telegraphEntry(sen.telegraph).label);
  set('c-fog', PROGRAMMES[s.fog.programme].label);
  $('#ship-status').hidden = s.own.status !== 'cbd';
  for (const b of $$('#fog-prog [data-fog]')) b.setAttribute('aria-pressed', String(b.dataset.fog === s.fog.programme));
  updateSoundRx(s);
  set('sim-time', clock(s.time));
  set('btn-warp', `×${s.warps[s.warpIndex]}`);
  for (const b of $$('#telegraph [data-order]')) b.setAttribute('aria-pressed', String(Number(b.dataset.order) === s.own.telegraph));
  app.lever?.sync();
  const helm = $('#helm');
  if (helm.ownerDocument.activeElement !== helm && helm.value !== String(s.own.helm)) helm.value = String(s.own.helm);
  $('#rudder-needle').style.setProperty('--rudder', String(sen.rudder / RUDDER_MAX));
  const box = $('#c-alerts');
  if (list) {
    const html = list.slice(0, 5).map((a) => `<li class="al-${a.level}${a.flashing ? ' is-unack' : ''}${a.active ? '' : ' is-rectified'}" data-alert="${esc(a.id)}">${esc(a.text)}</li>`).join('');
    // Rewritten only on change, so unacknowledged alerts keep a steady flash.
    if (app.alertHtml !== html) { box.innerHTML = html; app.alertHtml = html; }
  }
  const p = s.scenario.progress?.(s.own);
  if (p !== undefined) $('#progress').value = p;
}

const clock = (t) => [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t) % 60].map((v) => String(v).padStart(2, '0')).join(':');

const ROLE_WORDS = { giveway: 'give-way', standon: 'stand-on', none: 'no set role', radar: 'radar only' };

/** A run's encounters and its criteria as judged now (the debrief's, and the instructor's table's). */
function judge(s) {
  if (s.familiarise) return { encounters: [], rows: [] };
  // An order given on the autopilot or in NFU is named as given (js/sim.js records it as a helm order).
  const encounters = summariseEncounters(s.encounters)
    .map((r) => (r.action && s.encounters.orders[r.action.index]?.label ? { ...r, action: { ...r.action, text: s.encounters.orders[r.action.index].label } } : r));
  const rows = assess(s, { xtd: app.routeStats, encounters, lateAlarms: lateAlarms(s.record, app.bamClock), pendingAlarms: pendingAlarms(s.record, app.bamClock) });
  return { encounters, rows };
}

/** A run's summary for the instructor's table (js/net/codec.js encodeDebrief). */
function debriefSummary(s) {
  return { time: s.result?.time ?? s.time, distance: s.stats.distance, closest: s.stats.closest, minUkc: s.stats.minUkc, rows: judge(s).rows };
}

/* ── Voyage log ───────────────────────────────────────────────────────── */

/**
 * Her voyage log on the Mediterranean (js/voyage.js): her own, whichever bridge she is, kept as she
 * sails (a passage of days); the last voyage's let go as a new one begins.
 */
function startVoyageLog(session, area, opts, net) {
  const was = app.voyage;
  app.voyage = null;
  if (was) { was.end(); was.discard(); }
  if (area.id !== 'med' || session.familiarise) return;
  if (!app.voyagePruned) { app.voyagePruned = true; pruneVoyages(); }
  const voyage = findVoyage(opts.voyage);
  // One clock for every bridge of an exercise: the host's day and hour (a station joining under way
  // begins her run at the host's time net.t0, on the host's date).
  const log = createVoyageLog({
    ship: net?.name ?? session.own.spec?.name ?? session.own.spec?.label ?? 'Own ship', voyage: { id: voyage.id, label: voyage.label },
    utc0: (opts.daylight === 'night' ? 21.5 : 9.5) * 3600 + (net?.t0 ?? 0), date0: net?.date0 ?? new Date().toISOString().slice(0, 10), ports: MED_PORTS,
    progress: voyage.route ? (s) => s.scenario?.progress?.(s.own) ?? null : null,
    // Her passage made: her run ended by it (js/sim.js), not her being near its end with a person in the water.
    arrived: voyage.route ? (s) => s.result?.passage === true : null,
    // Her run over, the log reads her record on till the result's own frame's alerts are noted in it.
    closed: (s) => !!s.recordClosed,
    store: idbStore(voyageId(session.seed))
  });
  log.session = session;
  app.voyage = log;
}

/** The voyage log's part of the debrief: what she has sailed, and its exports. */
function showVoyageLog(s) {
  const sec = $('#voyage-sec'), log = app.voyage;
  sec.hidden = !(log && log.session === s);
  if (sec.hidden) return;
  $('#voyage-export-msg').hidden = true;
  const m = log.summary(), h = Math.floor(m.duration / 3600), min = Math.floor((m.duration % 3600) / 60);
  const passed = m.ports.filter((p) => !p.left);
  $('#voyage-summary').textContent = `${m.voyage}: ${m.distanceNm.toFixed(1)} NM in ${h} h ${String(min).padStart(2, '0')} min, average ${m.avgKn.toFixed(1)} kn`
    + `${m.share !== null ? `, ${Math.floor(m.share * 100)}% of the passage made good` : ''}${m.arrivedAt !== null ? ' (complete)' : ''}.`
    + `${passed.length ? ` Ports passed: ${passed.map((p) => p.name).join(', ')}.` : ''}`
    + `${m.off.length ? ` Off ${m.off.map((p) => p.name).join(', ')} now.` : ''}`;
}

/** A file the page made, downloaded. */
function download(name, body, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** The run's VDR record (JSON) or its bell book (text), downloaded (js/vdr.js). */
function exportVdr(kind) {
  const s = app.session;
  if (!s) return;
  const stem = `${s.shipLabel ?? 'ship'}-${app.area?.id ?? 'run'}-${utcText(s.utc0 ?? 0).replace(/:/g, '')}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (kind === 'json') download(`${stem}-vdr.json`, JSON.stringify(vdrRecord(s, { appVersion: APP_VERSION, areaId: app.area?.id ?? '' })), 'application/json');
  // Its name carries no ship's name either.
  else if (kind === 'blind') {
    if (canBlind(s)) download(`blind-${s.area.id}-${utcText(s.utc0 ?? 0).replace(/:/g, '')}.json`, JSON.stringify(blindRecord(s, { appVersion: APP_VERSION, route: app.ecdis.state.plan.route })), 'application/json');
  } else download(`${stem}-bell-book.txt`, bellBook(s, { areaLabel: app.area?.label ?? '' }), 'text/plain');
}

/** A voyage log export downloaded: her track (GPX) or her log (text). */
async function exportVoyage(kind) {
  const log = app.voyage;
  if (!log) return;
  let body;
  const msg = $('#voyage-export-msg');
  msg.hidden = true;
  try {
    body = kind === 'gpx' ? await log.gpxText() : await log.logText();
  } catch (err) {
    // Part of a voyage is not given as the whole of it; said beside the buttons (the debrief is over the page's status).
    console.warn('[voyage]', err);
    msg.textContent = err?.lost
      ? 'Part of the voyage log was lost from the browser\'s storage (a newer bridge3d page took it over): it cannot be exported whole.'
      : 'The voyage log could not be read back from the browser\'s storage. Try the export again.';
    msg.hidden = false;
    return;
  }
  const name = `${log.ship}-${log.voyage.id}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: kind === 'gpx' ? 'application/gpx+xml' : 'text/plain' }));
  a.download = `${name}.${kind === 'gpx' ? 'gpx' : 'txt'}`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** A single-player run can go back: not the Mediterranean's, whose chart tiles come over the network as she nears them. */
const canRewind = (s) => !!s?.inputs && !app.net && !s.familiarise && s.area.id !== 'med' && (s.result?.time ?? s.time) > 0;

/** Rewind (js/rewind.js): the same run made again up to `backS` before its end, and on live from there. */
async function rewindRun(backS = REWIND_GUIDE.backS) {
  const s = app.session;
  if (!canRewind(s)) return;
  const step = rewindStep(s.result?.time ?? s.time, backS);
  const runs = keepRuns(s, s.branchAt == null ? 'First run' : `Rewound at ${clock(s.branchAt)}`);
  app.debriefPaused = null;
  $('#result').close();
  status('Rewinding…');
  await startSession(app.opts, { rewind: { log: s.inputs.log, step, runs } });
}

/** The debrief: what happened, the criteria, the encounters, and the replay to go back over it. */
function showDebrief() {
  const s = app.session;
  if (!s) return;
  const r = s.result;
  const dlg = $('#result');
  dlg.dataset.kind = r?.kind ?? 'running';
  $('#result-title').textContent = !r ? 'Debrief so far' : r.kind === 'success' ? (s.heli ? 'Casualty evacuated' : s.mob.state === 'recovered' ? 'Person recovered' : s.sarDrill?.state === 'recovered' ? (s.sarDrill.sc.persons === 1 ? 'Person recovered' : 'Survivors recovered') : s.anchorBerth ? 'Brought up at anchor' : s.berthing ? 'Alongside' : 'Passage complete') : r.kind === 'mob-lost' ? 'Person lost' : r.kind === 'sar-lost' ? 'Search called off' : r.kind === 'anchor-lost' ? 'Anchor lost' : r.kind === 'collision' ? 'Collision' : r.kind === 'left' ? 'Left the exercise area' : r.kind === 'ended' ? 'Exercise over' : 'Grounding';
  $('#result-text').textContent = r ? r.text : `${s.area.label}: the run so far, paused at ${clock(s.time)}.`;
  $('#result-mode').textContent = s.familiarise ? 'Familiarisation run: nothing is scored.' : `${MODES[app.mode].label} run · seed ${s.seed}`;
  const minUkc = Number.isFinite(s.stats.minUkc) ? `${(Math.abs(s.stats.minUkc) < 0.05 ? 0 : s.stats.minUkc).toFixed(1)} m` : '—';
  $('#result-stats').innerHTML = `
    <dt>Time</dt><dd>${clock(r?.time ?? s.time)}</dd>
    <dt>Distance run</dt><dd>${(s.stats.distance / NM).toFixed(2)} NM</dd>
    <dt>Closest ship</dt><dd>${Number.isFinite(s.stats.closest) ? `${(s.stats.closest / NM).toFixed(2)} NM` : '—'}</dd>
    <dt>Least UKC</dt><dd>${minUkc}</dd>
    <dt>Largest XTD</dt><dd>${app.routeStats.monitored ? `${app.routeStats.max.toFixed(0)} m` : '—'}</dd>`;
  const { encounters, rows } = judge(s);
  const mark = (p) => (p === true ? '<span class="crit-ok" aria-label="met">✓</span>' : p === false ? '<span class="crit-no" aria-label="not met">✗</span>' : '<span class="crit-na" aria-label="not judged">–</span>');
  // On a long run the replay keeps only its latest part: earlier moments are named, not jumped to.
  const kept = s.record.start, last = s.record.duration;
  // A moment outside the samples kept is named, not jumped to (the replay would show the edge).
  const show = (t) => (t == null ? '' : t < kept - 0.01 || t > last + 0.01
    ? `<button type="button" class="jump" disabled title="Outside the replay's kept interval (${clock(kept)} to ${clock(last)})">${clock(t)}</button>`
    : `<button type="button" class="jump" data-jump="${t}" title="Show this moment in the replay">${clock(t)}</button>`);
  $('#criteria tbody').innerHTML = rows.map((c) => `<tr data-crit="${c.id}" data-pass="${c.pass}"><td>${mark(c.pass)}</td><th scope="row">${esc(c.label)}</th><td>${esc(c.value)}</td><td>${show(c.at)}</td></tr>`).join('')
    || '<tr><td colspan="4">Not scored.</td></tr>';
  $('#encounters').innerHTML = encounters.slice(0, 6).map((e) => `
    <li data-outcome="${e.outcome}">
      <div class="enc-head"><b>${esc(e.name)}</b> <span>${esc(e.rule ?? '')}${e.role ? ` · ${esc(ROLE_WORDS[e.role] ?? e.role)}` : ''}</span>
        ${e.score ? `<span class="enc-score">${e.score.total}</span>` : ''} ${show(e.firstRisk)}</div>
      <p>Passed at ${e.passing != null ? `${(e.passing / NM).toFixed(2)} NM` : '—'}${e.action ? `; first order ${esc(e.action.text)} at ${clock(e.action.time)}` : '; no order'}.</p>
      ${e.notes.slice(0, 2).map((n) => `<p class="enc-note">${esc(n)}</p>`).join('')}
    </li>`).join('') || '<li class="enc-none">No encounter with a risk of collision.</li>';
  const ev = s.record.events.filter((e) => e.kind !== 'ack' || e.after > 0).slice(-80);
  $('#replay-events').innerHTML = ev.map((e) => `<li data-kind="${e.kind}" data-level="${e.level ?? ''}">${show(e.t)} ${esc(e.text)}</li>`).join('')
    || '<li>No events recorded.</li>';
  const slider = $('#replay-time');
  slider.min = String(Math.floor(kept));
  slider.max = String(Math.ceil(s.record.duration));
  showVoyageLog(s);
  // The runs before a rewind, each with how it ended, and this one.
  const runs = s.runs ?? [];
  $('#runs-sec').hidden = !runs.length;
  const runRow = (r, label, i) => `<tr data-run="${i}"><td><span class="run-swatch" data-run="${i}"></span></td><th scope="row">${esc(label)}</th><td>${esc(!r.result ? 'Under way' : r.result.kind === 'success' ? 'Made it' : r.result.kind[0].toUpperCase() + r.result.kind.slice(1))}</td><td>${Number.isFinite(r.stats.closest) ? `${(r.stats.closest / NM).toFixed(2)} NM` : '—'}</td></tr>`;
  $('#runs tbody').innerHTML = runs.length ? [...runs.map((r, i) => runRow(r, r.label, i)), runRow(s, `This run, from ${clock(s.branchAt ?? 0)}`, 'now')].join('') : '';
  $('#btn-rewind').hidden = !canRewind(s);
  $('[data-vdr-export="blind"]').hidden = !canBlind(s);
  $('#btn-rewind').textContent = `Rewind ${Math.round(REWIND_GUIDE.backS / 60)} min`;
  if (!dlg.open) dlg.showModal();
  replay.view = null;
  setReplayTime(s.record.duration);
}

/* ── Debrief replay ───────────────────────────────────────────────────── */

const replay = { view: null, playing: false, last: 0, t: 0 };
app.replay = replay;   // for tests

function setReplayTime(t) {
  const s = app.session;
  if (!s) return;
  const max = s.record.duration;
  const v = Math.max(s.record.start, Math.min(max, t));
  $('#replay-time').value = String(Math.round(v));
  $('#replay-clock').textContent = clock(v);
  replay.t = v;
  replay.view = drawReplay($('#replay-canvas'), { area: s.area, record: s.record, t: v, route: app.ecdis.state.plan.route, view: replay.view, own: s.own.spec, runs: s.runs ?? null });
}

function playReplay(on) {
  replay.playing = on;
  $('#replay-play').setAttribute('aria-pressed', String(on));
  $('#replay-play').textContent = on ? 'Pause' : 'Play';
  if (!on) return;
  if (replay.t >= (app.session?.record.duration ?? 0) - 1) setReplayTime(app.session?.record.start ?? 0);
  replay.last = performance.now();
  const tick = (now) => {
    if (!replay.playing || !$('#result').open) { playReplay(false); return; }
    // A minute of the run in a second.
    const t = replay.t + (now - replay.last) / 1000 * 60;
    replay.last = now;
    setReplayTime(t);
    if (t >= app.session.record.duration) { playReplay(false); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The blind replay viewer (js/blind-viewer.js), opened from New session with a file. */
function bindBlind() {
  const viewer = createBlindViewer({ dialog: $('#blind'), areas: app.areas });
  app.blind = viewer;   // for tests
  const input = $('#blind-file'), msg = $('#blind-msg');
  $('#blind-open').addEventListener('click', () => { input.value = ''; input.click(); });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    msg.hidden = true;
    try {
      await viewer.open(await readFileJson(file));
    } catch (err) {
      if (!(err instanceof BlindError)) console.warn('[blind]', err);
      msg.textContent = err instanceof BlindError ? err.message : 'The blind replay could not be opened: its area\'s chart did not load. Try again.';
      msg.hidden = false;
    }
  });
}

function bindReplay() {
  $('#replay-time').addEventListener('input', (ev) => { playReplay(false); setReplayTime(Number(ev.target.value)); });
  $('#replay-play').addEventListener('click', () => playReplay(!replay.playing));
  $('#result').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-jump]');
    if (b) { playReplay(false); setReplayTime(Number(b.dataset.jump)); }
  });
  $('#result').addEventListener('close', () => playReplay(false));
}

/* ── Ship's condition: loading, stability, squat ───────────────────────── */

function showCondition() {
  const s = app.session;
  const c = s.keel;
  const sen = s.sensors();
  const k = s.ukc;
  const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
  $('#condition-text').textContent = `${s.shipLabel}, ${c.label.toLowerCase()}, in water of density ${c.rho.toFixed(3)} t/m³ (${s.area.label}).`;
  $('#condition-stats').innerHTML = `
    <dt>Length × beam × depth</dt><dd>${f1(c.L)} × ${f1(c.B)} × ${f1(c.D)} m</dd>
    <dt>Draught fwd / aft</dt><dd>${f2(c.fwd)} / ${f2(c.aft)} m</dd>
    <dt>Trim by the stern</dt><dd>${f2(c.trim)} m</dd>
    <dt>Dock water allowance</dt><dd>${(c.dwa * 100).toFixed(0)} cm</dd>
    <dt>Displacement</dt><dd>${Math.round(c.disp).toLocaleString('en-GB')} t</dd>
    <dt>TPC</dt><dd>${f1(c.tpc)} t/cm</dd>
    <dt>KM / KG</dt><dd>${f2(c.km)} / ${f2(c.kg)} m</dd>
    <dt>GM fluid</dt><dd>${f2(c.gmFluid)} m</dd>
    <dt>Speed through the water</dt><dd>${f1(sen.stw)} kn</dd>
    <dt>Mean depth / depth Froude no.</dt><dd>${k ? `${f1(k.modelDepth)} m / ${f2(k.fnh)}` : 'off the chart'}</dd>
    <dt>Least depth under her</dt><dd>${k ? `${f1(k.depth)} m` : '—'}</dd>
    <dt>Squat bow / stern</dt><dd>${k ? `${f2(k.squatBow)} / ${f2(k.squatStern)} m` : '—'}</dd>
    <dt>Heel (turn + wind${s.emergency.flood ? ' + list' : ''})</dt><dd>${k ? `${f1(Math.abs(k.heel.total))}°, bilge ${f2(k.heelSink)} m` : '—'}</dd>
    <dt>UKC now (least, at the ${k?.at ?? '—'})</dt><dd>${k ? `${f1(k.ukc)} m` : '—'}</dd>
    <dt>Wave allowance / net UKC</dt><dd>${k ? `${f1(k.allowance)} / ${f1(k.net)} m` : '—'}</dd>`;
  // The curve uses the same depth and speed magnitude as the live squat.
  drawSquatCurve($('#squat-curve'), c, k ? k.modelDepth : null, Math.abs(sen.stw));
  $('#condition').showModal();
}

/** Squat against speed at the present depth (Barrass bow and stern, ICORELS dashed), with own speed marked. */
function drawSquatCurve(canvas, c, depth, stw) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = 440, h = 240;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const css = getComputedStyle(canvas);
  const col = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const fg = css.color || '#ccc';
  const bg = col('--sq-bg', '#070c13');
  const plotBg = col('--sq-plot', '#090f18');
  const gridCol = col('--sq-grid', '#1a2739');
  const axisCol = col('--sq-axis', '#324763');
  const textCol = col('--sq-text', fg);
  const legendCol = col('--sq-legend', fg);
  const fnhFill = col('--sq-fnh-fill', 'rgba(255, 162, 58, 0.11)');
  const fnhLine = col('--sq-fnh-line', 'rgba(255, 162, 58, 0.48)');
  const fnhText = col('--sq-fnh-text', '#e8a85a');
  const primaryCol = col('--sq-primary', '#5ecbf2');
  const otherCol = col('--sq-other', '#859db8');
  const icorelsCol = col('--sq-icorels', '#b29cf0');
  const ownCol = col('--sq-own', '#66e6b8');
  const ownBg = col('--sq-own-bg', 'rgba(7, 12, 19, 0.88)');

  const monoFont = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const sansFont = '10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (!depth || depth <= c.mean) {
    ctx.fillStyle = textCol;
    ctx.font = sansFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No squat curve available', w / 2, h / 2);
    $('#squat-caption').textContent = 'No squat curve: own ship is off the chart or aground.';
    return;
  }

  // Up to a depth Froude number of 0.9 (the formulas lose meaning nearer the critical speed), at most 24 kn.
  const maxKn = Math.max(4, Math.floor(Math.min((0.9 * Math.sqrt(9.81 * depth)) / KN, 24)));
  const pts = squatCurve(c, depth, maxKn, 0.5);
  const maxVal = Math.max(...pts.map((p) => Math.max(p.bow, p.stern, Number.isFinite(p.icorels) ? p.icorels : 0)));
  const rawMax = Math.max(0.4, maxVal * 1.08);
  const yStep = rawMax <= 0.6 ? 0.2 : rawMax <= 3.5 ? 0.5 : rawMax <= 7 ? 1 : 2;
  const top = Math.ceil(rawMax / yStep) * yStep;

  const x0 = 48, x1 = w - 14, y0 = h - 32, y1 = 26;
  const X = (kn) => x0 + (kn / maxKn) * (x1 - x0);
  const Y = (m) => y0 - (m / top) * (y0 - y1);

  const bowPrimary = c.cb > 0.7;
  const primaryKey = bowPrimary ? 'bow' : 'stern';
  const otherKey = bowPrimary ? 'stern' : 'bow';

  // Plot well background
  ctx.fillStyle = plotBg;
  ctx.fillRect(x0, y1, x1 - x0, y0 - y1);

  // Shaded Fnh >= 0.6 band
  const knFnh = (KEEL_GUIDE.fnhCaution * Math.sqrt(9.81 * depth)) / KN;
  const hasFnhBand = knFnh < maxKn;
  const xFnh = hasFnhBand ? X(knFnh) : x1;
  if (hasFnhBand) {
    ctx.fillStyle = fnhFill;
    ctx.fillRect(xFnh, y1, x1 - xFnh, y0 - y1);
  }

  // Gridlines and axis ticks
  const xStep = maxKn <= 6 ? 1 : maxKn <= 12 ? 2 : 4;
  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.fillStyle = textCol;
  ctx.font = monoFont;
  ctx.beginPath();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let kn = 0; kn <= maxKn; kn += xStep) {
    const px = Math.round(X(kn)) + 0.5;
    if (kn > 0 && kn < maxKn) { ctx.moveTo(px, y0); ctx.lineTo(px, y1); }
    ctx.fillText(String(kn), X(kn), y0 + 4);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let m = 0; m <= top + 1e-9; m += yStep) {
    const py = Math.round(Y(m)) + 0.5;
    if (m > 0 && m < top - 1e-6) { ctx.moveTo(x0, py); ctx.lineTo(x1, py); }
    ctx.fillText(m.toFixed(1), x0 - 6, Y(m));
  }
  ctx.stroke();

  // Plot frame & axis borders
  ctx.strokeStyle = axisCol;
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y1 + 0.5, x1 - x0 - 1, y0 - y1 - 1);

  // Fnh 0.6 boundary line and label (drawn over gridlines for legibility)
  let fnhLabelLeft = Infinity, fnhLabelRight = -Infinity;
  if (hasFnhBand) {
    ctx.strokeStyle = fnhLine;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    const xFnhPx = Math.round(xFnh) + 0.5;
    ctx.moveTo(xFnhPx, y1);
    ctx.lineTo(xFnhPx, y0);
    ctx.stroke();
    ctx.setLineDash([]);
    const fnhLabel = `Fnh ${KEEL_GUIDE.fnhCaution.toFixed(1)}`;
    ctx.font = '600 9.5px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
    const fnhW = ctx.measureText(fnhLabel).width;
    ctx.fillStyle = fnhText;
    ctx.textBaseline = 'top';
    if (x1 - xFnh >= fnhW + 10) {
      ctx.textAlign = 'left';
      ctx.fillText(fnhLabel, xFnh + 4, y1 + 4);
      fnhLabelLeft = xFnh + 4;
      fnhLabelRight = xFnh + 4 + fnhW;
    } else {
      ctx.textAlign = 'right';
      ctx.fillText(fnhLabel, xFnh - 4, y1 + 4);
      fnhLabelLeft = xFnh - 4 - fnhW;
      fnhLabelRight = xFnh - 4;
    }
  }

  // Axis unit labels
  ctx.fillStyle = textCol;
  ctx.font = sansFont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Speed (kn)', (x0 + x1) / 2, h - 8);
  ctx.save();
  ctx.translate(12, (y0 + y1) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Squat (m)', 0, 0);
  ctx.restore();

  // Top legend
  const legendItems = [
    [bowPrimary ? 'Bow (Barrass)' : 'Stern (Barrass)', primaryCol, [], 2.2],
    [bowPrimary ? 'Stern' : 'Bow', otherCol, [2, 3], 1.4],
    ['ICORELS', icorelsCol, [6, 4], 1.5]
  ];
  ctx.font = sansFont;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let legX = x0;
  const legY = 13;
  for (const [label, color, dash, width] of legendItems) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(legX, legY);
    ctx.lineTo(legX + 16, legY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = legendCol;
    ctx.fillText(label, legX + 21, legY);
    legX += 21 + ctx.measureText(label).width + 14;
  }

  // Curves (clipped to plot box)
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y1, x1 - x0, y0 - y1);
  ctx.clip();
  const drawSeries = (key, color, dash, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const v = Number.isFinite(p[key]) ? Math.min(p[key], top * 2) : top * 2;
      (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(p.kn), Y(v));
    });
    ctx.stroke();
  };
  drawSeries('icorels', icorelsCol, [6, 4], 1.5);
  drawSeries(otherKey, otherCol, [2, 3], 1.35);
  drawSeries(primaryKey, primaryCol, [], 2.2);
  ctx.setLineDash([]);
  ctx.restore();

  // Own speed vertical guide, dot on primary curve, and value badge
  const actualStw = Number.isFinite(stw) ? Math.abs(stw) : 0;
  const ownKn = Math.min(maxKn, actualStw);
  const i0 = Math.min(pts.length - 1, Math.floor(ownKn / 0.5));
  const i1 = Math.min(pts.length - 1, i0 + 1);
  const p0 = pts[i0], p1 = pts[i1];
  const frac = p1.kn > p0.kn ? (ownKn - p0.kn) / (p1.kn - p0.kn) : 0;
  const ownSq = p0[primaryKey] + (p1[primaryKey] - p0[primaryKey]) * frac;
  const ox = X(ownKn);
  const oy = Y(Math.min(ownSq, top));
  const oxPx = Math.round(ox) + 0.5;

  ctx.strokeStyle = ownCol;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.35;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(oxPx, y1);
  ctx.lineTo(oxPx, oy);
  ctx.stroke();
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.moveTo(oxPx, oy);
  ctx.lineTo(oxPx, y0);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  ctx.fillStyle = plotBg;
  ctx.beginPath();
  ctx.arc(ox, oy, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ownCol;
  ctx.beginPath();
  ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '600 10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const tag = `${actualStw.toFixed(1)} kn · ${ownSq.toFixed(2)} m`;
  const bw = Math.ceil(ctx.measureText(tag).width) + 10;
  const bh = 16;
  let bx = ox - bw - 7;
  if (bx < x0 + 4) bx = ox + 8;
  bx = Math.max(x0 + 4, Math.min(x1 - bw - 4, bx));
  const nearFnhLabel = bx < fnhLabelRight + 4 && bx + bw > fnhLabelLeft - 4;
  const minY = nearFnhLabel ? y1 + 19 : y1 + 4;
  let by = oy - bh - 5;
  if (by < minY) by = oy + 7;
  by = Math.max(minY, Math.min(y0 - bh - 4, by));

  ctx.fillStyle = ownBg;
  ctx.fillRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, bw, bh);
  ctx.strokeStyle = ownCol;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, bw, bh);
  ctx.globalAlpha = 1;
  ctx.fillStyle = ownCol;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, bx + 5, by + bh / 2);

  $('#squat-caption').textContent = `Squat at ${depth.toFixed(1)} m depth: solid, Barrass ${primaryKey}; dotted, ${otherKey}; dashed, ICORELS bow. Shaded from Fnh ${KEEL_GUIDE.fnhCaution.toFixed(1)} (exercise guide).`;
}

/**
 * Full FX on a machine too slow for it (#159): each frame the 3D view is drawn feeds its interval (ms) to the
 * watch (js/fx-watch.js); when it fires, the line under the status offers Lite FX, once on this machine. Not in a
 * multiplayer exercise, which the reload would leave.
 */
function watchFx(gap) {
  const w = app.fxWatch;
  if (!w) return;
  if (document.hidden || app.net || !app.session || !app.view3d || app.view3d.failed || (app.layout !== 'window' && app.layout !== 'bridge')) {
    w.reset();
    return;
  }
  const fps = w.frame(gap);
  if (!fps) return;
  app.fxWatch = null;
  try { localStorage.setItem('bridge3d.fxOffered', '1'); } catch { /* private mode: offered again next time */ }
  $('#fx-offer-text').textContent = `The 3D view runs at ${Math.round(fps)} frames a second here.`;
  $('#fx-offer').hidden = false;
}

function status(text, kind = 'info') {
  const el = $('#status');
  el.textContent = text;
  el.dataset.kind = kind;
}

/* ── Service worker ───────────────────────────────────────────────────── */

async function registerWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // When the page last finished loading a file (see the update below).
  let lastTraffic = performance.now();
  new PerformanceObserver(() => { lastTraffic = performance.now(); }).observe({ type: 'resource' });
  // Someone at the controls (from the loading screen on, js/loader.js; and from now, since registering can
  // wait behind an update still coming in): see the update below.
  for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, markUsed, { capture: true, once: true, passive: true });
  const fresh = () => !document.documentElement.dataset.used;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    // A first visit loads the terrain atlases and the textured models (cached on first use, not at
    // install) before the service worker takes the page over, so they would never be cached; so does the
    // area's chart and grid (cached on first use too). Once it does, ask again for the atlases (Lite FX
    // uses none) and the area files this page used, and have the worker itself
    // fetch the model set this FX level uses (HD in full FX), so the 3D window has it offline.
    if (!navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const used = performance.getEntriesByType('resource').map((e) => e.name);
        for (const name of used) if (name.includes('/assets/environment/') || new URL(name).pathname.includes('/data/areas/')) fetch(name).catch(() => {});
        if (used.some((name) => new URL(name).pathname.includes('/models/'))) navigator.serviceWorker.controller?.postMessage({ type: 'CACHE_MODELS', set: app.view3d?.models?.hdSet ? 'hd' : 'std' });
      }, { once: true });
    }
    // A new version applies itself as the site opens: the update check runs on load, and a page nobody
    // has used yet loses nothing by reloading. Once someone is at the controls, or the page is on a
    // multiplayer session, the new worker waits and the next open applies it.
    let applying = false;
    const ready = () => fresh() && !app.net && !!reg.waiting && !!navigator.serviceWorker.controller;
    const apply = async () => {
      if (applying || !ready()) return;
      applying = true;
      // Ask for the takeover once the page's start-up traffic has settled: asked while the old worker was
      // still serving the page's files, Chrome left the new one waiting until every tab had closed.
      while (ready() && (document.readyState !== 'complete' || performance.now() - lastTraffic < 1500)) await new Promise((r) => setTimeout(r, 300));
      if (!ready()) { applying = false; return; }
      // Touched since it was asked: she keeps this version until the next open.
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (fresh() && !app.net) location.reload(); }, { once: true });
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    };
    apply();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') apply(); });
    });
  } catch (err) {
    console.warn('[pwa] registration failed', err);
  }
}

/* ── Boot ─────────────────────────────────────────────────────────────── */

async function boot() {
  const params = new URLSearchParams(location.search);
  // The URL's FX wins over the stored choice, either way.
  const fxParam = params.get('fx');
  app.lite = fxParam ? fxParam === 'lite' : localStorage.getItem('bridge3d.fx') === 'lite';
  app.modelSet = params.get('models');
  document.documentElement.dataset.fx = app.lite ? 'lite' : 'full';
  if (params.get('daylight') === 'night') document.documentElement.dataset.daylight = 'night';
  $('#btn-sound').addEventListener('click', () => { setSound(true); paintSound(); });
  paintSound();
  $('#btn-fx').setAttribute('aria-pressed', String(app.lite));
  $('#btn-fx').addEventListener('click', () => {
    localStorage.setItem('bridge3d.fx', app.lite ? 'full' : 'lite');
    // The switch is the choice now: drop the URL's FX, which would win over it.
    const url = new URL(location.href);
    if (url.searchParams.has('fx')) { url.searchParams.delete('fx'); location.replace(url); }
    else location.reload();
  });
  // Full FX with no choice made (no URL FX, no stored one) and never offered Lite here: watch the frames.
  app.fxWatch = !app.lite && !fxParam && !localStorage.getItem('bridge3d.fx') && !localStorage.getItem('bridge3d.fxOffered') ? createFxWatch() : null;
  app.watchFx = watchFx;   // for tests
  $('#fx-offer-lite').addEventListener('click', () => $('#btn-fx').click());
  $('#fx-offer-keep').addEventListener('click', () => { $('#fx-offer').hidden = true; });
  // Less motion on her bridge: the mariner's choice, kept; or the system's reduced-motion setting.
  app.steady = steadyPref();
  try {
    const rules = await (await fetch('./data/colreg-rules.json')).json();
    app.entries = rules.entries;
  } catch (err) { console.warn('[rules] not loaded', err); }
  app.ecdis = createEcdis($('#ecdis-panel'), {
  onAck: () => acknowledge(null, { at: 'ecdis' }),
  onFilter: app.setTargetFilter,
  onSelectTarget: (id) => { app.selected = app.selected === id ? null : id; },
  onSilence: () => { app.bam.silence(app.bamClock); readoutClock = 0; },
  onPalette: (p) => { app.radar.setPalette(p === 'day' ? 'day' : 'night'); },
  // On-scene coordination on the exercise's link (#121 step 5).
  osc: {
    ships: () => sarShips(),
    assign: (x) => { const end = app.net?.host ?? app.net?.station; if (!end?.sar?.(x)) status('The assignment did not go: one every 2 s, ships in the exercise only.', 'warning'); },
    sitrep: (text) => { if (!text || !app.net) return; showVhf(true); const box = $('#vhf-text'); box.value = text; box.focus(); }
  }
});
  app.ecdis.syncFilter(app.targetFilter.settings);
  filterChips = [...$$('.filter-chip')].map((el) => ({ el, radar: !!el.closest('#radar-panel'), count: -2 }));
// Browsers only start audio from a user gesture.
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { app.sound.unlock(); app.fogSound.unlock(); app.net?.talk?.unlock(); }, { capture: true });
  app.radar = createRadar($('#radar-canvas'), { lite: app.lite });
  app.radar.lite = app.lite;
  bindRadar();
  bindConning();
  bindKeys();
  bindExercise();
  buildSetup();
  bindMuster();
  bindInstructor();
  bindVhf();
  document.documentElement.dataset.embed = params.get('embed') === '1' ? '1' : '0';
  app.panes = createPanes($('#stations'), {
    bindWindow: bindPanelWindow,
    onBlocked: () => status('The browser blocked the new window: allow pop-ups for this site to open a panel on a second screen.'),
    onChange: () => { app.radar?.clear(); readoutClock = 0; app.screens?.sync(); },
  });
  // One, two or three screens: the ECDIS and the radar in windows of their own on the other screens.
  app.screens = createScreens({
    panes: app.panes,
    buttons: document.querySelectorAll('[data-screens]'),
    note: $('#screens-note'),
    // The page keeps the 3D window and the controls (a station layout of a panel going away would be empty).
    onOpen: () => { if (app.layout === 'ecdis' || app.layout === 'radar') setLayout('bridge'); },
  });
  app.screens.sync();
  setLayout(params.get('layout') ?? 'bridge');
  requestAnimationFrame(loop);
  if (params.get('no3d') !== '1') init3d().catch((err) => { console.error('[3d]', err); $('#window-note').hidden = false; });
  registerWorker();
  const quick = params.get('area');
  const play = params.get('play'), room = roomCode(params.get('room'));
  if (play === 'host' || play === 'join' || room) {
    // An invite (or the site's games window): the setup opens on multiplayer, with the code filled in.
    const f = $('#setup-form');
    f.elements.play.value = play === 'host' ? 'host' : 'join';
    if (room) f.elements.room.value = room;
    if (Object.hasOwn(NET_MODES, params.get('net') ?? '')) f.elements.net.value = params.get('net');
    if (params.get('name')) f.elements.name.value = params.get('name').slice(0, 20);
    // An invite to come aboard her ship as her helmsman or her OOW (js/net/crew.js).
    if (['helm', 'oow'].includes(params.get('crew'))) f.elements.crew.value = params.get('crew');
    // The instructor as the VTS (js/net/vts-seat.js).
    if (params.get('as') === 'vts') f.elements.hostas.value = 'vts';
    app.syncSetup();
    $('#setup').showModal();
  } else if (quick && findArea(quick)) {
    const { opts, ignored } = linkOptions(params, quick);
    await startSession(opts, { brief: params.get('brief') === '1' });
    if (ignored.length) status(`Ignored in the link: ${ignored.join(', ')} (not one of the setup choices); the defaults are used.`, 'warning');
  } else $('#setup').showModal();
  // The loading screen (js/loader.js) goes now.
  app.ready = true;
}

/**
 * This page and its scripts are one version. Not (a new version taken over by another tab while the page
 * loaded, so some of its scripts came from the new one: its HTML and this main.js differ, or the loading
 * screen saw the takeover): the page reloads into the version that serves it now, once for each such
 * pair; then it starts as it is.
 */
function oneVersion() {
  const page = document.querySelector('.brand .version')?.textContent.trim().replace(/^v/, '');
  const takenOver = !!document.documentElement.dataset.takenOver;
  if (!page || (page === APP_VERSION && !takenOver)) return true;
  try {
    const key = `bridge3d.versions.${page}.${APP_VERSION}${takenOver ? '.taken-over' : ''}`;
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, '1');
  } catch {
    return true;
  }
  console.warn(`[boot] page v${page}, app v${APP_VERSION}${takenOver ? ', a new version took over' : ''}: reloading`);
  location.reload();
  return false;
}

// (A takeover the loading screen heard and is still marking, js/loader.js: its mark waited for, then read.)
Promise.resolve(globalThis.bridge3dMarking).then(() => {
  if (oneVersion()) boot().catch((err) => dispatchEvent(new CustomEvent('bridge3d:boot-failed', { detail: err })));
});

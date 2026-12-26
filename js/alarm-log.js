/* The ship's alarm log as the alarm monitoring system shows it: on the wheelhouse's monitor
   (js/bridge-gauges.js, the last LOG_ROWS of them) and in full (js/alarm-panel.js). The entries are the
   alert manager's journal (js/bam.js). No DOM here. */

/** Alarms on the wheelhouse's monitor. */
export const LOG_ROWS = 16;

/** What an entry's state is called on the monitor and in the log. */
export const STATE_TEXT = Object.freeze({ unack: 'UNACK', ack: 'ACK', active: 'ACTIVE', rectified: 'CLR UNACK', cleared: 'CLEARED' });

// The system an alert comes from, by its id (js/main.js `conditions`, js/passage.js): the first that fits.
const SYSTEMS = [
  [/^(emergency$|em-)/, 'FIRE/EMCY'],
  [/^(mob|pilot-water|sar|sart-.*)$/, 'SAFETY'],
  [/^(steering-|off-heading)/, 'STEERING'],
  [/^blackout$/, 'POWER'],
  [/^(gnss-|pos-)/, 'POSITION'],
  [/^(cpa-|new-|lost-|ais-)/, 'TARGETS'],
  [/^(egc-|dsc-|navtex-)/, 'GMDSS'],
  [/^(ukc|squat|heel)$/, 'HULL'],
  [/^depth-alarm$/, 'SOUNDER'],
  [/^anchor-/, 'ANCHOR'],
  [/^rule-/, 'RULES']
];
/** The system the alert `id` comes from; the ECDIS and its route monitor have the rest. */
export const alarmSystem = (id) => SYSTEMS.find(([re]) => re.test(id))?.[1] ?? 'ECDIS';

/** Whether an entry is on now, and whether it waits for an acknowledgement. */
export const isOn = (e) => e.cleared === null;
export const isWaiting = (e) => e.state === 'unack' || e.state === 'rectified';

/** How many of the journal are on, wait for an acknowledgement, and are logged in all. */
export function logCounts(journal) {
  let on = 0, waiting = 0;
  for (const e of journal) { if (isOn(e)) on++; if (isWaiting(e)) waiting++; }
  return { on, waiting, all: journal.length };
}

/** The time of day (UTC) `hh:mm:ss` at `t` s of a run that began at `utc0` s of the day. */
export function utcClock(utc0, t) {
  const s = (((Math.floor((utc0 ?? 0) + t)) % 86400) + 86400) % 86400;
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
}

/** `text` in at most `n` characters, cut at a word with an ellipsis. */
export function clip(text, n) {
  if (text.length <= n) return text;
  const cut = text.slice(0, n - 1), space = cut.lastIndexOf(' ');
  return `${(space > n * 0.7 ? cut.slice(0, space) : cut).replace(/[\s,:;.(]+$/, '')}…`;
}

/**
 * The machinery's state over the list, as [title, value, tone] with tone 'ok', 'idle' or 'bad', from the
 * console's feed (js/main.js `consoleFeed`). Only what the simulator has: no temperatures or pressures.
 */
export function machineryTiles(f) {
  const m = f?.machinery;
  if (!m) return [];
  const out = Math.round((f.engine ?? 0) * 100), dead = m.power !== 'main';
  return [
    ['MAIN ENGINE', dead ? 'NOT READY' : out > 0 ? 'AHEAD' : out < 0 ? 'ASTERN' : 'STOPPED', dead ? 'bad' : out ? 'ok' : 'idle'],
    ['ORDER', m.order.toUpperCase(), 'idle'],
    ['OUTPUT', `${Math.abs(out)} %`, 'idle'],
    ['POWER', { main: 'MAIN', emergency: 'EMERGENCY', dead: 'BLACKOUT' }[m.power] ?? '—', dead ? 'bad' : 'ok'],
    ['STEERING', m.steering === 'jam' ? 'JAMMED' : m.steering === 'failed' ? 'FAILED' : f.steerMode === 'auto' ? 'AUTO' : f.steerMode === 'nfu' ? 'NFU' : 'HAND', m.steering ? 'bad' : 'ok'],
    ['POSITION', m.gnss === 'lost' ? 'GNSS LOST' : m.dr ? 'DR' : 'GNSS', m.gnss === 'lost' ? 'bad' : m.dr ? 'idle' : 'ok']
  ];
}

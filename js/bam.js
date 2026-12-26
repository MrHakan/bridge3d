/* ==========================================================================
   Bridge 3D — Bridge alert management (BAM)
   --------------------------------------------------------------------------
   Alert states after MSC.302(87) and the ECDIS standard MSC.530(106):

   - alarm: flashing and audible until acknowledged, then steady until the
     condition is rectified; an unacknowledged category A/B alarm sounds
     again 30 s after it was silenced.
   - warning: a momentary audible signal and flashing until acknowledged,
     then steady; an unacknowledged warning is repeated after 5 min.
   - caution: steady, no sound, no acknowledgement; clears itself.

   A rectified alert that was never acknowledged stays listed (steady, no
   sound) until acknowledged. One action acknowledges one alert (the most
   important unacknowledged one, or the one named); one action silences all.
   The last 20 events are kept for the alert history, and every alert raised
   in the journal (the alarm log: when it came, was acknowledged and cleared).

   Pure state: the caller feeds the current conditions with the time (s) and
   renders the list; sound is played by the caller from `audible`.
   ========================================================================== */
import { audioContext, output } from './sound-out.js';

export const PRIORITY = Object.freeze({ alarm: 3, warning: 2, caution: 1 });
export const BAM_TIMING = Object.freeze({ silenceS: 30, warningRepeatS: 300, historySize: 20, journalSize: 1000 });

/**
 * @typedef {{id:string, level:'alarm'|'warning'|'caution', text:string, category?:'A'|'B'|'C', source?:string}} Condition
 */

export function createAlertManager({ timing = BAM_TIMING } = {}) {
  /** id → alert */
  const alerts = new Map();
  const history = [];
  /** The alarm log, newest first: one entry an alert, from its raising until it has cleared and been acknowledged. */
  const journal = [];
  let rev = 0, no = 0;
  let silencedUntil = -Infinity;
  let seq = 0;

  function log(a, event, t) {
    history.unshift({ t, id: a.id, level: a.level, text: a.text, event });
    if (history.length > timing.historySize) history.length = timing.historySize;
  }

  /** A new entry in the journal; `at` is the run's time (s), which goes on faster than `t` under time warp. */
  function enter(a, at) {
    a.entry = { no: ++no, id: a.id, level: a.level, text: a.text, state: a.state, raised: at, acked: null, cleared: null };
    journal.unshift(a.entry);
    if (journal.length > (timing.journalSize ?? BAM_TIMING.journalSize)) journal.pop();
    rev++;
  }
  /** The alert's entry follows it; it keeps the highest level it reached. */
  function note(a, change = {}) {
    Object.assign(a.entry, { state: a.state }, change);
    rev++;
  }

  /**
   * Feeds the active conditions at time t (s).
   * @param {Condition[]} conditions
   * @param {number} t
   * @param {number} at the run's time (s), for the journal
   */
  function update(conditions, t, at = t) {
    const live = new Set();
    for (const c of conditions) {
      live.add(c.id);
      let a = alerts.get(c.id);
      if (!a || a.state === 'cleared') {
        a = { id: c.id, level: c.level, category: c.category ?? 'B', source: c.source ?? '', text: c.text, raised: t, announced: t, unackSince: t, state: c.level === 'caution' ? 'active' : 'unack', active: true, seq: seq++, silencedUntil: -Infinity };
        alerts.set(c.id, a);
        log(a, 'raised', t);
        enter(a, at);
        continue;
      }
      a.text = c.text;
      // A condition that returns while its rectified alert still waits for acknowledgement is unacknowledged again.
      if (!a.active) { a.active = true; if (a.state === 'rectified') { a.state = 'unack'; a.announced = a.unackSince = t; a.silencedUntil = -Infinity; log(a, 'raised', t); } note(a, { cleared: null }); }
      // Escalation in level re-announces, audibly even inside an earlier silence.
      if (PRIORITY[c.level] > PRIORITY[a.level]) { a.level = c.level; a.state = 'unack'; a.announced = a.unackSince = t; a.silencedUntil = -Infinity; log(a, 'raised', t); note(a, { level: PRIORITY[a.level] > PRIORITY[a.entry.level] ? a.level : a.entry.level, text: a.text, acked: null }); }
      // A condition that eases takes the lower level; a caution needs no acknowledgement.
      else if (PRIORITY[c.level] < PRIORITY[a.level]) { a.level = c.level; if (c.level === 'caution') a.state = 'active'; log(a, 'lowered', t); note(a); }
      // An unacknowledged warning is repeated after warningRepeatS.
      if (a.level === 'warning' && a.state === 'unack' && t - a.announced >= timing.warningRepeatS) { a.announced = t; log(a, 'repeated', t); }
    }
    for (const a of alerts.values()) {
      if (live.has(a.id) || !a.active) continue;
      a.active = false;
      log(a, 'rectified', t);
      if (a.state === 'unack') a.state = 'rectified';
      else alerts.delete(a.id);
      note(a, { cleared: at, ...(a.state === 'rectified' ? {} : { state: 'cleared' }) });
    }
    return list(t);
  }

  /** The alert list, most important first: unacknowledged alarms, alarms, warnings, cautions. */
  function list(t = 0) {
    return [...alerts.values()]
      .map((a) => ({
        id: a.id, level: a.level, text: a.text, state: a.state, active: a.active, category: a.category, source: a.source,
        flashing: a.state === 'unack', audible: a.state === 'unack' && a.active && audibleFor(a, t), since: a.raised, announced: a.announced,
        unackSince: a.unackSince
      }))
      .sort((x, y) => (Number(y.state === 'unack') - Number(x.state === 'unack')) || PRIORITY[y.level] - PRIORITY[x.level] || alerts.get(x.id).seq - alerts.get(y.id).seq);
  }

  function audibleFor(a, t) {
    if (a.level === 'caution') return false;
    if (t < a.silencedUntil) return false;
    // A warning sounds once (momentary) when announced; an alarm sounds until acknowledged.
    if (a.level === 'warning') return t - a.announced < 1.5;
    return true;
  }

  /** Acknowledges one alert: the named one, else the most important unacknowledged (`at`: the run's time, for the journal). */
  function acknowledge(id = null, t = 0, at = t) {
    const pending = list(t).filter((a) => a.state === 'unack' || a.state === 'rectified');
    const target = id ? pending.find((a) => a.id === id) : pending[0];
    if (!target) return null;
    const a = alerts.get(target.id);
    log(a, 'acknowledged', t);
    const gone = a.state === 'rectified';
    if (gone) alerts.delete(a.id);
    else a.state = 'ack';
    note(a, { acked: at, ...(gone ? { state: 'cleared' } : {}) });
    return target.id;
  }

  /**
   * Silences the alerts sounding now for silenceS; unacknowledged alarms sound again after it.
   * An alert raised (or escalated) later sounds at once.
   */
  function silence(t) {
    silencedUntil = t + timing.silenceS;
    for (const a of alerts.values()) if (a.state === 'unack' && a.active && a.level !== 'caution') a.silencedUntil = t + timing.silenceS;
  }

  const audible = (t) => list(t).some((a) => a.audible);
  const reset = () => { alerts.clear(); history.length = journal.length = 0; no = 0; rev++; silencedUntil = -Infinity; };

  return { update, list, acknowledge, silence, audible, history, journal, reset, /** Changes with the journal. */ get rev() { return rev; }, get silencedUntil() { return silencedUntil; } };
}

/**
 * Sound patterns after the IEC TC80 bridge alert management guide for mariners
 * (Table 2): an alarm is three short signals repeated every 7–10 s until it is
 * acknowledged, silenced or rectified; a warning two short signals when it is
 * announced (the manager repeats the announcement while it stays
 * unacknowledged); a caution is silent.
 */
export const ALERT_SOUND = Object.freeze({
  alarm: Object.freeze({ pulses: 3, freq: 2600, pulseS: 0.12, gapS: 0.1, repeatS: 7 }),
  warning: Object.freeze({ pulses: 2, freq: 1700, pulseS: 0.15, gapS: 0.12 })
});

/**
 * Alert sound through Web Audio (created on the first user gesture, as
 * browsers require), in the patterns of ALERT_SOUND. Call `update(list)` with
 * the alert list a few times a second.
 */
export function createAlertSound() {
  let ctx = null, nextAlarm = 0;
  const heard = new Set();
  function unlock() {
    try {
      ctx ??= audioContext();
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
  }
  function tone(at, freq, len) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.06, at + 0.01);
    g.gain.setValueAtTime(0.06, at + len - 0.02);
    g.gain.linearRampToValueAtTime(0, at + len);
    o.connect(g).connect(output(ctx));
    o.start(at); o.stop(at + len + 0.02);
  }
  function update(list) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const burst = (p) => { for (let i = 0; i < p.pulses; i++) tone(now + 0.02 + i * (p.pulseS + p.gapS), p.freq, p.pulseS); };
    const alarm = list.some((a) => a.audible && a.level === 'alarm');
    if (!alarm) nextAlarm = 0;   // a new alarm sounds at once
    else if (now >= nextAlarm) { burst(ALERT_SOUND.alarm); nextAlarm = now + ALERT_SOUND.alarm.repeatS; }
    for (const a of list) {
      if (!a.audible || a.level !== 'warning') continue;
      const key = `${a.id}@${a.announced}`;
      if (heard.has(key)) continue;
      heard.add(key);
      burst(ALERT_SOUND.warning);
    }
    if (heard.size > 200) heard.clear();
  }
  return { unlock, update, get running() { return ctx?.state === 'running'; } };
}

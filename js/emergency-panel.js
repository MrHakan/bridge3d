/** The fire and flooding panel (js/emergency.js): the general alarm's blasts, the detection or damage control board. */
import { GENERAL_ALARM } from './emergency.js';
import { timeline, whistleHz } from './fog.js';
import { soundOn } from './sound-out.js';

// The page's helpers, given by js/main.js as it loads.
let app, $;
export function initEmergencyPanel(page) { ({ app, $ } = page); }

const generalBlasts = timeline(GENERAL_ALARM);
let emNext = 0, emBlast = 0, emButtons;
export function startEmergency(s) {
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

export function paintEmergency(s) {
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

/** The general alarm sounded again from its first blast. */
export function rearmAlarm() { emNext = emBlast = 0; }

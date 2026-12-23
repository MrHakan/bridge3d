/* The solo watch uses the same VHF window and RT log as the bridge. */
import { heliOptions, HELI_GUIDE as G, windText } from './heli.js';
import { NM } from './colreg/sim-core.js';

export function syncHeli(f, changed) {
  const a = f.elements, choice = a.heli, set = heliOptions(a.ship.value);
  choice.disabled = a.play.value !== 'solo';
  if (choice.disabled || (changed && Object.hasOwn(set, changed.name) && changed.value !== set[changed.name])) choice.value = 'off';
  if (choice.value === 'drill') for (const [key, value] of Object.entries(set)) a[key].value = value;
}

const phases = { waiting: 'Await MRCC', approach: 'Approach from astern', lower: 'Lowering winchman', deck: 'Winchman on deck', lift: 'Hoisting stretcher', abort: 'Breaking off', leave: 'Casualty aboard', clear: 'Clear' };
const heading = a => `${String(Math.round(a) % 360).padStart(3, '0')}°`;

export function heliPanel(s, append, show) {
  const h = s.heli, panel = document.querySelector('#heli'), form = document.querySelector('#vhf-form');
  panel.replaceChildren();
  panel.hidden = !h;
  form.hidden = !!h;
  document.querySelector('#vhf').classList.toggle('medevac', !!h);
  document.querySelector('#btn-vhf').hidden = !h && !s.options.net;
  if (!h) return null;
  const info = document.createElement('div'), checks = document.createElement('div');
  const boxes = h.items.map((item, i) => {
    const label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => { h.check(i, box.checked); paint(); });
    label.append(box, item);
    checks.append(label);
    return box;
  });
  const report = document.createElement('button');
  report.type = 'button'; report.className = 'primary';
  report.addEventListener('click', () => {
    if (s.dsc.channel !== 6) s.dsc.setChannel(6);
    else h.report();
    paint();
  });
  panel.append(info, checks, report);
  let heard = 0;
  function paint() {
    const log = s.dsc.rtLog;
    while (heard < log.length) {
      const m = log[heard++];
      if (heard === 1) show(true);
      append(m);
    }
    const m = h.motion, wait = Math.ceil(G.etaS - s.time);
    const phase = phases[h.phase] ?? h.reason ?? `Steady ${Math.floor(h.steady)} / ${G.steadyS} s`;
    const rv = h.joined ? 'On station' : `RV ${heading(h.bearing)} ${(h.range / NM).toFixed(2)} NM${wait > 0 ? ` · ETA ${wait} s` : ''}`;
    const text = h.phase === 'waiting' ? 'Casualty aboard · Await MRCC' : `${rv} · ${phase}\nHDG ${heading(m.heading)} → ${heading(h.course)} · ${m.speed.toFixed(1)} kn · roll ${m.roll.toFixed(1)}°\nWind ${windText(m)} · aim port 30°`;
    if (info.textContent !== text) info.textContent = text;
    checks.hidden = h.joined || h.phase === 'waiting';
    for (let i = 0; i < boxes.length; i++) {
      boxes[i].checked = h.checks[i]; boxes[i].disabled = !!s.result;
    }
    report.hidden = h.phase === 'waiting' || (h.joined && s.dsc.channel === 6);
    report.disabled = !!s.result || (s.dsc.channel === 6 && h.readyAt === null);
    const title = s.dsc.channel !== 6 ? 'Tune Ch 6' : h.reported === null ? 'Report course, speed and wind' : 'Update report · Ch 6';
    if (report.textContent !== title) report.textContent = title;
  }
  paint();
  return paint;
}

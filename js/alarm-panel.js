/* The ship's alarm log in full (#alarms-panel): every alarm of the run, the newest on top, with when it came, was
   acknowledged and cleared. The FPS view's alarm monitor (js/bridge-gauges.js) opens it over the view, the conning
   panel's Alarm log button over the other stations. The entries are js/bam.js's journal, read by js/alarm-log.js. */

import { STATE_TEXT, alarmSystem, isOn, isWaiting, logCounts, machineryTiles, utcClock } from './alarm-log.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/** The log's views: which entries each lists, and what it says with none. */
const VIEWS = Object.freeze({
  all: { label: 'All', of: () => true, none: 'No alarms in this run yet.' },
  on: { label: 'On now', of: isOn, none: 'No alarm is on.' },
  unack: { label: 'Unacknowledged', of: isWaiting, none: 'Nothing waits for an acknowledgement.' }
});

/**
 * @param {HTMLElement} host
 * @param {{feed: () => object|null, onAck: (id: string|null) => void, onSilence: () => void, onClose: () => void, elsewhere?: (id: string) => string}} o
 *   feed: the console's (js/main.js `consoleFeed`: `alarms`, `machinery`); elsewhere: the station an alert must be
 *   acknowledged at when not here (a category A one), or ''
 */
export function createAlarmPanel(host, { feed, onAck, onSilence, onClose, elsewhere = () => '' }) {
  let view = 'all', painted = '';
  host.innerHTML = `
    <header class="alog-head">
      <h2>Alarm log</h2>
      <p class="alog-count" aria-live="polite"></p>
      <button type="button" data-alog="ack" title="Acknowledge the most important alarm waiting (K)">ACK</button>
      <button type="button" data-alog="silence" title="Silence the alarms sounding now for 30 s (M)">SILENCE</button>
      <button type="button" data-alog="close">Close</button>
    </header>
    <dl class="alog-machinery" aria-label="Machinery"></dl>
    <div class="alog-views" role="group" aria-label="Show">${Object.entries(VIEWS).map(([k, v]) => `<button type="button" data-alog-view="${k}">${v.label}</button>`).join('')}</div>
    <div class="alog-scroll" tabindex="0" role="region" aria-label="Alarms, the newest first">
      <table class="alog-table">
        <thead><tr><th scope="col">No.</th><th scope="col">Raised UTC</th><th scope="col">System</th><th scope="col">Priority</th><th scope="col">Alarm</th><th scope="col">State</th><th scope="col">Acknowledged</th><th scope="col">Cleared</th></tr></thead>
        <tbody></tbody>
      </table>
      <p class="alog-none"></p>
    </div>`;
  const q = (s) => host.querySelector(s), body = q('tbody'), scroll = q('.alog-scroll'), count = q('.alog-count'), machinery = q('.alog-machinery'), none = q('.alog-none');

  host.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.alogView) view = b.dataset.alogView;
    else if (b.dataset.ack) onAck(b.dataset.ack);
    else if (b.dataset.alog === 'ack') onAck(null);
    else if (b.dataset.alog === 'silence') onSilence();
    else if (b.dataset.alog === 'close') { onClose(); return; }
    paint();
  });

  const row = (e, utc0) => {
    const at = (t) => (t === null ? '—' : utcClock(utc0, t)), there = isWaiting(e) ? elsewhere(e.id) : '';
    const state = !isWaiting(e) ? '' : there ? `<span class="alog-there">at the ${esc(there)}</span>` : `<button type="button" data-ack="${esc(e.id)}" aria-label="Acknowledge: ${esc(e.text)}">ACK</button>`;
    return `<tr class="al-${e.level}${isWaiting(e) ? ' is-unack' : ''}${isOn(e) ? ' is-on' : ''}"><td>${e.no}</td><td>${at(e.raised)}</td><td>${alarmSystem(e.id)}</td><td class="alog-level">${e.level}</td><td class="alog-text">${esc(e.text)}</td><td>${STATE_TEXT[e.state]}</td><td>${state || at(e.acked)}</td><td>${at(e.cleared)}</td></tr>`;
  };

  /** Written anew only when something in it changed; the place she had scrolled to, and her button, are kept. */
  function paint() {
    if (host.hidden) return;
    const f = feed(), a = f?.alarms, tiles = machineryTiles(f), n = logCounts(a?.journal ?? []);
    const list = (a?.journal ?? []).filter(VIEWS[view].of), key = `${a?.rev}|${view}|${tiles}|${list.map((e) => (isWaiting(e) ? elsewhere(e.id) : '')).join()}`;
    if (key === painted) return;
    painted = key;
    count.textContent = `${n.on} on · ${n.waiting} unacknowledged · ${n.all} logged`;
    machinery.innerHTML = tiles.map(([title, value, tone]) => `<div data-tone="${tone}"><dt>${title}</dt><dd>${esc(value)}</dd></div>`).join('');
    for (const b of host.querySelectorAll('[data-alog-view]')) b.setAttribute('aria-pressed', String(b.dataset.alogView === view));
    q('[data-alog="ack"]').disabled = !(a?.journal ?? []).some((e) => isWaiting(e) && !elsewhere(e.id));
    const top = scroll.scrollTop, held = host.ownerDocument.activeElement?.dataset?.ack;
    body.innerHTML = list.map((e) => row(e, a.utc0)).join('');
    none.textContent = list.length ? '' : VIEWS[view].none;
    scroll.scrollTop = top;
    // The button she pressed has gone with its alarm: on to the next one waiting, else the list.
    if (held) (body.querySelector(`[data-ack="${CSS.escape(held)}"]`) ?? body.querySelector('[data-ack]') ?? scroll).focus({ preventScroll: true });
  }
  return { paint };
}

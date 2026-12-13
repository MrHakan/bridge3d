/* ==========================================================================
   Bridge 3D — NAVTEX receiver panel (DOM)
   --------------------------------------------------------------------------
   The GMDSS station's NAVTEX unit: the message list and the reader (F1),
   the station and subject setup (F2) and the alarm's ACK. The receiver
   itself is js/gmdss/navtex.js.
   ========================================================================== */

import { NAVTEX_SUBJECTS, NAVTEX_LOCKED, NAVTEX_LETTERS } from './navtex.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const NAVTEX_PAGES = Object.freeze([
  { id: 'msgs', key: 'F1', label: 'Messages' },
  { id: 'setup', key: 'F2', label: 'Setup' }
]);
const SHORT = { A: 'NAV WARNING', B: 'MET WARNING', D: 'SAR', E: 'FORECAST', L: 'NAV WARNING' };

/**
 * @param {HTMLElement} root  #navtex
 * @param {object} o
 * @param {(text:string, level?:string) => void} o.status
 * @param {() => void} [o.onAck]  the alarm answered on the unit
 */
export function createNavtexPanel(root, { status, onAck = () => {} }) {
  const q = (sel) => root.querySelector(sel);
  const screen = q('.navtex-screen');
  let nav = null, page = 'msgs', shown = null, drawn = '', statusHtml = '', reading = false;

  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !nav) return;
    const [act, arg] = (b.dataset.navtex ?? '').split(':');
    switch (act) {
      case 'page': show(arg); return;
      case 'msg': {
        const was = nav.alarm;
        shown = arg;
        nav.read(arg);
        reading = true;
        if (was && !nav.alarm) onAck();
        break;
      }
      case 'ack': if (nav.ack()) onAck(); break;
      case 'station':
        nav.toggleStation(arg);
        if (arg === nav.home?.id && !nav.accept.stations.has(arg)) status(`NAVTEX: ${nav.home.name.replace(' (fictional)', '')} (${arg}) rejected: its warnings for these waters will not be printed.`, 'warning');
        break;
      case 'subject':
        if (!nav.toggleSubject(arg)) status(`NAVTEX: ${arg} (${NAVTEX_SUBJECTS[arg] ?? 'not used'}) cannot be rejected.`, 'warning');
        break;
      default: return;
    }
    paint(true);
  });
  root.addEventListener('keydown', (ev) => {
    const k = NAVTEX_PAGES.find((p) => p.key === ev.key);
    if (k) { ev.preventDefault(); ev.stopPropagation(); show(k.id); return; }
    // The setup's grids and the message list: one tab stop each, the arrows move along them.
    const grid = ev.target.closest('.navtex-grid, .navtex-list');
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -Infinity, End: Infinity }[ev.key];
    if (!grid || step === undefined) return;
    const cells = [...grid.querySelectorAll('button')];
    const at = cells.indexOf(ev.target.closest('button'));
    const cols = ev.key === 'ArrowDown' || ev.key === 'ArrowUp' ? Math.max(1, Math.round(grid.clientWidth / (cells[0]?.offsetWidth || grid.clientWidth))) : 1;
    const to = Math.max(0, Math.min(cells.length - 1, Number.isFinite(step) ? at + step * cols : step < 0 ? 0 : cells.length - 1));
    ev.preventDefault(); ev.stopPropagation();
    rove(grid, cells[to]);
    cells[to]?.focus();
  });
  /** The grid's one tab stop on `cell`. */
  function rove(grid, cell) {
    for (const b of grid.querySelectorAll('button')) b.tabIndex = b === cell ? 0 : -1;
  }
  q('.navtex-keys').innerHTML = NAVTEX_PAGES.map((p) => `<button type="button" data-navtex="page:${p.id}" data-page="${p.id}" aria-pressed="false"><kbd>${p.key}</kbd> ${p.label}${p.id === 'msgs' ? ' <span class="navtex-unread" hidden></span>' : ''}</button>`).join('');

  function show(id) {
    if (!NAVTEX_PAGES.some((p) => p.id === id)) return;
    page = id;
    drawn = '';
    paint(true);
    q(`[data-page="${id}"]`)?.focus();
  }

  function body() {
    if (page === 'setup') {
      const near = new Map(nav.stations.map((s) => [s.id, s]));
      const st = NAVTEX_LETTERS.map((l) => {
        const s = near.get(l);
        return `<button type="button" class="navtex-cell${s ? ' near' : ''}" data-navtex="station:${l}" aria-pressed="${nav.accept.stations.has(l)}" title="${s ? `${esc(s.name)}, ${Math.round(s.distNm)} NM` : `Station ${l}`}"><span>${l}</span>${s ? `<small>${esc(s.name.replace(' (fictional)', ''))}</small>` : ''}</button>`;
      }).join('');
      const sub = NAVTEX_LETTERS.filter((l) => NAVTEX_SUBJECTS[l]).map((l) => {
        const locked = NAVTEX_LOCKED.includes(l);
        const on = locked || nav.accept.subjects.has(l);
        return `<button type="button" class="navtex-cell${locked ? ' locked' : ''}" data-navtex="subject:${l}" data-subject="${l}" aria-pressed="${on}" aria-disabled="${locked}" title="${esc(NAVTEX_SUBJECTS[l])}${locked ? ': cannot be rejected' : ''}"><span class="navtex-code">${l}</span><small>${esc(NAVTEX_SUBJECTS[l])}</small><span class="navtex-tag" aria-hidden="true">${locked ? 'LOCK' : on ? 'ON' : 'OFF'}</span></button>`;
      }).join('');
      const inRange = nav.stations.map((s) => `${s.id} ${esc(s.name.replace(' (fictional)', ''))}`).join(', ') || 'none';
      return `<div class="navtex-title"><span>F2 · RECEIVER SETUP</span><span class="navtex-title-meta">518 kHz · B1 / B2</span></div>
        <p class="navtex-line">STATIONS (B1) <span class="navtex-dim">· in range: ${inRange}</span></p>
        <div class="navtex-grid navtex-stations" role="group" aria-label="Stations (B1), arrow keys to move">${st}</div>
        <p class="navtex-line">MESSAGE TYPES (B2) <span class="navtex-dim">· A, B, D, L locked</span></p>
        <div class="navtex-grid navtex-subjects" role="group" aria-label="Message types (B2), arrow keys to move">${sub}</div>
        ${nav.rejected.length ? `<p class="navtex-line navtex-dim">${nav.rejected.length} message${nav.rejected.length > 1 ? 's' : ''} rejected by this setting.</p>` : ''}`;
    }
    const unread = nav.messages.filter((x) => x.readAt === null).length;
    const list = nav.messages.slice().reverse().map((m) => `<button type="button" class="navtex-msg${m.readAt === null ? ' unread' : ''}" data-navtex="msg:${m.uid}" data-subject="${m.subject}" aria-pressed="${m.uid === shown}">
        <span class="navtex-dot" aria-hidden="true"></span><span class="mono navtex-id">${m.id}</span><span class="mono navtex-utc">${m.utc}</span><span class="navtex-subj">${SHORT[m.subject] ?? esc(NAVTEX_SUBJECTS[m.subject]).toUpperCase()}</span>${m.readAt === null ? '<span class="ec-sr">, unread</span>' : ''}</button>`).join('');
    const m = nav.messages.find((x) => x.uid === shown);
    return `<div class="navtex-title"><span>F1 · RECEIVED MESSAGES</span><span class="navtex-title-meta">${nav.messages.length} STORED${unread ? ` · ${unread} UNREAD` : ''}</span></div>
      <div class="navtex-split">
        <div class="navtex-list-pane">
          <div class="navtex-list-head" aria-hidden="true"><span></span><span>ID</span><span>UTC</span><span>TYPE</span></div>
          <div class="navtex-list" role="group" aria-label="Messages, arrow keys to move">${list || '<p class="navtex-line navtex-dim">NO MESSAGES</p>'}</div>
        </div>
        <div class="navtex-paper" data-empty="${!m}" data-subject="${m?.subject ?? ''}">
          <div class="navtex-paper-head" aria-hidden="true"><span>518 kHz · NAVTEX PRINT</span><span>${m ? `${m.id} · ${m.utc}Z` : 'STANDBY'}</span></div>
          <pre class="navtex-pre" tabindex="-1" aria-label="${m ? `Message ${m.id}` : 'No message open'}" data-subject="${m?.subject ?? ''}">${m ? esc(nav.frame(m)) : 'Select a message.'}</pre>
        </div>
      </div>`;
  }

  function paint(force = false) {
    if (!nav) return;
    const ringing = nav.alarm && !nav.alarmAck;
    // The status line is a live region: written only when it changes.
    const html = `<span class="gmdss-lamp" data-lamp="freq" data-on="true">518 kHz</span>`
      + `<span class="gmdss-lamp" data-lamp="station" data-on="${!!nav.home}">${nav.home ? `${nav.home.id} ${esc(nav.home.name.replace(' (fictional)', ''))}` : 'NO STATION'}</span>`
      + `<span class="gmdss-lamp" data-lamp="alarm" data-alarm="${ringing}"${nav.alarm && nav.alarmAck ? ' data-ack="true"' : ''}>ALARM</span>`;
    if (html !== statusHtml) { q('.navtex-status').innerHTML = html; statusHtml = html; }
    const clock = `${nav.hhmm()} UTC`;
    if (q('.navtex-clock').textContent !== clock) q('.navtex-clock').textContent = clock;
    const unread = nav.messages.filter((x) => x.readAt === null).length;
    const u = q('.navtex-unread');
    u.hidden = !unread;
    if (u.textContent !== String(unread)) u.textContent = String(unread);
    q('.navtex-ack').disabled = !ringing;
    root.classList.toggle('alarm', ringing);
    for (const b of root.querySelectorAll('[data-page]')) b.setAttribute('aria-pressed', String(b.dataset.page === page));
    const key = `${page}:${nav.rev}:${shown}`;
    if (!force && key === drawn) return;
    drawn = key;
    const had = screen.contains(document.activeElement) ? document.activeElement.dataset.navtex : null;
    screen.innerHTML = body();
    for (const g of screen.querySelectorAll('.navtex-grid, .navtex-list')) {
      const cells = [...g.querySelectorAll('button')];
      rove(g, cells.find((b) => b.dataset.navtex === had) ?? cells.find((b) => b.getAttribute('aria-pressed') === 'true') ?? cells[0]);
    }
    // A message opened: the focus to the printout, so it is read out.
    if (reading) { reading = false; q('.navtex-pre')?.focus({ preventScroll: true }); } else if (had) screen.querySelector(`[data-navtex="${had}"]`)?.focus();
  }

  return {
    paint,
    show,
    page: () => page,
    /** The focus to the unit (the page's key). */
    focus() { q(`[data-page="${page}"]`)?.focus({ preventScroll: true }); },
    /** True when the element is in the unit. */
    has: (el) => root.contains(el),
    /** The receiver for this run (null: none). */
    setNavtex(next) { nav = next; page = 'msgs'; shown = null; drawn = ''; statusHtml = ''; paint(true); }
  };
}

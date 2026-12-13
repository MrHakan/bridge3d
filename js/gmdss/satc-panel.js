/* ==========================================================================
   Bridge 3D — Inmarsat-C terminal panel (DOM)
   --------------------------------------------------------------------------
   The GMDSS station's Inmarsat-C unit: the status line, the F-key pages
   (log-in, compose, position report, EGC, log, test) and the distress
   button under its cover. The terminal itself is js/gmdss/satc.js.
   ========================================================================== */

import { SATC_REGIONS, SATC_STATIONS, SATC_NATURES, SATC_ADDRESSES, SATC_GUIDE, lesId, fmtPos } from './satc.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const SATC_PAGES = Object.freeze([
  { id: 'login', key: 'F1', label: 'Log-in' },
  { id: 'compose', key: 'F2', label: 'Compose' },
  { id: 'posrep', key: 'F3', label: 'Position' },
  { id: 'egc', key: 'F4', label: 'EGC' },
  { id: 'log', key: 'F5', label: 'Log' },
  { id: 'test', key: 'F6', label: 'Test' }
]);
const STATE = { sending: 'SENDING', atLes: 'AT LES', delivered: 'DELIVERED' };
const LOGIN = { loggedIn: 'LOGGED IN', loggedOut: 'LOGGED OUT', loggingIn: 'LOGGING IN…', loggingOut: 'LOGGING OUT…' };

/**
 * @param {HTMLElement} root  #satc
 * @param {object} o
 * @param {(text:string, level?:string) => void} o.status  a line in the app's status bar
 * @param {() => void} [o.onAck]  the alarm's ACK on the unit
 */
export function createSatcPanel(root, { status, onAck = () => {} }) {
  const q = (sel) => root.querySelector(sel);
  const screen = q('.satc-screen');
  let sat = null, page = 'login', drawn = '', shownEgc = null, hold = null, statusHtml = '';
  // The region picked on the Log-in page, kept across redraws until she logs in.
  let pick = null;
  const draft = { to: 'company', text: '' };

  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !sat) return;
    const [act, arg] = (b.dataset.satc ?? '').split(':');
    switch (act) {
      case 'page': show(arg); return;
      case 'login': {
        const r = pick ?? sat.region;
        if (sat.loginTo(r)) { pick = null; status(`Inmarsat-C: logging in to ${SATC_REGIONS.find((x) => x.id === r).label}.`); }
        else status(sat.login === 'loggingIn' || sat.login === 'loggingOut' ? 'Inmarsat-C: wait, the terminal is still logging in or out.' : 'Inmarsat-C: the terminal cannot log in now.', 'warning');
        break;
      }
      case 'logout':
        if (sat.logout()) status('Inmarsat-C: logging out.');
        else status('Inmarsat-C: not logged in.', 'warning');
        break;
      case 'send': {
        const text = q('.satc-text')?.value ?? draft.text;
        const m = sat.send({ to: draft.to, text });
        if (!m) status(sat.sync ? 'Inmarsat-C: nothing to send.' : 'Inmarsat-C: not in sync with an NCS, log in first (F1).', 'warning');
        else { draft.text = ''; status(`Inmarsat-C: message ${m.ref} queued for LES ${m.les}.`); show('log'); }
        return;
      }
      case 'cancelTemplate': draft.to = 'rcc'; draft.text = sat.cancelText(); drawn = ''; break;
      case 'posrep': {
        const m = sat.send({ to: 'company', text: sat.posrepText(), kind: 'posrep' });
        if (!m) status('Inmarsat-C: not in sync with an NCS, log in first (F1).', 'warning');
        else { status(`Inmarsat-C: position report ${m.ref} queued.`); show('log'); }
        return;
      }
      case 'egc': {
        // Reading the distress relay on the unit answers its alarm too.
        const was = sat.alarm;
        shownEgc = arg;
        sat.read(arg);
        if (was && !sat.alarm) onAck();
        break;
      }
      case 'pv':
        if (sat.pv.state === 'running') status('Inmarsat-C: the PV test is running.');
        else if (!sat.startPv()) status('Inmarsat-C: the PV test needs the terminal in sync (F1).', 'warning');
        break;
      case 'ack': if (sat.ack()) onAck(); break;
      case 'cover': {
        const open = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(open));
        const tab = b.querySelector('.satc-cover-tab');
        if (tab) tab.textContent = open ? 'COVER OPEN' : 'LIFT COVER';
        q('.satc-distress').disabled = !open;
        root.classList.toggle('cover-open', open);
        return;
      }
      default: return;
    }
    paint(true);
  });
  root.addEventListener('change', (ev) => {
    if (!sat) return;
    if (ev.target.name === 'satc-les') { sat.setLes(ev.target.value); paint(true); }
    if (ev.target.name === 'satc-to') {
      draft.to = ev.target.value;
      const line = q('.satc-prio');
      if (line) line.textContent = prioLine();
    }
    if (ev.target.name === 'satc-region') pick = ev.target.value;
  });
  root.addEventListener('input', (ev) => { if (ev.target.classList.contains('satc-text')) draft.text = ev.target.value; });
  root.addEventListener('keydown', (ev) => {
    const k = SATC_PAGES.find((p) => p.key === ev.key);
    if (k) { ev.preventDefault(); ev.stopPropagation(); show(k.id); }
  });

  // The distress button: held for SATC_GUIDE.holdS (wall-clock), the cover open.
  const btn = q('.satc-distress');
  const startHold = (ev) => {
    if (!sat || btn.disabled || hold) return;
    ev.preventDefault();
    status(`Inmarsat-C: hold DISTRESS for ${SATC_GUIDE.holdS} s to send the alert; let go to stop.`, 'warning');
    const t0 = performance.now();
    const bar = q('.satc-hold');
    hold = { timer: setInterval(() => {
      const f = Math.min(1, (performance.now() - t0) / (SATC_GUIDE.holdS * 1000));
      bar.style.setProperty('--hold', f.toFixed(3));
      if (f >= 1) {
        stopHold();
        if (sat.sendDistress(q('select[name="satc-nature"]').value)) status('Inmarsat-C: DISTRESS ALERT SENT. If it was sent in error, cancel it at once (F2).', 'error');
        paint(true);
      }
    }, 50) };
  };
  const stopHold = () => {
    if (!hold) return;
    clearInterval(hold.timer);
    hold = null;
    q('.satc-hold').style.setProperty('--hold', '0');
  };
  btn.addEventListener('pointerdown', startHold);
  btn.addEventListener('keydown', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) startHold(ev); });
  for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) btn.addEventListener(e, stopHold);
  btn.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') stopHold(); });

  q('select[name="satc-nature"]').innerHTML = Object.entries(SATC_NATURES).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  q('.satc-keys').innerHTML = SATC_PAGES.map((p) => `<button type="button" data-satc="page:${p.id}" data-page="${p.id}" aria-pressed="false"><kbd>${p.key}</kbd> ${p.label}${p.id === 'egc' ? ' <span class="satc-unread" hidden></span>' : ''}</button>`).join('');

  const prioLine = () => `VIA LES ${sat.les} · ${draft.to === 'rcc' ? 'PRIORITY: DISTRESS' : 'PRIORITY: ROUTINE'}`;
  const resetCover = () => {
    const cover = q('.satc-cover');
    cover.setAttribute('aria-pressed', 'false');
    const tab = cover.querySelector('.satc-cover-tab');
    if (tab) tab.textContent = 'LIFT COVER';
    btn.disabled = true;
    root.classList.remove('cover-open');
  };

  function show(id) {
    if (!SATC_PAGES.some((p) => p.id === id)) return;
    page = id;
    drawn = '';
    paint(true);
    q(`[data-page="${id}"]`)?.focus();
  }

  const titleBar = (title, meta = '') => `<div class="satc-title"><span>${title}</span>${meta ? `<span class="satc-title-meta">${meta}</span>` : ''}</div>`;

  /** The page's body: rebuilt when the terminal changes, so the fields being typed in are kept. */
  function body() {
    const n = sat.nav;
    switch (page) {
      case 'login': {
        const rows = sat.regions().map((r) => {
          const ok = r.elevation >= SATC_GUIDE.minElevationDeg;
          const frac = Math.max(0, Math.min(90, r.elevation)) / 90;
          const active = r.id === sat.region;
          return `<label class="satc-row${ok ? '' : ' satc-dim'}${active ? ' is-current' : ''}"><input type="radio" name="satc-region" value="${r.id}" ${r.id === (pick ?? sat.region) ? 'checked' : ''}>
            <span class="satc-reg-lbl">${r.label}</span><span class="satc-reg-code">${r.name}</span><span class="satc-reg-sat">${esc(r.sat)} ${Math.abs(r.lon)}°${r.lon < 0 ? 'W' : 'E'}</span><span class="satc-elev mono"><span class="satc-bar" aria-hidden="true"><i style="--elev:${frac.toFixed(3)}"></i></span><span class="satc-elev-val">${r.elevation >= 0 ? `${r.elevation.toFixed(0)}°` : 'below horizon'}</span></span></label>`;
        }).join('');
        const les = SATC_STATIONS.map((s) => `<option value="${s.code}" ${lesId(sat.region, s.code) === sat.les ? 'selected' : ''}>${lesId(sat.region, s.code)} ${esc(s.name)} (${esc(s.operator)})</option>`).join('');
        return `${titleBar('F1 · OCEAN REGION LOG-IN', `GNSS ${fmtPos(n.lat, n.lon)}`)}
          <div class="satc-table" role="radiogroup" aria-label="Ocean region">
            <div class="satc-row satc-row-head" aria-hidden="true"><span></span><span>REGION</span><span>CODE</span><span>SATELLITE</span><span>ELEVATION</span></div>
            ${rows}
          </div>
          <div class="satc-controls">
            <label class="satc-field"><span>LES</span><select name="satc-les">${les}</select></label>
            <div class="satc-actions"><button type="button" data-satc="login">Log in</button><button type="button" data-satc="logout">Log out</button></div>
          </div>`;
      }
      case 'compose': {
        const to = Object.entries(SATC_ADDRESSES).map(([id, a]) => `<option value="${id}" ${id === draft.to ? 'selected' : ''}>${esc(a.label)} (${esc(a.via)})</option>`).join('');
        return `${titleBar('F2 · COMPOSE MESSAGE', `LES ${sat.les}`)}
          <label class="satc-field"><span>TO</span><select name="satc-to">${to}</select></label>
          <p class="satc-line satc-prio">${prioLine()}</p>
          <textarea class="satc-text" rows="6" spellcheck="false" aria-label="Message text">${esc(draft.text)}</textarea>
          <div class="satc-actions"><button type="button" data-satc="send">Send</button>${sat.distress ? '<button type="button" class="satc-btn-alarm" data-satc="cancelTemplate">Cancel the distress alert…</button>' : ''}</div>`;
      }
      case 'posrep':
        return `${titleBar('F3 · POSITION REPORT', `LES ${sat.les}`)}
          <p class="satc-line">TO ${esc(SATC_ADDRESSES.company.label)} · VIA LES ${sat.les}</p>
          <div class="satc-printout">
            <div class="satc-printout-head" aria-hidden="true"><span>GNSS POSITION REPORT</span><span>${sat.hhmm()} UTC</span></div>
            <pre class="satc-pre">${esc(sat.posrepText())}</pre>
          </div>
          <p class="satc-line satc-dim">Position from the GNSS, as the terminal has it now.</p>
          <div class="satc-actions"><button type="button" data-satc="posrep">Send position report</button></div>`;
      case 'egc': {
        const unreadCount = sat.egc.filter((x) => x.readAt === null).length;
        const list = sat.egc.slice().reverse().map((m) => `<button type="button" class="satc-egc${m.readAt === null ? ' unread' : ''}" data-satc="egc:${m.uid}" data-priority="${m.priority}" aria-pressed="${m.uid === shownEgc}">
            <span class="satc-dot" aria-hidden="true"></span><span>${m.utc}</span><span class="satc-prio-tag">${m.priority.toUpperCase()}</span><span class="satc-egc-id">${esc(m.id)}</span></button>`).join('');
        const m = sat.egc.find((x) => x.uid === shownEgc);
        return `${titleBar('F4 · EGC SAFETYNET INBOX', `${sat.egc.length} MSG${unreadCount ? ` · ${unreadCount} UNREAD` : ''}`)}
          <div class="satc-egc-head" aria-hidden="true"><span></span><span>UTC</span><span>PRIORITY</span><span>MESSAGE</span></div>
          <div class="satc-egcs">${list || '<p class="satc-line satc-dim">NO EGC MESSAGES</p>'}</div>
          ${m ? `<div class="satc-printout" data-priority="${m.priority}"><div class="satc-printout-head" aria-hidden="true"><span>EGC PRINTOUT · ${m.priority.toUpperCase()}</span><span>${m.utc} UTC · ${esc(m.from)}</span></div><pre class="satc-pre" data-priority="${m.priority}">${esc(`${m.priority.toUpperCase()} · ${m.from} · ${m.utc} UTC\n${m.text}`)}</pre></div>` : '<p class="satc-line satc-dim satc-empty">Select a message above to display the printout.</p>'}
          ${sat.alarm && !sat.alarmAck ? '<div class="satc-actions"><button type="button" class="satc-btn-alarm" data-satc="ack">Stop the alarm</button></div>' : ''}`;
      }
      case 'log': {
        const rows = sat.outbox.slice().reverse().map((m) => `<li><span class="mono">${m.ref}</span><span>${esc(SATC_ADDRESSES[m.to].label)}</span><span class="mono">LES ${m.les}</span><span class="satc-log-state" data-state="${m.state}">${STATE[m.state]}${m.priority === 'distress' ? ' <span class="satc-distress-tag">DISTRESS</span>' : ''}</span></li>`).join('');
        const d = sat.distress;
        return `${titleBar('F5 · TRANSMISSION LOG', `${sat.outbox.length} SENT`)}
          ${d ? `<p class="satc-line satc-alert">DISTRESS ALERT ${esc(SATC_NATURES[d.nature]).toUpperCase()} · LES ${d.les} · ${d.ackAt === null ? 'AWAITING ACKNOWLEDGEMENT' : 'ACKNOWLEDGED BY LES'}</p>` : ''}
          <div class="satc-log-head" aria-hidden="true"><span>REF</span><span>DESTINATION</span><span>LES</span><span>STATUS</span></div>
          <ul class="satc-log">${rows || '<li class="satc-dim satc-log-empty">NO MESSAGES SENT</li>'}</ul>`;
      }
      case 'test': {
        const p = sat.pv, id = sat.id;
        return `${titleBar('F6 · PERFORMANCE VERIFICATION', `IMN ${id.imn}`)}
          <p class="satc-line satc-pv-state" data-pv="${p.state === 'running' ? 'running' : p.result ?? 'idle'}">${p.state === 'running' ? 'STATUS: RUNNING…' : p.result === 'pass' ? 'LAST RESULT: PASS' : p.result === 'fail' ? 'LAST RESULT: FAIL' : 'STATUS: NOT RUN THIS WATCH'}</p>
          <div class="satc-actions"><button type="button" data-satc="pv" aria-disabled="${p.state === 'running'}">Start PV test</button></div>
          <div class="satc-printout">
            <div class="satc-printout-head" aria-hidden="true"><span>SHIP EARTH STATION IDENTITY</span><span>INMARSAT-C</span></div>
            <pre class="satc-pre">${esc(`${id.name}  ${id.callSign}\nIMO ${id.imo}  INMARSAT-C ${id.imn}`)}</pre>
          </div>`;
      }
      default: return '';
    }
  }

  /**
   * Redraws what changed: the status line every time, the page when the terminal's state did
   * (or `force`).
   */
  function paint(force = false) {
    if (!sat) return;
    const r = SATC_REGIONS.find((x) => x.id === sat.region);
    const ringing = sat.alarm && !sat.alarmAck;
    const tx = sat.outbox.some((m) => m.state === 'sending') || sat.pv.state === 'running' || sat.login === 'loggingIn' || sat.login === 'loggingOut';
    // The status line is a live region: written only when it changes.
    const html = `<span class="gmdss-lamp" data-lamp="sync" data-sync="${sat.sync}">${sat.sync ? 'SYNC' : 'NO SYNC'}</span>`
      + `<span class="gmdss-lamp" data-lamp="login" data-state="${sat.login}">${LOGIN[sat.login]}</span>`
      + `<span class="gmdss-lamp" data-lamp="txrx" data-state="${tx ? 'tx' : sat.sync ? 'rx' : 'idle'}">${tx ? 'TX' : 'TX/RX'}</span>`
      + `<span class="gmdss-lamp" data-lamp="alarm" data-alarm="${ringing}"${sat.alarm && sat.alarmAck ? ' data-ack="true"' : ''}>ALARM</span>`
      + `<span class="satc-telem">${r.label} · ${sat.elevation >= 0 ? `${sat.elevation.toFixed(0)}°` : 'HORIZ'} · LES ${sat.les}</span>`;
    if (html !== statusHtml) { q('.satc-status').innerHTML = html; statusHtml = html; }
    const clock = `${sat.hhmm()} UTC`;
    if (q('.satc-clock').textContent !== clock) q('.satc-clock').textContent = clock;
    const unread = sat.egc.filter((m) => m.readAt === null).length;
    const u = q('.satc-unread');
    u.hidden = !unread;
    if (u.textContent !== String(unread)) u.textContent = String(unread);
    root.classList.toggle('alarm', sat.alarm && !sat.alarmAck);
    for (const b of root.querySelectorAll('[data-page]')) b.setAttribute('aria-pressed', String(b.dataset.page === page));
    // The page follows the terminal (and the GNSS on the position pages).
    const key = `${page}:${sat.rev}:${page === 'posrep' || page === 'login' ? sat.hhmm() : ''}`;
    if (!force && key === drawn) return;
    if (page === 'compose' && !force && screen.contains(document.activeElement)) return;
    drawn = key;
    // The control that had the focus keeps it across the redraw (a radio by its name and value).
    const a = screen.contains(document.activeElement) ? document.activeElement : null;
    const sel = a ? (a.dataset.satc ? `[data-satc="${a.dataset.satc}"]` : a.name ? `[name="${a.name}"]${a.type === 'radio' ? `[value="${a.value}"]` : ''}` : null) : null;
    screen.innerHTML = body();
    if (sel) screen.querySelector(sel)?.focus();
  }

  return {
    paint,
    show,
    page: () => page,
    /** An F-key of the unit's menu pressed anywhere at the GMDSS station: true when it was one. */
    key(k) {
      const p = SATC_PAGES.find((x) => x.key === k);
      if (!p || !sat) return false;
      show(p.id);
      return true;
    },
    /** The focus to the unit (the page's key), as the station opens. */
    focus() { q(`[data-page="${page}"]`)?.focus({ preventScroll: true }); },
    /** True when the element is in the unit. */
    has: (el) => root.contains(el),
    /** The terminal for this run (null: none). */
    setSatC(next) {
      sat = next; page = next?.drill ? 'login' : 'egc'; shownEgc = null; pick = null; draft.to = 'company'; draft.text = '';
      stopHold(); resetCover(); drawn = ''; statusHtml = ''; paint(true);
    }
  };
}

/* ==========================================================================
   Bridge 3D — VHF DSC panel (DOM)
   --------------------------------------------------------------------------
   The GMDSS station's VHF DSC set: the radiotelephone (channel, loudspeaker,
   handset), the calls received and their actions, individual and all-ships
   calls, the distress key under its cover with the self-cancel, and the
   position entered by hand. The set itself is js/gmdss/dsc.js.
   ========================================================================== */

import { DSC_NATURES, DSC_CHANNELS, DSC_CATEGORIES, DSC_GUIDE, dscPos } from './dsc.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const DSC_PAGES = Object.freeze([
  { id: 'rt', label: 'RT' },
  { id: 'rx', label: 'Received' },
  { id: 'call', label: 'Call' },
  { id: 'distress', label: 'Distress' },
  { id: 'pos', label: 'Position' }
]);
const CH_NOTE = Object.freeze({
  16: 'DISTRESS · SAFETY', 6: 'INTERSHIP SAFETY', 8: 'INTERSHIP', 10: 'PORT OPS · VTS',
  11: 'PORT OPS · VTS', 12: 'PORT OPS · VTS', 13: 'BRIDGE-TO-BRIDGE', 14: 'PORT OPS · VTS',
  67: 'SMALL CRAFT · SAFETY', 72: 'INTERSHIP', 73: 'PORT OPS', 77: 'INTERSHIP'
});

/**
 * @param {HTMLElement} root  #dsc
 * @param {object} o
 * @param {(text:string, level?:string) => void} o.status
 * @param {() => void} [o.onAck]  the alarm answered on the set
 */
export function createDscPanel(root, { status, onAck = () => {} }) {
  const q = (sel) => root.querySelector(sel);
  const screen = q('.dsc-screen');
  let dsc = null, page = 'rt', shown = null, drawn = '', statusHtml = '', hold = null;
  const draft = { text: '', to: 'all', mmsi: '', category: 'safety', work: 6, pos: '', time: '' };

  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !dsc) return;
    const [act, arg] = (b.dataset.dsc ?? '').split(':');
    switch (act) {
      case 'page': show(arg); return;
      case 'ch': dsc.setChannel(Number(arg)); break;
      case 'pw': dsc.setPower(dsc.power === 25 ? 1 : 25); break;
      case 'tpl': {
        const t = dsc.templates()[arg];
        if (t) { draft.text = t; const ta = q('.dsc-text'); if (ta) ta.value = t; }
        return;
      }
      case 'tx': {
        const text = q('.dsc-text')?.value ?? draft.text;
        if (!dsc.transmit(text)) { status('VHF: nothing to transmit.', 'warning'); return; }
        status(`VHF ch ${dsc.channel}: transmitted.`);
        draft.text = '';
        break;
      }
      case 'msg': shown = arg; dsc.read(arg); break;
      case 'ack': if (dsc.ack()) onAck(); break;
      case 'go16': if (!dsc.setChannel(16)) status('VHF: the RT is on channel 16.'); break;
      case 'dscack':
        if (dsc.dscAck(arg)) status('VHF DSC: DSC acknowledgement sent.', 'warning');
        break;
      case 'relay':
        if (dsc.dscRelay(arg)) status('VHF DSC: all-ships distress relay sent.', 'warning');
        break;
      case 'call': {
        const to = draft.to === 'cs' ? dsc.cs?.mmsi : draft.to === 'ship' ? draft.mmsi.replace(/\D/g, '') : 'all';
        if (draft.to === 'ship' && !/^\d{9}$/.test(to)) { status('VHF DSC: an MMSI has nine digits.', 'warning'); return; }
        if (dsc.call({ to, category: draft.category, channel: draft.work })) status(`VHF DSC: ${to === 'all' ? 'all-ships' : 'individual'} call sent.`);
        break;
      }
      case 'cancel':
        if (dsc.selfCancel()) status('VHF DSC: distress alert self-cancelled. Now cancel it to all stations on channel 16 (RT page).', 'warning');
        else status('VHF DSC: no distress alert of hers to cancel.', 'warning');
        break;
      case 'cover': {
        const open = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(open));
        const tab = b.querySelector('.dsc-cover-tab');
        if (tab) tab.textContent = open ? 'COVER OPEN' : 'LIFT COVER';
        q('.dsc-distress').disabled = !open;
        root.classList.toggle('cover-open', open);
        return;
      }
      case 'setpos': {
        const p = q('.dsc-pos-in')?.value ?? '', t = q('.dsc-time-in')?.value ?? '';
        if (dsc.enterPosition(p, t)) status('VHF DSC: position and time entered.');
        else status('VHF DSC: position as 41 04.2N 028 57.5E, time as hhmm UTC.', 'warning');
        break;
      }
      case 'gnss': {
        if (dsc.mode === 'position') { status('VHF DSC: no GNSS input.', 'warning'); return; }
        dsc.pos.source = 'gnss'; break;
      }
      default: return;
    }
    paint(true);
  });
  root.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.classList.contains('dsc-text')) draft.text = t.value;
    if (t.classList.contains('dsc-mmsi')) draft.mmsi = t.value;
    if (t.classList.contains('dsc-pos-in')) draft.pos = t.value;
    if (t.classList.contains('dsc-time-in')) draft.time = t.value;
  });
  root.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.name === 'dsc-to') { draft.to = t.value; paint(true); }
    if (t.name === 'dsc-cat') draft.category = t.value;
    if (t.name === 'dsc-work') draft.work = Number(t.value);
  });

  // The distress key: held for DSC_GUIDE.holdS (wall-clock), the cover open.
  const btn = q('.dsc-distress');
  const startHold = (ev) => {
    if (!dsc || btn.disabled || hold) return;
    ev.preventDefault();
    status(`VHF DSC: hold DISTRESS for ${DSC_GUIDE.holdS} s to send the alert; let go to stop.`, 'warning');
    const t0 = performance.now();
    const bar = q('.dsc-hold');
    hold = { timer: setInterval(() => {
      const f = Math.min(1, (performance.now() - t0) / (DSC_GUIDE.holdS * 1000));
      bar.style.setProperty('--hold', f.toFixed(3));
      if (f >= 1) {
        stopHold();
        if (dsc.sendDistress(q('select[name="dsc-nature"]').value)) status('VHF DSC: DISTRESS ALERT SENT. Follow it with the MAYDAY on channel 16; if sent in error, cancel it at once.', 'error');
        else status('VHF DSC: an alert is already running.', 'warning');
        paint(true);
      }
    }, 50) };
  };
  const stopHold = () => {
    if (!hold) return;
    clearInterval(hold.timer);
    hold = null;
    q('.dsc-hold').style.setProperty('--hold', '0');
  };
  btn.addEventListener('pointerdown', startHold);
  btn.addEventListener('keydown', (ev) => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) startHold(ev); });
  for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) btn.addEventListener(e, stopHold);
  btn.addEventListener('keyup', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') stopHold(); });
  q('select[name="dsc-nature"]').innerHTML = Object.entries(DSC_NATURES).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('');
  q('.dsc-keys').innerHTML = DSC_PAGES.map((p) => `<button type="button" data-dsc="page:${p.id}" data-page="${p.id}" aria-pressed="false">${p.label}${p.id === 'rx' ? ' <span class="dsc-unread" hidden></span>' : ''}</button>`).join('');
  const resetCover = () => {
    const cover = q('.dsc-cover');
    cover.setAttribute('aria-pressed', 'false');
    const tab = cover.querySelector('.dsc-cover-tab');
    if (tab) tab.textContent = 'LIFT COVER';
    btn.disabled = true;
    root.classList.remove('cover-open');
  };

  function show(id) {
    if (!DSC_PAGES.some((p) => p.id === id)) return;
    page = id;
    drawn = '';
    paint(true);
    q(`[data-page="${id}"]`)?.focus();
  }

  const posLine = () => {
    const p = dsc.pos, src = p.source === 'gnss' ? 'GNSS' : p.source === 'manual' ? 'MANUAL' : 'NO GNSS';
    const age = dsc.utc() - p.utc;
    return `${dscPos(p.lat, p.lon)} ${String(Math.floor(((p.utc % 86400) + 86400) % 86400 / 3600)).padStart(2, '0')}${String(Math.floor(((p.utc % 3600) + 3600) % 3600 / 60)).padStart(2, '0')} UTC · ${src}${age > DSC_GUIDE.posAgeS ? ' · POSITION OVER 4 H OLD' : ''}`;
  };

  const posStale = () => dsc.pos.source === 'none' || dsc.utc() - dsc.pos.utc > DSC_GUIDE.posAgeS;
  const lcdHead = (title, meta = '') => {
    const ch = String(dsc.channel).padStart(2, '0');
    const role = CH_NOTE[dsc.channel] ?? 'RT WORKING';
    const p = dsc.pos;
    const src = p.source === 'gnss' ? 'GNSS' : p.source === 'manual' ? 'MANUAL' : 'NO GNSS';
    return `<div class="dsc-lcd-bar">
        <div class="dsc-ch-readout" data-ch16="${dsc.channel === 16}">
          <span class="dsc-ch-tag">CH</span><span class="dsc-ch-num">${ch}</span>
        </div>
        <div class="dsc-lcd-meta">
          <div class="dsc-lcd-row"><span class="dsc-ch-role">${role}</span><span class="dsc-lcd-pwr">${dsc.power}W · INT</span></div>
          <div class="dsc-lcd-row"><span class="dsc-watch">CH 70 WATCH</span><span class="dsc-lcd-pos${posStale() ? ' is-warn' : ''}">${src} · ${esc(dscPos(p.lat, p.lon))}</span></div>
        </div>
      </div>
      <div class="dsc-title"><span>${title}</span>${meta ? `<span class="dsc-title-meta">${meta}</span>` : ''}</div>`;
  };

  function body() {
    if (page === 'rt') {
      const log = dsc.rtLog.slice(-14).map((m) => `<li class="${m.own ? 'own' : ''}${/MAYDAY|DISTRESS/.test(m.text) ? ' mayday' : ''}"><span class="mono dsc-t">${m.utc}</span> <span class="dsc-ch">CH${String(m.ch).padStart(2, '0')}</span> <b>${esc(m.from)}</b> ${esc(m.text)}</li>`).join('');
      const tpl = dsc.templates();
      return `${lcdHead('RT · RADIOTELEPHONE', `CH ${dsc.channel} · ${dsc.power} W`)}
        <div class="dsc-chans" role="group" aria-label="RT channel">${DSC_CHANNELS.map((c) => `<button type="button" data-dsc="ch:${c}" data-ch16="${c === 16}" aria-pressed="${c === dsc.channel}">${c}</button>`).join('')}</div>
        <div class="dsc-log-wrap">
          <div class="dsc-pane-head" aria-hidden="true"><span>LOUDSPEAKER · CH ${dsc.channel}</span><span>${dsc.rtLog.length ? `${dsc.rtLog.length} LOG` : 'MONITORING'}</span></div>
          <ol class="dsc-log" aria-label="Loudspeaker">${log || '<li class="dsc-dim">Nothing heard on this channel.</li>'}</ol>
        </div>
        <div class="dsc-handset">
          <label class="dsc-line dsc-handset-lbl" for="dsc-handset">HANDSET · CH ${dsc.channel}</label>
          <textarea id="dsc-handset" class="dsc-text" rows="3" maxlength="400" spellcheck="false">${esc(draft.text)}</textarea>
          <div class="dsc-actions">
            <button type="button" data-dsc="tx" class="dsc-tx">Transmit</button>
            <button type="button" data-dsc="pw" aria-label="Power ${dsc.power} W: switch to ${dsc.power === 25 ? 1 : 25} W">${dsc.power === 25 ? '25 W' : '1 W'}</button>
            <button type="button" data-dsc="tpl:mayday">MAYDAY</button>
            ${tpl.received ? '<button type="button" data-dsc="tpl:received">Received MAYDAY</button>' : ''}
            <button type="button" data-dsc="tpl:cancel">Cancel false alert</button>
            ${tpl.csCall ? `<button type="button" data-dsc="tpl:csCall">Call ${esc(dsc.cs.name)}</button>` : ''}
            ${tpl.vts ? `<button type="button" data-dsc="tpl:vts">${esc(dsc.vtsLabel())}</button>` : ''}
          </div>
        </div>`;
    }
    if (page === 'rx') {
      const unread = dsc.rx.filter((x) => x.readAt === null).length;
      const list = dsc.rx.slice().reverse().map((m) => `<button type="button" class="dsc-rx${m.readAt === null ? ' unread' : ''}" data-dsc="msg:${m.uid}" data-category="${m.category}" data-kind="${m.kind}" aria-pressed="${m.uid === shown}">
          <span class="dsc-dot" aria-hidden="true"></span><span class="mono">${m.utc}</span><span class="dsc-kind-tag">${m.kind === 'distress' ? (m.relay ? 'RELAY' : 'DISTRESS') : m.kind === 'ack' ? 'ACK' : m.kind === 'cancel' ? 'CANCEL' : esc(m.category).toUpperCase()}</span><span class="dsc-rx-from">${esc(m.from)}</span></button>`).join('');
      const m = dsc.rx.find((x) => x.uid === shown);
      const acts = m && m.kind === 'distress' ? `<div class="dsc-actions dsc-rx-actions">
          ${dsc.alarm && !dsc.alarmAck ? '<button type="button" data-dsc="ack" class="dsc-btn-alarm">Silence alarm</button>' : ''}
          <button type="button" data-dsc="go16">RT to ch 16</button>
          <button type="button" data-dsc="dscack:${m.uid}">DSC acknowledge</button>
          <button type="button" data-dsc="relay:${m.uid}">Relay to all ships</button></div>` : '';
      return `${lcdHead('RECEIVED · DSC CALLS', `${dsc.rx.length} CALL${dsc.rx.length === 1 ? '' : 'S'}${unread ? ` · ${unread} UNREAD` : ''}`)}
        <div class="dsc-rx-pane">
          <div class="dsc-rx-head" aria-hidden="true"><span></span><span>UTC</span><span>CATEGORY</span><span>FROM</span></div>
          <div class="dsc-list">${list || '<p class="dsc-line dsc-dim">NO CALLS RECEIVED</p>'}</div>
          <div class="dsc-detail" data-empty="${!m}" data-kind="${m?.kind ?? ''}">
            <div class="dsc-detail-head" aria-hidden="true"><span>${m ? (m.kind === 'distress' ? 'DISTRESS ALERT · CH 70' : 'DSC CALL · CH 70') : 'CALL READOUT'}</span><span>${m ? `${m.utc} UTC · ${m.mmsi}` : 'STANDBY'}</span></div>
            <pre class="dsc-pre" data-kind="${m?.kind ?? ''}">${m ? esc(`${m.utc} UTC  FROM ${m.from} ${m.mmsi}\n${m.text}`) : 'Select a call above to display it.'}</pre>
          </div>
          ${acts}
        </div>`;
    }
    if (page === 'call') {
      return `${lcdHead('DSC CALL · CH 70', `${dsc.tx.length} SENT`)}
        <div class="dsc-form dsc-form-call">
          <label><span>TO</span><select name="dsc-to">
            <option value="all" ${draft.to === 'all' ? 'selected' : ''}>All ships</option>
            ${dsc.cs ? `<option value="cs" ${draft.to === 'cs' ? 'selected' : ''}>${esc(dsc.cs.name)} ${dsc.cs.mmsi}</option>` : ''}
            <option value="ship" ${draft.to === 'ship' ? 'selected' : ''}>A ship (MMSI)</option></select></label>
          ${draft.to === 'ship' ? `<label><span>MMSI</span><input class="dsc-mmsi mono" inputmode="numeric" maxlength="9" placeholder="9 digits" value="${esc(draft.mmsi)}"></label>` : ''}
          <label><span>CATEGORY</span><select name="dsc-cat">${Object.entries(DSC_CATEGORIES).map(([k, v]) => `<option value="${k}" ${k === draft.category ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label><span>WORKING CH</span><select name="dsc-work">${DSC_CHANNELS.filter((c) => c !== 16 && c !== 70).map((c) => `<option ${c === draft.work ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        </div>
        <div class="dsc-actions"><button type="button" data-dsc="call" class="dsc-tx">Send call</button></div>
        <div class="dsc-log-wrap">
          <div class="dsc-pane-head" aria-hidden="true"><span>TRANSMITTED DSC CALLS</span><span>${dsc.tx.length} LOG</span></div>
          <ol class="dsc-log dsc-txlog">${dsc.tx.slice(-6).reverse().map((m) => `<li><span class="mono dsc-t">${m.utc}</span> ${esc(m.text)}</li>`).join('') || '<li class="dsc-dim">Nothing sent.</li>'}</ol>
        </div>`;
    }
    if (page === 'distress') {
      const d = dsc.distress;
      const state = !d ? 'READY' : d.cancelledAt !== null ? 'ALERT SELF-CANCELLED' : d.ackAt !== null ? `ACKNOWLEDGED BY ${d.ackBy}` : `ALERT SENT, REPEATING (${d.alerts})`;
      const meta = !d ? 'STANDBY' : d.cancelledAt !== null ? 'CANCELLED' : d.ackAt !== null ? 'ACK' : `TX #${d.alerts}`;
      return `${lcdHead('DISTRESS ALERT · CH 70', meta)}
        <p class="dsc-line dsc-state" data-state="${!d ? 'ready' : d.cancelledAt !== null ? 'cancelled' : 'sent'}">${esc(state)}</p>
        <div class="dsc-pos-box${posStale() ? ' is-warn' : ''}">
          <span class="dsc-box-lbl">POSITION &amp; TIME</span>
          <span class="dsc-box-val">${esc(posLine())}</span>
        </div>
        <p class="dsc-line dsc-dim dsc-hint">Pick the nature below, lift the cover and hold DISTRESS for ${DSC_GUIDE.holdS} s. Then the MAYDAY on channel 16.</p>
        ${d && d.cancelledAt === null ? '<div class="dsc-actions"><button type="button" data-dsc="cancel" class="dsc-btn-alarm">Self-cancel the alert</button></div>' : ''}`;
    }
    // Position
    return `${lcdHead('POSITION & TIME', dsc.pos.source === 'gnss' ? 'GNSS AUTO' : dsc.pos.source === 'manual' ? 'MANUAL' : 'NO GNSS')}
      <div class="dsc-pos-box${posStale() ? ' is-warn' : ''}">
        <span class="dsc-box-lbl">CURRENT POSITION</span>
        <span class="dsc-box-val">${esc(posLine())}</span>
      </div>
      <div class="dsc-form dsc-form-pos">
        <label><span>POSITION</span><input class="dsc-pos-in mono" placeholder="41 04.2N 028 57.5E" value="${esc(draft.pos)}"></label>
        <label><span>TIME (UTC)</span><input class="dsc-time-in mono" placeholder="hhmm" maxlength="5" value="${esc(draft.time)}"></label>
      </div>
      <div class="dsc-actions"><button type="button" data-dsc="setpos" class="dsc-tx">Enter by hand</button>${dsc.mode !== 'position' && dsc.pos.source !== 'gnss' ? '<button type="button" data-dsc="gnss">Back to GNSS</button>' : ''}</div>`;
  }

  function paint(force = false) {
    if (!dsc) return;
    const ringing = dsc.alarm && !dsc.alarmAck;
    const tx = !!(dsc.distress && dsc.distress.cancelledAt === null && dsc.distress.ackAt === null);
    const posSrc = dsc.pos.source === 'gnss' ? 'GNSS' : dsc.pos.source === 'manual' ? 'MANUAL' : 'NO GNSS';
    const html = `<span class="gmdss-lamp" data-lamp="watch70" data-on="true">WATCH 70</span>`
      + `<span class="gmdss-lamp" data-lamp="tx" data-state="${tx ? 'tx' : 'idle'}">TX</span>`
      + `<span class="gmdss-lamp" data-lamp="alarm" data-alarm="${ringing}"${dsc.alarmAck && dsc.rx.some((m) => m.kind === 'distress') ? ' data-ack="true"' : ''}>ALARM</span>`
      + `<span class="dsc-telem" data-pos="${dsc.pos.source}">MMSI ${dsc.id.mmsi} · ${posSrc}</span>`;
    if (html !== statusHtml) { q('.dsc-status').innerHTML = html; statusHtml = html; }
    const clock = `${dsc.hhmm()} UTC`;
    if (q('.dsc-clock').textContent !== clock) q('.dsc-clock').textContent = clock;
    const unread = dsc.rx.filter((x) => x.readAt === null).length;
    const u = q('.dsc-unread');
    u.hidden = !unread;
    if (u.textContent !== String(unread)) u.textContent = String(unread);
    q('.dsc-ack').disabled = !ringing;
    root.classList.toggle('alarm', ringing);
    for (const b of root.querySelectorAll('[data-page]')) b.setAttribute('aria-pressed', String(b.dataset.page === page));
    const key = `${page}:${dsc.rev}:${shown}:${draft.to}`;
    if (!force && key === drawn) return;
    // Not while she types (the handset, the MMSI, the position): the page redraws when she leaves the field.
    const a = screen.contains(document.activeElement) ? document.activeElement : null;
    if (!force && a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
    drawn = key;
    const sel = a ? (a.dataset.dsc ? `[data-dsc="${a.dataset.dsc}"]` : a.name ? `[name="${a.name}"]` : a.className ? `.${a.className.split(' ')[0]}` : null) : null;
    screen.innerHTML = body();
    if (sel) screen.querySelector(sel)?.focus();
  }

  return {
    paint,
    show,
    page: () => page,
    /** The focus to the unit (the page's key). */
    focus() { q(`[data-page="${page}"]`)?.focus({ preventScroll: true }); },
    /** True when the element is in the unit. */
    has: (el) => root.contains(el),
    /** The set for this run (null: none). */
    setDsc(next) {
      dsc = next; shown = null; stopHold(); resetCover();
      page = next?.mode === 'position' ? 'pos' : next?.mode === 'false' ? 'distress' : 'rt';
      Object.assign(draft, { text: '', to: 'all', mmsi: '', category: 'safety', work: 6, pos: '', time: '' });
      drawn = ''; statusHtml = ''; paint(true);
    }
  };
}

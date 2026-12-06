/**
 * The Controls dialog: the trainee puts each order on keys of their choice
 * and on a controller button, and picks the controller's helm and engine
 * axes. Changes apply at once and are kept (see js/input.js for the map).
 */
import { ACTIONS, keyLabel, keyOf, plainKey } from './input.js';

const AXES = 8;
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The first connected controller, or null. */
export function firstPad(nav = globalThis.navigator) {
  const pads = nav?.getGamepads?.() ?? [];
  for (const p of pads) if (p && p.connected !== false) return p;
  return null;
}

/**
 * @param {HTMLDialogElement} dlg
 * @param {object} o
 * @param {ReturnType<import('./input.js').createInput>} o.input
 * @param {() => void} o.onChange the map changed: keep it, redraw the keys sheet
 */
export function bindControls(dlg, { input, onChange }) {
  const doc = dlg.ownerDocument;
  const view = doc.defaultView;
  const $ = (sel) => dlg.querySelector(sel);
  const tbody = $('#controls-table tbody');
  const note = $('#controls-note');
  const form = $('#pad-form');
  let capture = null; // { kind: 'key'|'pad', id, slot, el, held }
  let raf = 0;

  for (const name of ['helmAxis', 'engineAxis']) {
    form.elements[name].innerHTML = `<option value="-1">None</option>${Array.from({ length: AXES }, (_, i) => `<option value="${i}">Axis ${i}</option>`).join('')}`;
  }
  $('#pad-axes').innerHTML = Array.from({ length: AXES }, (_, i) => `<div class="pad-axis" data-axis="${i}" hidden><span>Axis ${i}</span><i class="pad-axis-bar"><b></b></i><output aria-live="off">0.00</output></div>`).join('');

  // The slot awaiting a key or button, drawn pressed; focus returns to it after a redraw.
  const slotSel = (c) => `.key-slot${c.kind === 'pad' ? '.pad-slot' : `:not(.pad-slot)[data-slot="${c.slot}"]`}[data-action="${c.id}"]`;
  let last = null;

  function render() {
    const had = dlg.contains(doc.activeElement) && doc.activeElement.closest('#controls-table');
    let group = '';
    tbody.innerHTML = ACTIONS.map((a) => {
      const head = a.group !== group ? `<tr class="controls-group"><th colspan="4" scope="colgroup">${esc((group = a.group))}</th></tr>` : '';
      const keys = input.keysOf(a.id);
      const b = input.buttonOf(a.id);
      const slot = (i) => `<td><button type="button" class="key-slot" data-action="${a.id}" data-slot="${i}" aria-pressed="false" aria-label="${esc(a.label)}: key ${i + 1}, ${esc(keys[i] ? keyLabel(keys[i]) : 'none')}"><kbd>${esc(keyLabel(keys[i]))}</kbd></button></td>`;
      return `${head}<tr><th scope="row">${esc(a.label)}</th>${slot(0)}${slot(1)}<td><button type="button" class="key-slot pad-slot" data-action="${a.id}" aria-pressed="false" aria-label="${esc(a.label)}: controller button, ${b === null ? 'none' : b}"><kbd>${b === null ? '—' : `Pad ${b}`}</kbd></button></td></tr>`;
    }).join('');
    const p = input.pad;
    form.elements.padEnabled.checked = p.enabled;
    form.elements.helmAxis.value = String(p.helmAxis);
    form.elements.helmInvert.checked = p.helmInvert;
    form.elements.engineAxis.value = String(p.engineAxis);
    form.elements.engineInvert.checked = p.engineInvert;
    form.elements.deadZone.value = String(p.deadZone);
    $('#pad-dz').textContent = `${Math.round(p.deadZone * 100)} %`;
    if (capture) {
      const el = tbody.querySelector(slotSel(capture));
      el.setAttribute('aria-pressed', 'true');
      el.querySelector('kbd').textContent = capture.kind === 'pad' ? 'Press a button…' : 'Press a key…';
    }
    const back = capture ?? last;
    if (had && back) tbody.querySelector(slotSel(back))?.focus();
  }

  const label = (id) => ACTIONS.find((a) => a.id === id)?.label ?? id;
  function changed(text = '') {
    note.textContent = text;
    onChange();
    render();
  }

  function startCapture(el) {
    const kind = el.classList.contains('pad-slot') ? 'pad' : 'key';
    capture = { kind, id: el.dataset.action, slot: Number(el.dataset.slot), held: new Set() };
    last = capture;
    render();
    note.textContent = `${kind === 'pad' ? 'Press a controller button' : 'Press a key'} for "${label(capture.id)}". Escape cancels, Backspace clears.`;
    // The buttons already down do not count: only a new press.
    if (kind === 'pad') firstPad(view.navigator)?.buttons.forEach((b, i) => { if (b.pressed) capture.held.add(i); });
  }
  function stopCapture() {
    if (!capture) return;
    capture = null;
    render();
  }

  tbody.addEventListener('click', (ev) => {
    const el = ev.target.closest('.key-slot');
    if (el) startCapture(el);
  });
  // On the window, so a key reaches here wherever the focus is while the dialog is open.
  view.addEventListener('keydown', (ev) => {
    if (!capture || !dlg.open) return;
    ev.preventDefault();
    ev.stopPropagation();
    const k = ev.key;
    if (k === 'Escape') { note.textContent = ''; stopCapture(); return; }
    if (k === 'Backspace') {
      const { id, slot, kind } = capture;
      capture = null;
      if (kind === 'pad') input.bindButton(id, null);
      else input.bindKey(id, slot, null);
      changed(`"${label(id)}" cleared.`);
      return;
    }
    if (capture.kind !== 'key' || ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(k)) return;
    // Orders are plain keys (Shift only for 1° steps and every track): Ctrl, Alt and Cmd belong
    // to the browser, so a key pressed with them is not taken (a character typed with Option or
    // AltGr is a key of its own).
    if (!plainKey(ev)) { note.textContent = 'Keys with Ctrl, Alt or Cmd are kept for the browser: press a key on its own.'; return; }
    const { id, slot } = capture;
    const name = keyOf(ev);
    const r = input.bindKey(id, slot, name);
    capture = null;
    if (r.error) { note.textContent = r.error; render(); return; }
    changed(r.moved ? `${keyLabel(name)} moved here from "${label(r.moved)}".` : `${keyLabel(name)}: ${label(id)}.`);
  }, true);
  // Escape while a key is awaited cancels the capture, not the dialog.
  dlg.addEventListener('cancel', (ev) => { if (capture) ev.preventDefault(); });
  dlg.addEventListener('close', () => { capture = null; });

  form.addEventListener('input', () => {
    const f = form.elements;
    input.setPad({
      enabled: f.padEnabled.checked,
      helmAxis: Number(f.helmAxis.value),
      helmInvert: f.helmInvert.checked,
      engineAxis: Number(f.engineAxis.value),
      engineInvert: f.engineInvert.checked,
      deadZone: Number(f.deadZone.value),
    });
    changed();
  });

  $('#controls-reset').addEventListener('click', () => {
    stopCapture();
    input.reset();
    changed('Keys, buttons and axes are back to the defaults.');
  });

  // While the dialog is open: the controller's status, its axes, and a button press being awaited.
  // Each frame only writes what changed, into elements found once (nothing built per frame).
  const status = $('#pad-status');
  const rows = Array.from(dlg.querySelectorAll('.pad-axis'), (row) => ({ row, out: row.querySelector('output'), v: NaN }));
  let shownPad = undefined, shownAxes = -1, shownButtons = -1;
  function tick() {
    raf = dlg.open ? view.requestAnimationFrame(tick) : 0;
    const pad = firstPad(view.navigator);
    const id = pad ? pad.id : null, na = pad ? pad.axes.length : 0, nb = pad ? pad.buttons.length : 0;
    if (id !== shownPad || na !== shownAxes || nb !== shownButtons) {
      shownPad = id; shownAxes = na; shownButtons = nb;
      status.textContent = pad
        ? `Controller: ${id} (${na} axes, ${nb} buttons)`
        : 'No controller found: connect one and press any of its buttons.';
    }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const v = i < na ? pad.axes[i] : undefined;
      if (r.row.hidden !== (v === undefined)) r.row.hidden = v === undefined;
      if (v === undefined) { r.v = NaN; continue; }
      const q = Math.round(v * 100) / 100;
      if (q === r.v) continue;
      r.v = q;
      r.row.style.setProperty('--v', q.toFixed(2));
      r.out.textContent = q.toFixed(2);
    }
    if (capture?.kind === 'pad' && pad) {
      let i = -1;
      for (let n = 0; n < nb; n++) if (pad.buttons[n].pressed && !capture.held.has(n)) { i = n; break; }
      for (const n of capture.held) if (!pad.buttons[n]?.pressed) capture.held.delete(n);
      if (i >= 0) {
        const { id: action } = capture;
        capture = null;
        const r = input.bindButton(action, i);
        changed(r.moved ? `Pad ${i} moved here from "${label(r.moved)}".` : `Pad ${i}: ${label(action)}.`);
      }
    }
  }

  return {
    open() {
      note.textContent = '';
      render();
      if (!dlg.open) dlg.showModal();
      if (!raf) raf = view.requestAnimationFrame(tick);
    },
  };
}

/* ==========================================================================
   Bridge 3D — the setup's icon choices (DOM)
   --------------------------------------------------------------------------
   Short choices in New session drawn as a row of small icon buttons, a radio
   group each, in place of a drop-down. The <select> stays in the form, hidden:
   it holds the value, the form submits it and links set it. A line under the
   row spells the choice out in full (the drills' long labels).
   ========================================================================== */

import { CHOICE_ICONS, CHOICE_OFF } from './setup-icons.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The button's caption: the label up to its first colon or dash, kept short. */
export const SHORT = Object.freeze({
  'heli:drill': 'MEDEVAC',
  'density:light': 'Light', 'density:moderate': 'Moderate', 'density:heavy': 'Heavy',
  'visibility:clear': 'Clear', 'visibility:haze': 'Haze', 'visibility:fog': 'Fog', 'visibility:bank': 'Bank',
  'sea:calm': 'Calm', 'sea:moderate': 'Moderate', 'sea:rough': 'Rough',
  'sea:very-rough': 'Gale', 'sea:high': 'Storm', 'heavyweather:drill': 'Drill',
  'precip:none': 'None', 'precip:rain': 'Rain', 'precip:heavy': 'Heavy',
  'daylight:day': 'Day', 'daylight:dusk': 'Dusk', 'daylight:night': 'Night',
  'loading:loaded': 'Loaded', 'loading:part': 'Part', 'loading:ballast': 'Ballast',
  'hull:steering': 'Steering', 'hull:mmg': 'MMG',
  'ais:required': 'AIS', 'ais:none': 'Radar only',
  'mode:training': 'Training', 'mode:assessment': 'Assessment',
  'mob:drill': 'Drill', 'sar:raft': 'Raft', 'sar:piw': 'PIW', 'sar:boat': 'Boat', 'pilot:drill': 'Drill', 'anchor:drill': 'Drill', 'berth:drill': 'Alongside', 'sounder:drill': 'Set it up', 'steer:test': 'Test', 'handover:on': 'Take over', 'compass:sun': 'Sun', 'compass:amplitude': 'Amplitude', 'compass:polaris': 'Polaris', 'celestial:sun': 'Sun', 'celestial:stars': 'Stars',
  'cyclone:atlantic': 'Atlantic', 'cyclone:pacific': 'Pacific',
  'emergency:fire': 'Fire', 'emergency:flooding': 'Flooding',
  'trials:on': 'Trials',
  'emsteer:drill': 'Drill',
  'satc:drill': 'Watch', 'navtex:warning': 'MSI',
  'dsc:receive': 'Distress', 'dsc:false': 'False', 'dsc:position': 'No fix',
  'vts:reports': 'Reports',
  'identify:on': 'Identify',
  'signals:drill': 'Drill',
  // Parallel indexing (js/pindex.js).
  'pindex:drill': 'Drill',
  'coastal:drill': 'Fix her'
});

/**
 * Turns each `[data-choice]` field of the form into a row of icon buttons.
 * @param {HTMLFormElement} form
 * @returns {{ paint: () => void }}  paint: the rows follow their selects (after a value was set in code)
 */
export function createChoices(form) {
  const fields = [...form.querySelectorAll('[data-choice]')];
  for (const field of fields) {
    const name = field.dataset.choice, sel = form.elements[name];
    const label = field.querySelector('.setup-choice-label');
    label.id ||= `choice-${name}`;
    const row = document.createElement('div');
    row.className = 'choice-row';
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-labelledby', label.id);
    row.innerHTML = [...sel.options].map((o) => {
      const key = `${name}:${o.value}`, cap = SHORT[key] ?? (o.value === 'off' ? 'Off' : o.textContent.split(/[:—]/)[0].trim());
      return `<button type="button" role="radio" class="choice" data-value="${esc(o.value)}" aria-checked="false" tabindex="-1" title="${esc(o.textContent)}">`
        + `<svg class="choice-icon" viewBox="0 0 24 24" aria-hidden="true">${CHOICE_ICONS[key] ?? (o.value === 'off' ? CHOICE_OFF : '')}</svg>`
        + `<span class="choice-cap">${esc(cap)}</span></button>`;
    }).join('');
    const note = document.createElement('span');
    note.className = 'choice-note';
    note.id = `choice-${name}-note`;
    row.setAttribute('aria-describedby', note.id);
    sel.hidden = true;
    sel.tabIndex = -1;
    field.append(row, note);
  }

  const pick = (row, b) => {
    const sel = form.elements[row.closest('[data-choice]').dataset.choice];
    if (!b || sel.value === b.dataset.value) return;
    sel.value = b.dataset.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  form.addEventListener('click', (ev) => {
    const b = ev.target.closest('.choice-row .choice');
    if (b) pick(b.parentElement, b);
  });
  // A radio group: one tab stop, the arrows move the choice (and wrap), Home and End go to the ends.
  form.addEventListener('keydown', (ev) => {
    const b = ev.target.closest?.('.choice-row .choice');
    if (!b) return;
    const row = b.parentElement, all = [...row.children], at = all.indexOf(b);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[ev.key];
    if (to === undefined) return;
    ev.preventDefault();
    const next = all[(to + all.length) % all.length];
    pick(row, next);
    next.focus();
  });

  function paint() {
    for (const field of fields) {
      const sel = form.elements[field.dataset.choice];
      for (const b of field.querySelectorAll('.choice')) {
        const on = b.dataset.value === sel.value;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      }
      const full = sel.selectedOptions[0]?.textContent ?? '';
      const cap = field.querySelector('.choice[aria-checked="true"] .choice-cap')?.textContent ?? '';
      const note = field.querySelector('.choice-note');
      // The full wording when the caption leaves something out.
      const text = full && full !== cap ? full : '';
      if (note.textContent !== text) note.textContent = text;
    }
  }
  // Values set by a listener (one drill a run) or in code (defaults, an invite) show too.
  // (after the form's own listeners, which may set another field)
  form.addEventListener('change', () => queueMicrotask(paint));
  paint();
  return { paint };
}

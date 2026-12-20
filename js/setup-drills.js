/* ==========================================================================
   Bridge 3D — the setup's drills in tabs (DOM)
   --------------------------------------------------------------------------
   New session keeps its drills under four tabs (emergencies, navigation,
   shiphandling, radio), so the dialog shows one kind at a time. A tab with a
   drill chosen carries its count; the line beside the tabs names every drill
   chosen, whichever tab is open. A tab whose drills are all hidden (the area
   has none of them) is hidden too.
   ========================================================================== */

/** A drill is chosen when its select is off its first option (Off, or the passage as planned). */
const chosen = (sel) => !!sel && sel.selectedIndex > 0;

/** The drill's name as its row shows it, without the "· solo only" note. */
const nameOf = (field) => field.querySelector('.setup-choice-label')?.textContent.replace(/\s*·.*$/, '').trim() ?? '';

/**
 * Wires the drills' tabs in the setup form.
 * @param {HTMLFormElement} form
 * @returns {{ paint: (opts?: { reveal?: boolean }) => void }}
 *   paint: tabs, counts and the line follow the fields; with `reveal` the first tab with a drill chosen opens
 */
export function createDrillTabs(form) {
  const tabs = [...form.querySelectorAll('[data-drill-tab]')];
  const panels = new Map([...form.querySelectorAll('[data-drill-panel]')].map((p) => [p.dataset.drillPanel, p]));
  const fieldsOf = new Map([...panels].map(([id, p]) => [id, [...p.querySelectorAll('[data-choice]')]]));
  const line = form.querySelector('#drill-on');
  let open = tabs[0]?.dataset.drillTab ?? null;

  const show = (id) => {
    open = id;
    for (const tab of tabs) {
      const on = tab.dataset.drillTab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panels.get(tab.dataset.drillTab).hidden = !on;
    }
  };

  form.addEventListener('click', (ev) => {
    const tab = ev.target.closest?.('[data-drill-tab]');
    if (tab) show(tab.dataset.drillTab);
  });
  // A tab list: one tab stop, the arrows move between the tabs shown (and wrap), Home and End go to the ends.
  form.addEventListener('keydown', (ev) => {
    const tab = ev.target.closest?.('[data-drill-tab]');
    if (!tab) return;
    const shown = tabs.filter((t) => !t.hidden), at = shown.indexOf(tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: shown.length - 1 }[ev.key];
    if (to === undefined || !shown.length) return;
    ev.preventDefault();
    const next = shown[(to + shown.length) % shown.length];
    show(next.dataset.drillTab);
    next.focus();
  });

  function paint({ reveal = false } = {}) {
    const names = [];
    let firstShown = null, firstChosen = null;
    for (const tab of tabs) {
      const id = tab.dataset.drillTab;
      const shown = fieldsOf.get(id).filter((f) => !f.hidden);
      const picked = shown.filter((f) => chosen(form.elements[f.dataset.choice]));
      for (const f of picked) names.push(nameOf(f));
      if (tab.hidden !== !shown.length) tab.hidden = !shown.length;
      const count = tab.querySelector('.drill-count'), text = picked.length ? String(picked.length) : '';
      if (count.textContent !== text) { count.textContent = text; count.hidden = !text; }
      if (shown.length) firstShown ??= id;
      if (picked.length) firstChosen ??= id;
    }
    const want = reveal && firstChosen ? firstChosen
      : tabs.find((t) => t.dataset.drillTab === open && !t.hidden) ? open : firstChosen ?? firstShown;
    if (want) show(want);
    const text = names.length ? `Chosen: ${names.join(' · ')}` : 'None chosen: a plain run.';
    if (line.textContent !== text) line.textContent = text;
  }
  paint();
  return { paint };
}

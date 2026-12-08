/**
 * The bridge layout's panes: two dividers size them, and the ECDIS, the radar
 * and the conning panel each open in a window of their own, for a second
 * screen. The 3D window stays in the main page, which the rest of the bridge
 * is laid out around; the simulation runs there too, so it keeps running only
 * while the main page is shown.
 *
 * A panel opened in its own window is the same element, moved: its canvases,
 * listeners and state go with it, and it comes back when that window closes.
 */

export const POPPABLE = ['ecdis', 'radar', 'conning'];
const PANEL_ID = { window: 'window-panel', ecdis: 'ecdis-panel', radar: 'radar-panel', conning: 'conning' };
const LABEL = { ecdis: 'ECDIS', radar: 'radar', conning: 'conning panel' };
const TITLE = { ecdis: 'ECDIS', radar: 'Radar', conning: 'Conning' };
const STORE = 'bridge3d.panes';

/** The bridge layout's split: the chart's share of the lower row, and the window's share of the height. */
export const SPLIT_DEFAULT = Object.freeze({ col: 1.25 / 2.25, row: 0.95 / 2.2 });
/** Neither pane of a split goes below this share of the space the two have. */
export const SPLIT_MIN = 0.2;
const STEP = 0.02;
/** A divider reaches this far (px) over each pane beside its gap. */
const GRIP = 3;
/** At this width or less the bridge layout stacks its panes in one scrolling column (as styles.css). */
const NARROW = '(max-width: 1100px)';

const clampSplit = (v) => Math.min(1 - SPLIT_MIN, Math.max(SPLIT_MIN, v));

/**
 * The grid for a layout with some panels in their own windows.
 * @param {string} layout bridge, ecdis, radar or window
 * @param {Set<string>} out the panels in their own windows
 * @param {{col:number,row:number}} split
 * @param {boolean} narrow
 * @returns {{areas:string, rows:string, cols:string, note:boolean}} note: the layout's own panel is out
 */
export function paneGrid(layout, out, split, narrow) {
  const rows = [];
  const fr = (v) => `minmax(0, ${v.toFixed(4)}fr)`;
  let cols = 'minmax(0, 1fr)', note = false;
  let conning = !out.has('conning');
  if (layout === 'bridge') {
    const lower = ['ecdis', 'radar'].filter((p) => !out.has(p));
    if (narrow) {
      // The conning (helm, telegraph) right under the window and at its full height
      // (max-content: an auto row in an overflowing column was squeezed to a strip).
      rows.push(['window', '260px']);
      if (conning) rows.push(['conning', 'max-content']);
      conning = false;
      rows.push(...lower.map((p) => [p, '420px']));
    } else {
      rows.push(['window', lower.length ? fr(split.row) : fr(1)]);
      if (lower.length === 2) {
        cols = `${fr(split.col)} ${fr(1 - split.col)}`;
        rows.push(['ecdis radar', fr(1 - split.row)]);
      } else if (lower.length === 1) rows.push([lower[0], fr(1 - split.row)]);
    }
    if (cols !== 'minmax(0, 1fr)') for (const r of rows) if (!r[0].includes(' ')) r[0] = `${r[0]} ${r[0]}`;
  } else {
    note = out.has(layout);
    // On a phone the panel keeps a usable height (420 px, or 40 % of a short screen) and the page
    // scrolls to the conning under it, as in the bridge layout; a tablet fits both with no scroll.
    rows.push([note ? 'note' : layout, narrow && !note ? 'minmax(min(420px, 40vh), 1fr)' : 'minmax(0, 1fr)']);
    if (narrow && conning) { rows.push(['conning', 'max-content']); conning = false; }
  }
  if (conning) rows.push([cols === 'minmax(0, 1fr)' ? 'conning' : 'conning conning', 'auto']);
  return { areas: rows.map((r) => `"${r[0]}"`).join(' '), rows: rows.map((r) => r[1]).join(' '), cols, note };
}

/**
 * @param {HTMLElement} host the stations grid
 * @param {object} o
 * @param {(w:Window) => void} [o.bindWindow] listens to a panel's own window (keys, focus)
 * @param {(name:string) => void} [o.onBlocked] the browser would not open the window
 * @param {() => void} [o.onChange] a panel moved
 */
export function createPanes(host, { bindWindow = () => {}, onBlocked = () => {}, onChange = () => {} } = {}) {
  const doc = host.ownerDocument;
  const view = doc.defaultView;
  const narrowQuery = view.matchMedia(NARROW);
  const wins = new Map(); // name -> { w, mark, panel }
  const instance = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  let inert = false;
  let layout = host.dataset.layout || 'bridge';
  let split = { ...SPLIT_DEFAULT };
  try {
    const s = JSON.parse(view.localStorage.getItem(STORE) ?? 'null');
    if (s && Number.isFinite(s.col) && Number.isFinite(s.row)) split = { col: clampSplit(s.col), row: clampSplit(s.row) };
  } catch { /* a bad stored value keeps the default */ }

  // Shown in a single-station layout whose panel is in its own window.
  const note = doc.createElement('section');
  note.id = 'pane-note';
  note.className = 'panel pane-note';
  note.hidden = true;
  note.innerHTML = '<p class="pane-note-text"></p><button type="button" class="pane-note-back">Bring it back</button>';
  host.append(note);

  const dividers = {
    col: divider('vertical', 'Resize the chart and the radar'),
    row: divider('horizontal', 'Resize the window and the displays below'),
  };

  // A button on each panel that can leave: open in its own window, or bring it back.
  for (const name of POPPABLE) {
    const panel = doc.getElementById(PANEL_ID[name]);
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'pop-btn';
    b.dataset.pop = name;
    // In the panel's own toolbar where it has a place for it, else in its corner.
    const slot = panel.querySelector('[data-pop-slot]');
    if (slot) slot.append(b);
    else { b.classList.add('pop-float'); panel.append(b); }
    b.addEventListener('click', () => (wins.has(name) ? dock(name) : popOut(name)));
    label(name);
  }
  note.querySelector('button').addEventListener('click', () => dock(layout));

  function label(name) {
    const b = popButton(name);
    if (!b) return;
    const away = wins.has(name);
    b.textContent = away ? 'DOCK' : 'POP OUT';
    b.title = away ? `Bring the ${LABEL[name]} back to the main window` : `Open the ${LABEL[name]} in its own window, for a second screen`;
    b.setAttribute('aria-label', b.title);
  }

  function popButton(name) {
    return (wins.get(name)?.panel ?? doc.getElementById(PANEL_ID[name]))?.querySelector(`.pop-btn[data-pop="${name}"]`);
  }

  function divider(orientation, name) {
    const d = doc.createElement('div');
    d.className = `pane-split pane-split-${orientation === 'vertical' ? 'col' : 'row'}`;
    d.setAttribute('role', 'separator');
    d.setAttribute('aria-orientation', orientation);
    d.setAttribute('aria-label', `${name}; arrows move it, Home resets it`);
    d.setAttribute('aria-valuemin', String(Math.round(SPLIT_MIN * 100)));
    d.setAttribute('aria-valuemax', String(Math.round((1 - SPLIT_MIN) * 100)));
    d.tabIndex = 0;
    d.title = 'Drag to resize; double-click resets';
    d.hidden = true;
    host.append(d);
    const key = orientation === 'vertical' ? 'col' : 'row';
    let drag = false;
    d.addEventListener('pointerdown', (ev) => { drag = true; d.setPointerCapture(ev.pointerId); ev.preventDefault(); });
    d.addEventListener('pointermove', (ev) => { if (drag) setSplit(key, shareAt(key, ev), false); });
    const end = () => { if (drag) { drag = false; save(); } };
    d.addEventListener('pointerup', end);
    d.addEventListener('pointercancel', end);
    d.addEventListener('dblclick', () => setSplit(key, SPLIT_DEFAULT[key]));
    // Arrow keys steer the ship everywhere else: on a divider they move it (along its own axis)
    // and none of them reaches the helm or the telegraph.
    d.addEventListener('keydown', (ev) => {
      const k = ev.key;
      if (!(k === 'Home' || k.startsWith('Arrow'))) return;
      ev.preventDefault();
      ev.stopPropagation();
      const v = split[key];
      const next = k === 'Home' ? SPLIT_DEFAULT[key]
        : (key === 'col' ? { ArrowLeft: v - STEP, ArrowRight: v + STEP } : { ArrowUp: v - STEP, ArrowDown: v + STEP })[k];
      if (next !== undefined) setSplit(key, next);
    });
    return d;
  }

  /** The share a pointer at this place gives the first pane of a split. */
  function shareAt(key, ev) {
    const gap = parseFloat(view.getComputedStyle(host).rowGap) || 0;
    if (key === 'col') {
      const a = doc.getElementById(PANEL_ID.ecdis).getBoundingClientRect();
      const b = doc.getElementById(PANEL_ID.radar).getBoundingClientRect();
      return (ev.clientX - gap / 2 - a.left) / Math.max(1, b.right - a.left - gap);
    }
    const a = doc.getElementById(PANEL_ID.window).getBoundingClientRect();
    const lower = ['ecdis', 'radar'].find((p) => !wins.has(p));
    const b = doc.getElementById(PANEL_ID[lower]).getBoundingClientRect();
    return (ev.clientY - gap / 2 - a.top) / Math.max(1, b.bottom - a.top - gap);
  }

  function setSplit(key, v, store = true) {
    split[key] = clampSplit(v);
    apply();
    if (store) save();
  }

  function save() {
    try { view.localStorage.setItem(STORE, JSON.stringify(split)); } catch { /* storage off: the split lasts this visit */ }
  }

  function apply() {
    const out = new Set(wins.keys());
    const narrow = narrowQuery.matches;
    const g = paneGrid(layout, out, split, narrow);
    host.style.gridTemplateAreas = g.areas;
    host.style.gridTemplateRows = g.rows;
    host.style.gridTemplateColumns = g.cols;
    note.hidden = !g.note;
    if (g.note) note.querySelector('p').textContent = `The ${LABEL[layout]} is open in its own window.`;
    const bridge = layout === 'bridge' && !narrow;
    dividers.col.hidden = !(bridge && !out.has('ecdis') && !out.has('radar'));
    dividers.row.hidden = !(bridge && !(out.has('ecdis') && out.has('radar')));
    dividers.col.setAttribute('aria-valuenow', String(Math.round(split.col * 100)));
    dividers.row.setAttribute('aria-valuenow', String(Math.round(split.row * 100)));
    place();
  }

  /** Puts the dividers over the gaps between the panes, a little wider than the gap to be easy to catch. */
  function place() {
    if (dividers.col.hidden && dividers.row.hidden) return;
    const h = host.getBoundingClientRect();
    const gap = parseFloat(view.getComputedStyle(host).rowGap) || 0;
    const w = doc.getElementById(PANEL_ID.window).getBoundingClientRect();
    if (!dividers.row.hidden) {
      Object.assign(dividers.row.style, { left: `${w.left - h.left}px`, width: `${w.width}px`, top: `${w.bottom - h.top - GRIP}px`, height: `${gap + 2 * GRIP}px` });
    }
    if (!dividers.col.hidden) {
      const a = doc.getElementById(PANEL_ID.ecdis).getBoundingClientRect();
      Object.assign(dividers.col.style, { left: `${a.right - h.left - GRIP}px`, width: `${gap + 2 * GRIP}px`, top: `${a.top - h.top}px`, height: `${a.height}px` });
    }
  }

  const ro = new view.ResizeObserver(() => place());
  for (const id of [PANEL_ID.window, PANEL_ID.ecdis, PANEL_ID.radar, 'stations']) {
    const el = id === 'stations' ? host : doc.getElementById(id);
    if (el) ro.observe(el);
  }
  narrowQuery.addEventListener('change', apply);

  function popOut(name) {
    if (!POPPABLE.includes(name)) return null;
    if (wins.has(name)) { wins.get(name).w.focus(); return wins.get(name).w; }
    const panel = doc.getElementById(PANEL_ID[name]);
    const r = panel.getBoundingClientRect();
    // A name of this page's own, so the browser never hands back a window another page (or a
    // reloaded one) still owns.
    const w = view.open('', `bridge3d-${name}-${instance}`, `popup,width=${Math.round(Math.max(520, r.width))},height=${Math.round(Math.max(380, r.height))}`);
    if (!w) { onBlocked(name); return null; }
    const d = w.document;
    d.head.replaceChildren();
    d.body.replaceChildren();
    const meta = d.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    const css = d.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('styles.css', doc.baseURI).href;
    // The title after the head is rebuilt (setting it first, the rebuild took its <title> away).
    const title = d.createElement('title');
    title.textContent = `Bridge 3D — ${TITLE[name]}`;
    d.head.append(meta, title, css);
    syncRoot(d);
    d.body.className = 'popout';
    const stations = d.createElement('main');
    stations.id = 'stations';
    stations.dataset.layout = name;
    stations.dataset.popout = name;
    stations.style.gridTemplate = `"${name}" minmax(0, 1fr) / minmax(0, 1fr)`;
    d.body.append(stations);
    const mark = doc.createComment(`${name} is in its own window`);
    panel.before(mark);
    stations.append(panel);
    wins.set(name, { w, mark, panel });
    panel.inert = inert;
    bindWindow(w);
    w.addEventListener('pagehide', () => dock(name));
    label(name);
    apply();
    onChange();
    // The focus goes with the panel, to its DOCK button.
    w.focus();
    popButton(name)?.focus({ preventScroll: true });
    return w;
  }

  function dock(name) {
    const p = wins.get(name);
    if (!p) return;
    wins.delete(name);
    const hadFocus = !p.w.closed && p.w.document.hasFocus();
    p.panel.inert = false;
    p.mark.replaceWith(p.panel);
    label(name);
    if (!p.w.closed) p.w.close();
    apply();
    onChange();
    // Back in the page, the focus lands on the panel's POP OUT button (not lost on the body), or,
    // when the layout does not show the panel, on the layout button that does.
    if (hadFocus || doc.activeElement === doc.body || !doc.activeElement) {
      const b = popButton(name);
      const to = b && b.getClientRects().length ? b : doc.querySelector(`[data-layout-btn="${name}"]`);
      to?.focus({ preventScroll: true });
    }
  }

  // The panel's window wears the page's palette and effects setting.
  function syncRoot(d) {
    const from = doc.documentElement, to = d.documentElement;
    for (const a of [...to.attributes]) if (!from.hasAttribute(a.name)) to.removeAttribute(a.name);
    for (const a of from.attributes) to.setAttribute(a.name, a.value);
  }
  new view.MutationObserver(() => { for (const p of wins.values()) syncRoot(p.w.document); })
    .observe(doc.documentElement, { attributes: true });
  // Closing or reloading the page brings the panels' windows down with it.
  view.addEventListener('pagehide', () => { for (const p of wins.values()) p.w.close(); });

  apply();

  return {
    get split() { return { ...split }; },
    get out() { return [...wins.keys()]; },
    /** Whether a panel is in its own window. */
    isOut: (name) => wins.has(name),
    /** Whether a panel in its own window is on a screen (not closed or minimised). */
    isOutShown(name) { const p = wins.get(name); return !!p && !p.w.closed && !p.w.document.hidden; },
    /** Whether a panel's window is shown (on another screen while the page is hidden). */
    shown() {
      for (const p of wins.values()) if (!p.w.closed && !p.w.document.hidden) return true;
      return false;
    },
    /** While a dialog holds the page, the panels' windows take no clicks either. */
    setInert(v) {
      if (inert === v) return;
      inert = v;
      for (const p of wins.values()) p.panel.inert = v;
    },
    setLayout(name) { layout = name; apply(); },
    setSplit,
    popOut,
    dock,
    /** A window closed without telling (a crash, a blocked unload): its panel comes back. */
    check() { for (const [name, p] of wins) if (p.w.closed) dock(name); },
    /** Finds an element in the page or in a panel's window. */
    find(sel) {
      for (const p of wins.values()) {
        const el = p.panel.matches(sel) ? p.panel : p.panel.querySelector(sel);
        if (el) return el;
      }
      return null;
    },
    /** All the elements matching, in the panels' windows. */
    findAll(sel) {
      const all = [];
      for (const p of wins.values()) all.push(...p.panel.querySelectorAll(sel));
      return all;
    },
  };
}

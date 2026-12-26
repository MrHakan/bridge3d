/**
 * The bridge layout's panes: two dividers size them, and the ECDIS, the radar
 * and the conning panel each open in a window of their own, for a second
 * screen (or the ECDIS and the radar side by side in one window, for the
 * two-screen bridge). The 3D window stays in the main page, which the rest of
 * the bridge is laid out around; the simulation runs there too, and a panel's
 * window drives it while the main page is hidden.
 *
 * A panel opened in its own window is the same element, moved: its canvases,
 * listeners and state go with it, and it comes back when that window closes.
 */

export const POPPABLE = ['ecdis', 'radar', 'conning'];
const PANEL_ID = { window: 'window-panel', ecdis: 'ecdis-panel', radar: 'radar-panel', conning: 'conning' };
const LABEL = { ecdis: 'ECDIS', radar: 'radar', conning: 'conning panel' };
const TITLE = { ecdis: 'ECDIS', radar: 'Radar', conning: 'Conning' };
const STORE = 'bridge3d.panes';
/** The window that holds the ECDIS and the radar side by side (the two-screen bridge). */
export const PAIR = 'ecdis-radar';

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
 * The grid of a panel's own window: one panel fills it, two stand side by side (ECDIS on the
 * left, as in the bridge layout), split at the bridge layout's chart share.
 * @param {string[]} names the panels in the window, in order
 * @param {{col:number}} split
 * @returns {{areas:string, rows:string, cols:string}}
 */
export function windowGrid(names, split) {
  const fr = (v) => `minmax(0, ${v.toFixed(4)}fr)`;
  if (names.length < 2) return { areas: `"${names[0] ?? 'none'}"`, rows: 'minmax(0, 1fr)', cols: 'minmax(0, 1fr)' };
  return { areas: `"${names.join(' ')}"`, rows: 'minmax(0, 1fr)', cols: names.length === 2 ? `${fr(split.col)} ${fr(1 - split.col)}` : names.map(() => fr(1)).join(' ') };
}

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
    // The chart and the radar picture are worked by hand: they have more of the screen, short of all of
    // it, so there is still page to take hold of beside them.
    const tall = layout === 'ecdis' || layout === 'radar' ? 'min(560px, 64vh)' : 'min(420px, 40vh)';
    rows.push([note ? 'note' : layout, narrow && !note ? `minmax(${tall}, 1fr)` : 'minmax(0, 1fr)']);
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
  const wins = new Map(); // name -> { w, mark, panel, win }
  const windows = new Map(); // key -> { key, w, names, stations, divider, bar }
  // The panels themselves (they keep their identity in another window's document).
  const panels = Object.fromEntries(Object.entries(PANEL_ID).map(([k, id]) => [k, doc.getElementById(id)]));
  const instance = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  let inert = false;
  let opened = 0;
  let layout = host.dataset.layout || 'bridge';
  let folded = false;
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
    col: divider('vertical', 'Resize the chart and the radar', host),
    row: divider('horizontal', 'Resize the window and the displays below', host),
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

  function divider(orientation, name, into) {
    const d = into.ownerDocument.createElement('div');
    d.className = `pane-split pane-split-${orientation === 'vertical' ? 'col' : 'row'}`;
    d.setAttribute('role', 'separator');
    d.setAttribute('aria-orientation', orientation);
    d.setAttribute('aria-label', `${name}; arrows move it, Home resets it`);
    d.setAttribute('aria-valuemin', String(Math.round(SPLIT_MIN * 100)));
    d.setAttribute('aria-valuemax', String(Math.round((1 - SPLIT_MIN) * 100)));
    d.tabIndex = 0;
    d.title = 'Drag to resize; double-click resets';
    d.hidden = true;
    into.append(d);
    const key = orientation === 'vertical' ? 'col' : 'row';
    let drag = false;
    d.addEventListener('pointerdown', (ev) => { drag = true; d.setPointerCapture(ev.pointerId); ev.preventDefault(); });
    d.addEventListener('pointermove', (ev) => { if (drag) setSplit(key, shareAt(key, ev, into), false); });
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

  /** The share a pointer at this place gives the first pane of a split (in the page, or in the two-panel window). */
  function shareAt(key, ev, into) {
    const gap = parseFloat(into.ownerDocument.defaultView.getComputedStyle(into).columnGap) || 0;
    if (key === 'col') {
      const a = panels.ecdis.getBoundingClientRect();
      const b = panels.radar.getBoundingClientRect();
      return (ev.clientX - gap / 2 - a.left) / Math.max(1, b.right - a.left - gap);
    }
    const a = panels.window.getBoundingClientRect();
    const lower = ['ecdis', 'radar'].find((p) => !wins.has(p));
    const b = panels[lower].getBoundingClientRect();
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
    // Folded away in the FPS view, the conning has no row: what is left of it floats over the window (styles.css).
    const g = paneGrid(layout, folded && layout === 'window' ? new Set([...out, 'conning']) : out, split, narrow);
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
    for (const win of windows.values()) gridWindow(win);
  }

  /** Lays out a panel's window for the panels it holds, with a divider between two. */
  function gridWindow(win) {
    const names = POPPABLE.filter((n) => win.names.has(n));
    const g = windowGrid(names, split);
    Object.assign(win.stations.style, { gridTemplateAreas: g.areas, gridTemplateRows: g.rows, gridTemplateColumns: g.cols });
    win.stations.dataset.panes = String(names.length);
    const d = win.divider;
    if (!d) return;
    d.hidden = !(win.names.has('ecdis') && win.names.has('radar'));
    d.setAttribute('aria-valuenow', String(Math.round(split.col * 100)));
    if (d.hidden) return;
    const h = win.stations.getBoundingClientRect();
    const gap = parseFloat(win.w.getComputedStyle(win.stations).columnGap) || 0;
    const a = panels.ecdis.getBoundingClientRect();
    Object.assign(d.style, { left: `${a.right - h.left - GRIP}px`, width: `${gap + 2 * GRIP}px`, top: `${a.top - h.top}px`, height: `${a.height}px` });
  }

  /** Puts the dividers over the gaps between the panes, a little wider than the gap to be easy to catch. */
  function place() {
    if (dividers.col.hidden && dividers.row.hidden) return;
    const h = host.getBoundingClientRect();
    const gap = parseFloat(view.getComputedStyle(host).rowGap) || 0;
    const w = panels.window.getBoundingClientRect();
    if (!dividers.row.hidden) {
      Object.assign(dividers.row.style, { left: `${w.left - h.left}px`, width: `${w.width}px`, top: `${w.bottom - h.top - GRIP}px`, height: `${gap + 2 * GRIP}px` });
    }
    if (!dividers.col.hidden) {
      const a = panels.ecdis.getBoundingClientRect();
      Object.assign(dividers.col.style, { left: `${a.right - h.left - GRIP}px`, width: `${gap + 2 * GRIP}px`, top: `${a.top - h.top}px`, height: `${a.height}px` });
    }
  }

  const ro = new view.ResizeObserver(() => place());
  for (const id of [PANEL_ID.window, PANEL_ID.ecdis, PANEL_ID.radar, 'stations']) {
    const el = id === 'stations' ? host : doc.getElementById(id);
    if (el) ro.observe(el);
  }
  narrowQuery.addEventListener('change', apply);

  /** Opens a panel in its own window, or brings its window forward. */
  function popOut(name) {
    if (!POPPABLE.includes(name)) return null;
    if (wins.has(name)) { wins.get(name).w.focus(); return wins.get(name).w; }
    return openWindow([name]);
  }

  /**
   * Opens one window holding these panels (taken from wherever they are), or brings it forward.
   * @param {string[]} names
   * @param {object} [o]
   * @param {string} [o.key] the window's name (default: the one panel's, or PAIR for the ECDIS and the radar)
   * @param {{left:number, top:number, width:number, height:number}} [o.at] where to put it (screen coordinates)
   * @param {string} [o.hint] a line of steps over the panels, with a Go full screen button
   * @returns {Window|null} null when the browser blocked it
   */
  function openWindow(names, { key, at = null, hint = '' } = {}) {
    names = POPPABLE.filter((n) => names.includes(n));
    if (!names.length) return null;
    key ??= names.length === 1 ? names[0] : names.length === 2 && names.includes('ecdis') && names.includes('radar') ? PAIR : names.join('-');
    const had = windows.get(key);
    if (had && names.every((n) => had.names.has(n)) && had.names.size === names.length) {
      if (hint) setHint(had, hint);
      had.w.focus();
      return had.w;
    }
    // Sized like the panels in the page (side by side), unless it has a place on a screen.
    let width = 0, height = 0;
    for (const n of names) {
      const r = panels[n].getBoundingClientRect();
      width += Math.max(520, r.width);
      height = Math.max(height, 380, r.height);
    }
    // Out of any other window first (that window closes once it holds none).
    for (const n of names) if (wins.has(n)) dock(n, { refocus: false });
    if (windows.has(key)) for (const n of [...windows.get(key).names]) dock(n, { refocus: false });
    const box = at ? `left=${Math.round(at.left)},top=${Math.round(at.top)},width=${Math.round(at.width)},height=${Math.round(at.height)}`
      : `width=${Math.round(width)},height=${Math.round(height)}`;
    // A name of this page's own, so the browser never hands back a window another page (or a
    // reloaded one) still owns.
    // A fresh name each time, so a window still closing is never handed back either.
    const w = view.open('', `bridge3d-${key}-${instance}-${++opened}`, `popup,${box}`);
    if (!w) { onBlocked(names[0]); return null; }
    const d = w.document;
    d.head.replaceChildren();
    d.body.replaceChildren();
    const meta = d.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    // Every stylesheet the bridge has (styles.css and the consoles' own), in its order.
    const sheets = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href'));
    const css = (sheets.length ? sheets : ['styles.css']).map((href) => {
      const link = d.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL(href, doc.baseURI).href;
      return link;
    });
    // The title after the head is rebuilt (setting it first, the rebuild took its <title> away).
    const title = d.createElement('title');
    title.textContent = `Bridge 3D — ${names.map((n) => TITLE[n]).join(' and ')}`;
    d.head.append(meta, title, ...css);
    syncRoot(d);
    d.body.className = 'popout';
    const stations = d.createElement('main');
    stations.id = 'stations';
    stations.dataset.layout = key;
    stations.dataset.popout = key;
    const win = { key, w, names: new Set(), stations, divider: null, bar: null };
    if (hint) win.bar = stepsBar(win, hint);
    d.body.append(stations);
    for (const n of names) {
      const mark = doc.createComment(`${n} is in its own window`);
      panels[n].before(mark);
      stations.append(panels[n]);
      win.names.add(n);
      wins.set(n, { w, mark, panel: panels[n], win });
      panels[n].inert = inert;
    }
    if (names.length === 2 && win.names.has('ecdis') && win.names.has('radar')) {
      win.divider = divider('vertical', 'Resize the chart and the radar', stations);
      const ro = new w.ResizeObserver(() => gridWindow(win));
      ro.observe(stations);
      ro.observe(panels.ecdis);
    }
    windows.set(key, win);
    // A stylesheet arriving after the panels moves them without a rendered frame to tell the
    // ResizeObserver (a window in the background): place the divider again as each one loads.
    for (const l of css) l.addEventListener('load', () => { if (windows.get(key) === win) gridWindow(win); });
    bindWindow(w);
    w.addEventListener('pagehide', () => { if (windows.get(key) === win) for (const n of [...win.names]) dock(n); });
    for (const n of names) label(n);
    apply();
    onChange();
    // The focus goes with the panel, to its DOCK button.
    w.focus();
    popButton(names[0])?.focus({ preventScroll: true });
    return w;
  }

  /** A line of steps over a window's panels (drag it to its screen, go full screen), gone in full screen. */
  function stepsBar(win, hint) {
    const d = win.w.document;
    const bar = d.createElement('div');
    bar.className = 'pop-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<p class="pop-bar-text"></p><button type="button" class="pop-fs">Go full screen</button><button type="button" class="pop-bar-close" aria-label="Hide these steps" title="Hide these steps">×</button>';
    let hidden = false;
    const show = () => { bar.hidden = hidden || !!d.fullscreenElement; };
    bar.querySelector('.pop-fs').addEventListener('click', () => {
      const el = d.documentElement;
      if (!el.requestFullscreen) { setHint(win, 'This browser has no full screen for a page: use its own (F11, or the green button on a Mac).'); return; }
      el.requestFullscreen().catch(() => setHint(win, 'The browser kept this window out of full screen: press F11 (on a Mac, the green full-screen button).'));
    });
    bar.querySelector('.pop-bar-close').addEventListener('click', () => { hidden = true; show(); });
    d.addEventListener('fullscreenchange', show);
    d.body.append(bar);
    bar.querySelector('p').textContent = hint;
    return bar;
  }

  function setHint(win, text) {
    if (!win.bar) win.bar = stepsBar(win, text);
    else { win.bar.querySelector('p').textContent = text; if (!win.w.document.fullscreenElement) win.bar.hidden = false; }
    win.w.document.body.prepend(win.bar);
  }

  /** Brings a panel back into the page; its window closes once it holds no panel. */
  function dock(name, { refocus = true } = {}) {
    const p = wins.get(name);
    if (!p) return;
    wins.delete(name);
    const win = p.win;
    win.names.delete(name);
    const hadFocus = !p.w.closed && p.w.document.hasFocus();
    p.panel.inert = false;
    p.mark.replaceWith(p.panel);
    label(name);
    if (!win.names.size) {
      if (windows.get(win.key) === win) windows.delete(win.key);
      if (!p.w.closed) p.w.close();
    }
    apply();
    onChange();
    if (!refocus) return;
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
  new view.MutationObserver(() => { for (const p of windows.values()) syncRoot(p.w.document); })
    .observe(doc.documentElement, { attributes: true });
  // Closing or reloading the page brings the panels' windows down with it.
  view.addEventListener('pagehide', () => { for (const p of windows.values()) p.w.close(); });

  apply();

  return {
    get split() { return { ...split }; },
    get out() { return [...wins.keys()]; },
    /** Whether a panel is in its own window. */
    isOut: (name) => wins.has(name),
    /** The name of the window a panel is in (its own name, or PAIR), or null in the page. */
    windowOf: (name) => wins.get(name)?.win.key ?? null,
    /** A window by its name, while it is open. */
    window: (key) => windows.get(key)?.w ?? null,
    /** Shows a line of steps in a panel's window (with its Go full screen button). */
    hint(key, text) { const win = windows.get(key); if (win) setHint(win, text); },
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
    /** The conning folded away in the FPS view (js/main.js foldConning). */
    setFolded(on) { folded = on; apply(); },
    setSplit,
    popOut,
    openWindow,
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

/**
 * The bridge over several screens: one click lays it out for one, two or three screens, on top
 * of the panels' own windows (panes.js).
 *
 * - 3 screens: the page keeps the 3D window and the controls; the ECDIS goes full screen on
 *   screen 2 and the radar on screen 3.
 * - 2 screens: the radar and the ECDIS side by side in one window, full screen on screen 2.
 * - 1 screen: the ECDIS and the radar back in the page (the usual layouts).
 *
 * Where the browser has the Window Management API (Chromium's getScreenDetails) and the user
 * allows it, each window is put on its screen and asked to go full screen there. The page's own
 * screen is screen 1; the others follow left to right. Without the API, or when it is refused,
 * the same windows open and a line says how to finish (drag, then full screen). Browsers open
 * windows only from a click, so the layout is remembered and offered again at the next start,
 * never opened on its own.
 */
import { PAIR } from './panes.js';

export const SCREENS_STORE = 'bridge3d.screens';
export const SCREEN_COUNTS = [1, 2, 3];

/** The windows of each layout, the panels each holds and the screen it belongs on. */
export const SCREEN_LAYOUTS = Object.freeze({
  1: [],
  2: [{ key: PAIR, names: ['ecdis', 'radar'], screen: 2, label: 'radar and ECDIS' }],
  3: [
    { key: 'ecdis', names: ['ecdis'], screen: 2, label: 'ECDIS' },
    { key: 'radar', names: ['radar'], screen: 3, label: 'radar' },
  ],
});

/**
 * The screens in the layouts' order: the page's own screen is screen 1, the others follow left
 * to right (top to bottom where two share a left edge).
 * @param {Array<{left:number, top:number}>} screens
 * @param {{left:number, top:number}|null} current the screen the page is on
 */
export function orderScreens(screens, current) {
  const list = [...(screens ?? [])];
  const same = (s) => current && s.left === current.left && s.top === current.top && s.width === current.width && s.height === current.height;
  const first = list.find((s) => s === current) ?? list.find(same) ?? null;
  const rest = list.filter((s) => s !== first).sort((a, b) => a.left - b.left || a.top - b.top);
  return first ? [first, ...rest] : rest;
}

/** The part of a screen a window may fill (screen coordinates, without the task bar or dock). */
const room = (s) => ({ left: s.availLeft ?? s.left, top: s.availTop ?? s.top, width: s.availWidth ?? s.width, height: s.availHeight ?? s.height });

/**
 * The windows a layout opens, each with its screen and the place on it; both null where the
 * computer has no such screen (or the browser does not say).
 * @param {number} count
 * @param {Array<object>} ordered screens from orderScreens
 */
export function screenPlan(count, ordered = []) {
  return (SCREEN_LAYOUTS[count] ?? []).map((w) => {
    const target = ordered[w.screen - 1] ?? null;
    return { ...w, names: [...w.names], target, at: target ? room(target) : null };
  });
}

const FULL = 'press Go full screen (or F11; on a Mac, the green full-screen button)';

/**
 * The line of steps in a layout's window.
 * @param {object} item from screenPlan
 * @param {''|'none'|'refused'} why why no window has a place: no API, or not allowed ('' when the screens are known)
 */
export function windowSteps(item, why = 'none') {
  if (item.at) return `On screen ${item.screen}: ${FULL} if it is not full screen yet.`;
  if (!why) return `No screen ${item.screen} was found: put this window where it suits, then ${FULL}.`;
  return `Drag this window to screen ${item.screen}, then ${FULL}.`;
}

/**
 * The line in the page once a layout's windows are open.
 * @param {number} count
 * @param {Array<object>} plan from screenPlan
 * @param {''|'none'|'refused'} why as windowSteps
 * @param {number} found the screens the browser reported
 */
export function pageSteps(count, plan, why = 'none', found = 0) {
  const placed = plan.filter((p) => p.at), loose = plan.filter((p) => !p.at);
  const on = placed.map((p) => `the ${p.label} is on screen ${p.screen}`).join(' and ');
  if (!loose.length) return `${count} screens: ${on}. A window that is not full screen yet has a Go full screen button.`;
  const drag = loose.map((p) => `the ${p.label} window to screen ${p.screen}`).join(' and ');
  if (!why) return `${count} screens, but the browser found ${found}: ${on ? `${on}; ` : ''}place the ${loose.map((p) => p.label).join(' and ')} window where it suits.`;
  const lead = why === 'refused' ? 'Window placement was not allowed, so drag' : 'Drag';
  return `${count} screens: ${lead} ${drag}, then press Go full screen or F11 in each (on a Mac, the green full-screen button).`;
}

/**
 * @param {object} o
 * @param {ReturnType<import('./panes.js').createPanes>} o.panes
 * @param {Iterable<HTMLButtonElement>} o.buttons the Screens choice ([data-screens])
 * @param {HTMLElement} o.note the line under the app bar (.screens-text, .screens-actions, .screens-close)
 * @param {() => void} [o.onOpen] a layout with windows is being opened (the page makes room for the 3D window)
 */
export function createScreens({ panes, buttons, note, onOpen = () => {} }) {
  const doc = note.ownerDocument;
  const view = doc.defaultView;
  const text = note.querySelector('.screens-text');
  const actions = note.querySelector('.screens-actions');
  let kind = null; // what the line shows: 'offer', 'steps' or null
  let offered = false;
  buttons = [...buttons];
  for (const b of buttons) b.addEventListener('click', () => choose(Number(b.dataset.screens)));
  note.querySelector('.screens-close').addEventListener('click', () => say(null));

  function stored() {
    try {
      const s = JSON.parse(view.localStorage.getItem(SCREENS_STORE) ?? 'null');
      return SCREEN_COUNTS.includes(s?.count) ? s.count : 1;
    } catch { return 1; }
  }

  function save(count) {
    try { view.localStorage.setItem(SCREENS_STORE, JSON.stringify({ count })); } catch { /* storage off: kept for this visit */ }
  }

  /** The layout the windows make now: the pair window is 2, the ECDIS and the radar each in its own 3. */
  function current() {
    const e = panes.windowOf('ecdis'), r = panes.windowOf('radar');
    if (e === PAIR && r === PAIR) return 2;
    if (e === 'ecdis' && r === 'radar') return 3;
    return 1;
  }

  function say(line, buttonsFor = [], what = 'steps') {
    kind = line ? what : null;
    note.hidden = !line;
    text.textContent = line ?? '';
    actions.replaceChildren(...buttonsFor.map(({ label, run }) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', run);
      return b;
    }));
  }

  function sync() {
    const n = current();
    for (const b of buttons) b.setAttribute('aria-pressed', String(Number(b.dataset.screens) === n));
    // The steps are done with once their windows are gone.
    if (n === 1 && kind === 'steps') say(null);
  }

  /** Asks the browser for the screens; [] and the reason where it has no API or the user says no. */
  async function screensNow() {
    if (typeof view.getScreenDetails !== 'function') return { ordered: [], why: 'none' };
    try {
      const d = await view.getScreenDetails();
      return { ordered: orderScreens(d.screens, d.currentScreen), why: '' };
    } catch { return { ordered: [], why: 'refused' }; }
  }

  async function choose(count) {
    if (!SCREEN_COUNTS.includes(count)) return;
    save(count);
    offered = true;
    if (count === 1) {
      for (const n of ['ecdis', 'radar']) panes.dock(n);
      say(null);
      sync();
      return;
    }
    onOpen();
    const { ordered, why } = await screensNow();
    const plan = screenPlan(count, ordered);
    openFrom(plan, 0, count, why, ordered.length);
  }

  /** Opens the plan's windows from this one on; a browser that opens one window per click gets a button for the next. */
  function openFrom(plan, i, count, why, found) {
    for (; i < plan.length; i++) {
      const item = plan[i];
      const w = panes.openWindow(item.names, { key: item.key, at: item.at, hint: windowSteps(item, why) });
      if (!w) {
        const next = i;
        say(`${count} screens: the browser opened no more windows from that click.`, [{ label: `Open the ${item.label} window`, run: () => openFrom(plan, next, count, why, found) }]);
        sync();
        return;
      }
      if (item.at) fullScreen(w, item.target);
    }
    say(pageSteps(count, plan, why, found));
    sync();
  }

  // Full screen on its screen; a browser that wants a click in that window first keeps the
  // window's Go full screen button.
  function fullScreen(w, target) {
    try {
      w.document.documentElement.requestFullscreen?.({ screen: target })?.catch(() => {});
    } catch { /* not allowed without a click there */ }
  }

  return {
    choose,
    sync,
    /** The remembered layout, if any (1 when none). */
    get chosen() { return stored(); },
    get current() { return current(); },
    /** At a session's start: offers to reopen the remembered layout (once a visit, and only by a click). */
    offer() {
      const n = stored();
      if (offered || n === 1 || current() !== 1) return;
      offered = true;
      say(`Last time the bridge was laid out over ${n} screens.`, [{ label: `Reopen on ${n} screens`, run: () => choose(n) }], 'offer');
    },
  };
}

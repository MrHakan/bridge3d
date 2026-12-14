// The site's netplay (mrhakan.github.io /games/netplay.js), loaded only when a multiplayer exercise is
// hosted or joined: a solo run makes no request beyond this site. The page at /bridge3d/ finds it at
// /games/netplay.js; the tests serve a pinned copy there (tests/vendor/netplay.js).

/** The netplay protocol this build speaks (netplay's NP.VERSION). */
export const NETPLAY_VERSION = 2;
/** Netplay's id for bridge3d's rooms. */
export const GAME_ID = 'bridge3d';
/** Connection modes offered: netplay's automatic internet route, or two tabs of one browser. */
export const NET_MODES = Object.freeze({ auto: 'Internet', local: 'This browser (tabs)' });

/** Where netplay is, from this page. */
export const netplayUrl = (base = document.baseURI) => new URL('../games/netplay.js', base).href;

/** A room code as netplay takes it: 4–5 letters and digits. */
export const roomCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

let loading = null;

function checked(NP) {
  if (!NP || typeof NP.host !== 'function' || typeof NP.join !== 'function') throw new Error('The multiplayer service did not load: reload the page to try again.');
  if (NP.VERSION !== NETPLAY_VERSION) throw new Error('The multiplayer service has changed since this page loaded: reload the page.');
  return NP;
}

/** Loads netplay once (a script tag; it sets window.Netplay). */
export function loadNetplay(url) {
  if (globalThis.Netplay) return Promise.resolve().then(() => checked(globalThis.Netplay));
  loading ??= new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = url ?? netplayUrl();
    el.async = true;
    el.onload = () => resolve(globalThis.Netplay);
    el.onerror = () => { loading = null; el.remove(); reject(new Error('The multiplayer service could not be reached: check the connection and try again.')); };
    document.head.append(el);
  }).then(checked);
  return loading;
}

/** What netplay's errors say, as a sentence. */
const sentence = (err) => {
  const m = String(err?.message ?? err ?? 'unknown error').trim();
  return m ? m[0].toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.') : 'The connection failed.';
};

/** Opens a room as its host. Resolves with the netplay Session. */
export async function hostRoom({ mode = 'auto', onStatus = () => {} } = {}) {
  const NP = await loadNetplay();
  try { return await NP.host(NET_MODES[mode] ? mode : 'auto', GAME_ID, null, onStatus, { background: true }); }
  catch (err) { throw new Error(sentence(err)); }
}

/** Joins the room `code`. Resolves with the netplay Session. */
export async function joinRoom(code, { mode = 'auto', onStatus = () => {} } = {}) {
  const c = roomCode(code);
  if (c.length < 4) throw new Error('An exercise code is 4 or 5 letters and digits.');
  const NP = await loadNetplay();
  try { return await NP.join(NET_MODES[mode] ? mode : 'auto', c, onStatus, { background: true }); }
  catch (err) { throw new Error(sentence(err)); }
}

/**
 * Puts the host's room on the site's open lobby list (mrhakan.github.io games/lobbies.js, which netplay
 * loads), under `name` and with the chart `area` (an option of netplay's bridge3d entry), while the
 * exercise musters. Netplay never sees this exercise start, so the caller takes the listing off with
 * `listing.stop(why)` when it does; leaving the room takes it off by itself. A shared sea's listing
 * stays on while it runs: `keepFull` keeps it on the list when every seat is taken (shown full), and
 * `running` (or `listing.set({running})` later) shows it under way. A site whose list knows neither
 * takes a full room off and shows no more. Resolves with the listing, or null when the room is no
 * longer open (left while the list's code loaded).
 */
export async function listRoom(link, { area, name, keepFull = false, running = false } = {}) {
  const NP = await loadNetplay();
  let L;
  try { L = await NP.loadLobbies(); }
  catch (err) { throw new Error(`The open lobby list could not be reached: ${sentence(err)}`); }
  if (!link?.isHost || !link.alive || link.state !== 'lobby') return null;
  if (area) link.gameOptions = { ...link.gameOptions, area };
  return L.announce(link, { name, keepFull, running }) ?? null;
}

/** The link that opens this page on the join form for room `code`. */
export function inviteLink(code, mode = 'auto', loc = location) {
  const u = new URL(loc.pathname, loc.origin);
  u.searchParams.set('play', 'join');
  u.searchParams.set('room', roomCode(code));
  if (mode === 'local') u.searchParams.set('net', 'local');
  return u.href;
}

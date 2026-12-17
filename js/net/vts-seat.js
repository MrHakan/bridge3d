/* ==========================================================================
   The instructor as the VTS (a multiplayer exercise's shore seat, no ship).

   IMO A.1158(32) (2021): a VTS gives information that helps the decisions
   taken on board and monitors and manages the traffic; the master stays
   responsible for his ship. The service a VTS gives is the competent
   authority's choice; this exercise keeps the three levels of the older
   A.857(20) as the instructor's setting: information only (INS); with
   navigational assistance (NAS: advice); with traffic organisation (TOS:
   instructions too).

   Message markers (SMCP A.918(22) A1/1.6; IALA G1132): a VTS message starts
   with one of INFORMATION, WARNING, ADVICE, INSTRUCTION, QUESTION, ANSWER,
   REQUEST (INTENTION is a ship's). IALA G1089: VTS messages say what is to be
   achieved, never a helm or engine order; the phrases below keep to that.
   ========================================================================== */

/** The markers a VTS may put first, in the SMCP's order. */
export const VTS_MARKERS = Object.freeze(['INFORMATION', 'WARNING', 'ADVICE', 'INSTRUCTION', 'QUESTION', 'ANSWER', 'REQUEST']);

/** The service levels the instructor picks, and the markers each allows. */
export const VTS_LEVELS = Object.freeze({
  ins: Object.freeze({ label: 'Information (INS)', markers: Object.freeze(['INFORMATION', 'WARNING', 'QUESTION', 'ANSWER', 'REQUEST']) }),
  nas: Object.freeze({ label: 'Information and navigational assistance (NAS)', markers: Object.freeze(['INFORMATION', 'WARNING', 'ADVICE', 'QUESTION', 'ANSWER', 'REQUEST']) }),
  tos: Object.freeze({ label: 'Information, assistance and traffic organisation (TOS)', markers: VTS_MARKERS })
});

/** The level an exercise has when none is given. */
export const VTS_DEFAULT_LEVEL = 'nas';

/**
 * Ready phrases, each with its marker (SMCP A1/1.6 and IALA G1132): what to achieve, never how to
 * steer. `…` marks a word the instructor fills in.
 */
export const VTS_PHRASES = Object.freeze([
  ['INFORMATION', 'Vessel … is crossing the fairway at the … buoy.'],
  ['INFORMATION', 'You are … NM from the … buoy.'],
  ['INFORMATION', 'Visibility in the area is … NM.'],
  ['WARNING', 'You are running into danger. Shallow water ahead of you.'],
  ['WARNING', 'You are in the separation zone.'],
  ['WARNING', 'Vessel … is not under command.'],
  ['ADVICE', 'Advise you to keep clear of the fairway.'],
  ['ADVICE', 'Advise you to keep to the starboard side of the fairway.'],
  ['ADVICE', 'Advise you to reduce speed in the area.'],
  ['INSTRUCTION', 'Do not enter the fairway.'],
  ['INSTRUCTION', 'Remain west of the … buoy.'],
  ['INSTRUCTION', 'Do not overtake in the fairway.'],
  ['QUESTION', 'What is your ETA at the … buoy?'],
  ['QUESTION', 'What are your intentions?'],
  ['REQUEST', 'Report your position.'],
  ['REQUEST', 'Report when you are abeam of the … buoy.']
].map(([marker, text]) => Object.freeze({ marker, text })));

/**
 * A VTS call as it goes on the air: `marker` first, then the text (any marker already at its head
 * taken off). Refused ({ ok: false, why }) for a marker the exercise's `level` does not allow, or an
 * empty text.
 */
export function vtsCall(marker, text, level = VTS_DEFAULT_LEVEL) {
  const allowed = (VTS_LEVELS[level] ?? VTS_LEVELS[VTS_DEFAULT_LEVEL]).markers;
  const body = String(text ?? '').trim().replace(new RegExp(`^(${VTS_MARKERS.join('|')})\\s*[.:]?\\s*`, 'i'), '');
  if (!body) return { ok: false, why: 'Say something after the marker.' };
  if (!marker) return { ok: true, text: body };
  if (!VTS_MARKERS.includes(marker)) return { ok: false, why: `No such message marker: ${marker}.` };
  if (!allowed.includes(marker)) return { ok: false, why: `${marker} is beyond this VTS's service (${(VTS_LEVELS[level] ?? VTS_LEVELS[VTS_DEFAULT_LEVEL]).label}).` };
  return { ok: true, text: `${marker}. ${body}` };
}

/** Where the VTS seat watches from (the chart's centre, e/n in metres), for its radar and ECDIS. */
export function vtsSite(area) {
  const b = area?.chart?.bounds;
  if (!b) return { e: 0, n: 0 };
  return { e: (b.e0 + b.e1) / 2, n: (b.n0 + b.n1) / 2 };
}

/** The VTS's VHF aerial above the sea (m): a shore mast's, for the range of her calls (js/gmdss/vhf.js). */
export const VTS_AERIAL_M = 60;

/** A ship answers a VTS INSTRUCTION on the VHF within this (s): that she complies, or why she cannot. */
export const VTS_ANSWER_S = 180;
/** An answer that she does not comply; with a reason, words beyond these. */
const UNABLE = /\b(unable|cannot|can not|not able|negative)\b/i;
const quote = (text) => `"${text.length > 48 ? `${text.slice(0, 46).trimEnd()}…` : text}"`;

/**
 * The debrief row for the VTS's INSTRUCTIONs to her (IMO A.1158(32) 6.1, 6.3: a ship follows them, or
 * says why safety keeps her from it). From her record (her VHF calls and those she heard, js/net/session.js):
 * the VTS's `VHF, <station>: INSTRUCTION. …` that name her, and her own `VHF, <name>: …` after each, within
 * VTS_ANSWER_S. An answer of "unable"/"cannot"/"negative" counts with a reason (a few words more); none, or
 * "unable" alone, fails. No INSTRUCTION to her, no row.
 */
export function vtsInstructionRows(events, name, { over = false, time = 0 } = {}) {
  if (!name || !Array.isArray(events)) return [];
  const me = String(name).toUpperCase(), mine = `VHF, ${me}: `;
  const calls = events.filter((e) => typeof e?.text === 'string' && e.text.startsWith('VHF, '));
  const orders = calls.filter((e) => {
    const m = /^VHF, [^:]+: INSTRUCTION\. (.*)$/s.exec(e.text);
    return m && !e.text.toUpperCase().startsWith(mine) && m[1].toUpperCase().includes(me);
  });
  if (!orders.length) return [];
  const told = orders.map((o) => {
    const body = o.text.replace(/^VHF, [^:]+: INSTRUCTION\. /, '');
    const a = calls.find((e) => e.t >= o.t && e.t <= o.t + VTS_ANSWER_S && e !== o && e.text.toUpperCase().startsWith(mine));
    const said = a ? a.text.slice(mine.length) : null;
    const unable = said !== null && UNABLE.test(said);
    const reason = unable && said.replace(UNABLE, '').replace(/[^a-z]+/gi, ' ').trim().split(' ').filter((w) => w.length > 2).length >= 3;
    const due = o.t + VTS_ANSWER_S;
    return { t: o.t, body, said, at: a?.t ?? null, how: !a ? (over || time > due ? 'none' : 'waiting') : unable ? (reason ? 'reason' : 'bare') : 'complies' };
  });
  const bad = told.find((x) => x.how === 'none' || x.how === 'bare');
  const waiting = told.some((x) => x.how === 'waiting');
  const n = (k) => told.filter((x) => x.how === k).length;
  const parts = [n('complies') && `complies with ${n('complies')}`, n('reason') && `unable with a reason for ${n('reason')}`].filter(Boolean);
  return [{
    id: 'vts-instructions',
    label: `VTS instructions: she complies, or says why she cannot (guide: on the VHF within ${VTS_ANSWER_S / 60} min; IMO A.1158(32))`,
    pass: bad ? false : waiting ? null : true,
    value: bad ? (bad.how === 'none' ? `No answer to ${quote(bad.body)}` : `"Unable" with no reason to ${quote(bad.body)}`)
      : `${told.length} instruction${told.length === 1 ? '' : 's'}${parts.length ? `: ${parts.join('; ')}` : ''}${waiting ? '; one waits for her answer' : ''}`,
    at: bad?.t ?? told.at(-1).at ?? told.at(-1).t
  }];
}

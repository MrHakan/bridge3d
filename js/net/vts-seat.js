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

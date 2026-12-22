/* ==========================================================================
   Bridge 3D — the setup's choice icons
   --------------------------------------------------------------------------
   24×24 line icons for js/setup-choices.js, keyed `field:value`. Drawn with
   currentColor strokes (CSS sets the stroke); `class="f"` marks a filled part.
   ========================================================================== */

const ship = (cx, y) => `<path d="M${cx} ${y}c2.4 2.2 2.5 4.8 2.5 6.3v6h-5v-6c0-1.5.1-4.1 2.5-6.3z"/>`;
const loadingHull = (wy) => {
  const t = (wy - 10.5) / 9;
  const bx = (21.5 - 3 * t).toFixed(1);
  const sx = (2.5 + 2 * t).toFixed(1);
  return `<path class="w" d="M${sx} ${wy}H${bx}L18.5 19.5H4.5Z"/>`
    + '<path d="M5.5 10.5V7h4.2v3.5M7.2 7V5.2"/>'
    + '<path d="M2.5 10.5h19l-3 9h-14z"/>'
    + `<path d="M1.2 ${wy}h21.6"/>`;
};
const cloud = (dy = 0) => `<path d="M7 ${(14.5 + dy).toFixed(1)}h9.5a3.5 3.5 0 0 0 .2-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 7 ${(14.5 + dy).toFixed(1)}z"/>`;
const sun = (r = 3.6) => `<circle cx="12" cy="12" r="${r}"/>` + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
  const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
  return `<path d="M${(12 + c * (r + 2.2)).toFixed(1)} ${(12 + s * (r + 2.2)).toFixed(1)}L${(12 + c * (r + 4.4)).toFixed(1)} ${(12 + s * (r + 4.4)).toFixed(1)}"/>`;
}).join('');

/** The common icon for a drill that is off. */
export const CHOICE_OFF = '<circle cx="12" cy="12" r="7.5"/><path d="M6.7 17.3L17.3 6.7"/>';

export const CHOICE_ICONS = Object.freeze({
  'density:light': ship(12, 5.8),
  'density:moderate': ship(7.5, 4.2) + ship(16.5, 7.6),
  'density:heavy': ship(4.4, 7.2) + ship(12, 3.2) + ship(19.6, 8.2),
  'visibility:clear': sun(),
  'visibility:haze': '<circle cx="12" cy="9.5" r="3.4"/><path d="M4 15h16M6 18.5h12"/>',
  'visibility:fog': '<path d="M4 6.5h16M3 10.2h18M5 13.8h14M7 17.5h10"/>',
  'visibility:bank': '<path d="M11 8h9M9 12h11M11 16h9"/><path d="M3 12h3.5M5 10l2 2-2 2"/>',
  'sea:calm': '<path d="M3 12h18"/>',
  'sea:moderate': '<path d="M3 12c2.2-2.4 4.3-2.4 6.5 0s4.3 2.4 6.5 0 3.5-1.6 5 0"/>',
  'sea:rough': '<path d="M3 9c2.6-3.4 5.4-3.4 8 0s5.4 3.4 8 0"/><path d="M3 15.5c2.6-3.4 5.4-3.4 8 0s5.4 3.4 8 0"/>',
  'precip:none': cloud(1.5),
  'precip:rain': cloud() + '<path d="M9 17.5l-.8 2.2M14 17.5l-.8 2.2"/>',
  'precip:heavy': cloud() + '<path d="M7.5 17l-1 2.8M11 17l-1 2.8M14.5 17l-1 2.8M18 17l-1 2.8"/>',
  'daylight:day': sun(),
  'daylight:dusk': '<path d="M3 16h18M6.5 19.5h11M7.2 16a4.8 4.8 0 0 1 9.6 0"/><path d="M12 8.4V5.8M5.6 10.8L4 9.2M18.4 10.8L20 9.2"/>',
  'daylight:night': '<path d="M15.5 4.5a7.5 7.5 0 1 0 4 11.6A6 6 0 0 1 15.5 4.5z"/>',
  'loading:loaded': loadingHull(13),
  'loading:part': loadingHull(15.2),
  'loading:ballast': loadingHull(17.5),
  // Her plan view: the steering model a wheel, the MMG model her hull with the forces on it.
  'hull:steering': '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 5v5M12 14v5M5 12h5M14 12h5"/>',
  'hull:mmg': '<path d="M12 3c2.6 2.4 3 5 3 7.5V20H9v-9.5C9 8 9.4 5.4 12 3z"/><path d="M12 20v1.5"/><path d="M4 8h3.5M6 6.5L7.5 8 6 9.5M20 16h-3.5M18 14.5L16.5 16l1.5 1.5"/>',
  'ais:required': '<path d="M12 4l5 14-5-3-5 3z"/>',
  'ais:none': '<circle cx="12" cy="12" r="8"/><path d="M12 12L17.6 6.4"/><circle class="f" cx="12" cy="12" r="1.2"/>',
  'mode:training': '<path d="M4 6.5c3-1 5.5-.6 8 1 2.5-1.6 5-2 8-1v11c-3-1-5.5-.6-8 1-2.5-1.6-5-2-8-1z"/><path d="M12 7.5v11"/>',
  'mode:assessment': '<rect x="6" y="4.5" width="12" height="16" rx="1.5"/><path d="M9.5 4.5v-1h5v1"/><path d="M9 13l2 2 4-4.5"/>',
  'mob:drill': '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 4.5v4M12 15.5v4M4.5 12h4M15.5 12h4"/>',
  'dwr:drill': '<path d="M4 3v18M20 3v18" stroke-dasharray="3 3"/><path d="M12 20V4m-4 5 4-5 4 5"/>',
  // ── Gulf of Izmit passages: under a suspension bridge in, out, or a free start ──
  'passage:inbound': '<path d="M7 4v11M17 4v11M3 11h18M7 4q5 7 10 0"/><path d="M3 19h16m-3-3 3 3-3 3"/>',
  'passage:outbound': '<path d="M7 4v11M17 4v11M3 11h18M7 4q5 7 10 0"/><path d="M21 19H5m3-3-3 3 3 3"/>',
  'passage:free': '<circle cx="12" cy="12" r="8"/><path d="M12 7l3 8-3-1.8L9 15z"/>',
  // ── end Gulf of Izmit ──
  // ── Suez Canal transits: a convoy southbound or northbound, under the high bridge, in the lake, in dust, or free ──
  'canal:southbound': '<path d="M8 3v18M16 3v18"/><path d="M12 6v10m-3-3 3 3 3-3"/>',
  'canal:bridge': '<path d="M3 9h18M6 9v11M18 9v11M9 9V6h6v3"/><path d="M12 12v8m-2.5-2.5L12 20l2.5-2.5"/>',
  'canal:newchannel': '<path d="M5 3v18M11 3v18M13 3v18M19 3v18"/><path d="M16 18V8m-2.5 2.5L16 8l2.5 2.5"/>',
  'canal:bitterlake': '<path d="M9 3v5q-5 4 0 8v5M15 3v5q5 4 0 8v5"/><path d="M12 9v6m-2-2 2 2 2-2"/>',
  'canal:dust': '<path d="M3 8h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 18h7"/>',
  'canal:free': '<circle cx="12" cy="12" r="8"/><path d="M12 7l3 8-3-1.8L9 15z"/>',
  // ── end Suez Canal ──
  // The search and rescue drill's three: a liferaft under its canopy, a person in a lifejacket in the sea, a small boat.
  'sar:raft': '<path d="M3.5 16.5h17"/><path d="M5.5 16.5a6.5 6 0 0 1 13 0"/><path d="M12 10.5V6.5"/><circle class="f" cx="12" cy="5.5" r="1.2"/>',
  'sar:piw': '<circle cx="12" cy="7.5" r="2.5"/><path d="M7.5 14.5c1.3-2 2.8-3 4.5-3s3.2 1 4.5 3"/><path d="M3 18c2-1.2 4-1.2 6 0s4 1.2 6 0 4-1.2 6 0"/>',
  'sar:boat': '<path d="M3 14h18l-3.5 5h-11z"/><path d="M8 14V9.5h5.5L16 14"/>',
  'pilot:drill': '<path d="M8 3.5v17M16 3.5v17"/><path d="M8 7h8M8 11h8M8 15h8M8 19h8"/>',
  'heli:drill': '<path d="M6 5h15M13 5v4M2 7l2 5 6 2c1 2 3 2 9 2 5 0 2-7-3-7h-5l-1 2-6-1M12 16v3m6-3v3M9 19h12"/>',
  'anchor:drill': '<circle cx="12" cy="5.5" r="1.8"/><path d="M12 7.3V20M8.5 10.5h7"/><path d="M5 14c.5 3.5 3.5 6 7 6s6.5-2.5 7-6"/><path d="M5 14l-1.5 1.5M19 14l1.5 1.5"/>',
  'berth:drill': '<path d="M3 19h18M5 19v-3h14v3"/><path d="M7 12.5h10l2-3H5z"/><circle cx="8" cy="14.6" r=".9"/><circle cx="16" cy="14.6" r=".9"/><path d="M10 9.5V6h3"/>',
  'sounder:drill': '<path d="M5 6h14l-2.5 4h-9z"/><path d="M9 13.5c2-1.2 4-1.2 6 0M7.5 16.5c3-1.8 6-1.8 9 0M6 19.5c4-2.4 8-2.4 12 0"/>',
  // The steering gear test: a rudder stock and blade under a ship's stern, swung.
  'steer:test': '<path d="M4 6h12l3 5H4z"/><path d="M12 11v3"/><path d="M9 14h6l-1.5 6h-3z"/><path d="M17.5 15.5a4 4 0 0 1 0 4"/>',
  // Emergency steering: the rudder under the stern, and a telephone handset to the steering gear room.
  'emsteer:drill': '<path d="M3 5h12l-2 5H3z"/><path d="M8 10v3"/><path d="M6 13h4l-1 7H7z"/><path d="M15.5 14.5l2-2 3 3-1.2 1.2a1.5 1.5 0 0 1-1.9.2 9 9 0 0 1-2.5-2.5 1.5 1.5 0 0 1 .2-1.9z"/>',
  // Taking over the watch: two officers, one handing a clipboard to the other.
  'handover:on': '<circle cx="7" cy="6" r="2.5"/><circle cx="17" cy="6" r="2.5"/><path d="M3 20v-5a4 4 0 0 1 8 0v5"/><path d="M13 20v-5a4 4 0 0 1 8 0v5"/><path d="M10 12h4v4h-4z"/>',
  // The compass error by the sun: the sun over a compass card's lubber line.
  'compass:sun': '<circle cx="12" cy="14" r="7"/><path d="M12 7v3M12 18v3M5 14h3M16 14h3"/><circle cx="18" cy="5" r="2"/><path d="M18 1v1M22 5h-1M15 5h-1M18 9V8"/>',
  // Heavy weather: a breaking sea, wind over it and a ship rolling to starboard.
  'sea:very-rough': '<path d="M2 13Q8 1 15 9Q10 8 11 13T22 13M2 19q5-4 10 0t10 0"/>',
  'sea:high': '<path d="M1 4h12q4 0 3-3M7 7h15M2 17Q9 6 16 12Q10 11 12 16T22 16M2 21q5-4 10 0t10 0"/>',
  'heavyweather:drill': '<path d="m3 9 18 6-5 4-10-3zM9 11l2-6 6 2-2 6M2 21q5-3 10 0t10 0"/>',
  // The two circulations, seen from above.
  'cyclone:atlantic': '<circle cx="12" cy="12" r="3"/><path d="M3 14a9 9 0 0 0 17-5C18 4 7 6 7 12M21 10A9 9 0 0 0 4 15c2 5 13 3 13-3"/>',
  'cyclone:pacific': '<circle cx="12" cy="12" r="3"/><path transform="translate(24 0) scale(-1 1)" d="M3 14a9 9 0 0 0 17-5C18 4 7 6 7 12M21 10A9 9 0 0 0 4 15c2 5 13 3 13-3"/>',
  // The compass error by amplitude: the sun half risen over the sea horizon, its bearing line; by Polaris: the
  // Pole Star over the compass card's north.
  'compass:amplitude': '<path d="M2 16h20"/><path d="M7 16a5 5 0 0 1 10 0"/><path d="M12 7v2M5.5 9.5l1.4 1.4M18.5 9.5l-1.4 1.4"/><path d="M12 16l-6 6"/>',
  'compass:polaris': '<circle cx="12" cy="15" r="7"/><path d="M12 8v4M12 18v3M5 15h3M16 15h3"/><path d="M12 0.5v5M9.5 3h5M10.2 1.2l3.6 3.6M13.8 1.2l-3.6 3.6"/>',
  // Celestial navigation: the sextant's arc and index arm under the sun, or under three stars.
  'celestial:sun': '<path d="M5 21a10 10 0 0 1 14 0"/><path d="M12 10l-4 11M12 10l5 9"/><circle cx="12" cy="5" r="2.5"/><path d="M12 0.5v1M16.5 5h-1M8.5 5h-1"/>',
  'celestial:stars': '<path d="M5 21a10 10 0 0 1 14 0"/><path d="M12 10l-4 11M12 10l5 9"/><path d="M5 3v3M3.5 4.5h3M12 1v3M10.5 2.5h3M19 4v3M17.5 5.5h3"/>',
  // Fire and flooding.
  'emergency:fire': '<path d="M11 2c3 7-6 7-3 12l-4-3c-2 7 3 11 8 11 8 0 11-8 5-15l-1 5c0-5-2-8-5-10zM10 21q-2-3 2-7 4 4 2 7"/>',
  'emergency:flooding': '<path d="M3 6h18l-3 8H6zM12 6v7M2 17q3-3 6 0t6 0 6 0M2 21q3-3 6 0t6 0 6 0"/>',
  // Sea trials: a ship's track round a turning circle from a straight approach.
  'trials:on': '<path d="M12 21v-7a5 5 0 1 1 5 5h-2"/><path d="M15 17l-2 2 2 2"/><circle class="f" cx="12" cy="21" r="1"/>',
  'satc:drill': '<path d="M5.5 15.5a7 7 0 0 1 9.9-9.9z"/><path d="M10.5 10.5l4-4"/><circle class="f" cx="15.5" cy="5.5" r="1.3"/><path d="M8 18.5l2.5-3M5 20h7"/>',
  'navtex:warning': '<path d="M6 9V4h12v5"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><path d="M8 17v3h8v-3"/><path d="M12 11.5v2.5"/><circle class="f" cx="12" cy="15.4" r=".8"/>',
  'dsc:receive': '<rect x="7" y="7" width="10" height="14" rx="1.5"/><path d="M9.5 3.5L12 7l2.5-3.5"/><path d="M12 11v4"/><circle class="f" cx="12" cy="17.5" r=".9"/>',
  'dsc:false': '<rect x="7" y="7" width="10" height="14" rx="1.5"/><path d="M12 7V3"/><path d="M9.5 11.5l5 5M14.5 11.5l-5 5"/>',
  'dsc:position': '<circle cx="12" cy="12" r="6"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle class="f" cx="12" cy="12" r="1.3"/>',
  'vts:reports': '<path d="M12 9v11M8.5 20h7"/><path d="M9 6a4 4 0 0 1 6 0M6.5 3.5a7.5 7.5 0 0 1 11 0"/><circle class="f" cx="12" cy="8.5" r="1.2"/><path d="M4 14.5h4M16 14.5h4" stroke-dasharray="1.5 1.5"/>',
  // Identifying the vessels seen: binoculars, and two lights in a vertical line over them.
  'identify:on': '<circle cx="7" cy="16" r="3.5"/><circle cx="17" cy="16" r="3.5"/><path d="M10.5 16h3M5 12.5l1.5-4h3l.5 4M19 12.5l-1.5-4h-3l-.5 4"/><circle class="f" cx="12" cy="3" r="1.3"/><circle cx="12" cy="7.5" r="1.3"/>',
  // Manoeuvring and warning signals: a whistle on its mast, its blasts going out (prolonged, short).
  'signals:drill': '<path d="M12 21V11"/><path d="M9 11h6l-1-3h-4z"/><path d="M17 6h4M17 9.5h2M3 6h4M5 9.5h2"/>',
  // Parallel indexing (js/pindex.js): the PPI's ring, an echo on a dashed index line, the wheel-over bar.
  'pindex:drill': '<circle cx="12" cy="12" r="9"/><path d="M15.5 3.8v16.4" stroke-dasharray="2 1.6"/><path d="M13.3 8h4.4"/><circle class="f" cx="15.5" cy="14" r="1.4"/><circle class="f" cx="12" cy="12" r=".9"/>',
  // Coastal navigation: a lighthouse on the shore, and two position lines crossing at the fix (a circle).
  'coastal:drill': '<path d="M4 21l1.5-10h3L10 21"/><path d="M4.5 11h5M5.5 8h3"/><path d="M7 8V6"/><path d="M12 9l10 8M22 9l-10 8"/><circle cx="17" cy="13" r="2.2"/>'
});

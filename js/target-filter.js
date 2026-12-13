/* Target filter: a sea full of AIS targets made readable, as IEC 62388 lets the
   user filter sleeping targets (by range, by class, by speed).

   Only sleeping AIS targets are filtered. Never hidden: a dangerous target, a
   tracked target (TT), an activated one, a lost one, a ship with a trainee on
   her bridge, and the selected target. The display shows how many it hides
   while a filter is on ("FLT · 248 HID"), so a filtered sea never looks
   empty.

   Compact: sleeping targets beyond `compactNm` are drawn smaller (the symbol
   decides how); none are hidden by it.

   The figures are this simulator's. */

const NM = 1852;

export const FILTER_GUIDE = Object.freeze({
  /** The range caps for sleeping targets (NM; Infinity for all). */
  rangesNm: Object.freeze([3, 6, 12, Infinity]),
  /** Slow or stationary: under this speed over the ground (kn). */
  slowKn: 1,
  /** Compact sleeping targets beyond this range (NM). */
  compactNm: 2,
  /** Off as it starts: the display shows every target (IMO ALL). */
  defaults: Object.freeze({ on: false, rangeNm: 6, classB: false, netBuoys: false, slow: false, compact: false }),
  storageKey: 'bridge3d.targetFilter'
});

/** A filter's settings, made whole from what was stored (unknown or bad values fall back). */
export function filterSettings(saved) {
  const d = FILTER_GUIDE.defaults, o = saved && typeof saved === 'object' ? saved : {};
  const bool = (k) => (typeof o[k] === 'boolean' ? o[k] : d[k]);
  const range = o.rangeNm === null || o.rangeNm === 'all' ? Infinity : Number(o.rangeNm);
  return {
    on: bool('on'),
    rangeNm: FILTER_GUIDE.rangesNm.includes(range) ? range : d.rangeNm,
    classB: bool('classB'), netBuoys: bool('netBuoys'), slow: bool('slow'), compact: bool('compact')
  };
}

/** Settings as stored (JSON has no Infinity). */
export const storedSettings = (f) => ({ ...f, rangeNm: Number.isFinite(f.rangeNm) ? f.rangeNm : 'all' });

/** Whether a target is one the filter may hide or shrink: a sleeping AIS target, of no one's watch. */
const filterable = (t, selected) =>
  t.kind === 'ais' && t.state === 'sleeping' && !t.dangerous && !t.activated && !t.player && t.tt == null
  && t.id !== selected && (selected == null || t.ttId !== selected);

/**
 * The filter: `apply` gives the targets to draw and pick, in the list it keeps (no allocation per
 * frame), and how many it hid.
 */
export function createTargetFilter(settings = FILTER_GUIDE.defaults) {
  let f = filterSettings(settings);
  const shown = [];
  const out = { shown, hidden: 0 };
  return {
    get settings() { return f; },
    set(next) { f = filterSettings({ ...f, ...next }); return f; },
    /**
     * @param {object[]} list the sensor targets (range in m, sog in kn for AIS)
     * @param {string|null} selected the selected target's id
     */
    apply(list, selected = null) {
      shown.length = 0;
      out.hidden = 0;
      const cap = f.rangeNm * NM, compactM = FILTER_GUIDE.compactNm * NM;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (!f.on || !filterable(t, selected)) { if (t.compact) t.compact = false; shown.push(t); continue; }
        const hide = t.range > cap || (f.classB && t.static?.cls === 'B') || (f.netBuoys && t.netBuoy)
          || (f.slow && t.sog < FILTER_GUIDE.slowKn);
        if (hide) { out.hidden++; continue; }
        t.compact = f.compact && t.range > compactM;
        shown.push(t);
      }
      return out;
    }
  };
}

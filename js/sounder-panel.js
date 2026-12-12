/* ==========================================================================
   Bridge 3D — Echo sounder panel (DOM)
   --------------------------------------------------------------------------
   The drawer over the conning panel: the depth in the reference and unit
   set, the echogram and the controls. The set itself is js/sounder.js.
   ========================================================================== */

import { SOUNDER_RANGES, SOUNDER_UNITS, SOUNDER_GUIDE, inUnit } from './sounder.js';

const WHY = { nodata: 'NO DATA', aeration: 'AERATION', weak: 'NO BOTTOM', offscale: 'OFF SCALE' };
const DIMS = ['day', 'dusk', 'night'];
const PALETTES = {
  day: { bg: '#07111d', grid: 'rgb(124 203 248 / 18%)', label: '#7ccbf8', bed: ['#ff4d2e', '#f5a623', '#f5e050'], water: ['#3898d8', '#1b3d63'], alarm: '#ff5454', mark: 'rgb(124 203 248 / 22%)' },
  dusk: { bg: '#060c14', grid: 'rgb(124 203 248 / 12%)', label: '#5d9cc0', bed: ['#c83c24', '#c4841c', '#c4b340'], water: ['#2c78ad', '#16314f'], alarm: '#d84444', mark: 'rgb(124 203 248 / 16%)' },
  night: { bg: '#050709', grid: 'rgb(196 90 70 / 14%)', label: '#b87638', bed: ['#7a2216', '#9c5a18', '#8a6a20'], water: ['#4a2a22', '#24140f'], alarm: '#c45a46', mark: 'rgb(184 118 56 / 18%)' }
};

/** A repeatable 0…1 for column i, layer k: the clutter and the fish stay put as the echogram scrolls. */
const hash = (i, k) => {
  let h = (i * 374761393 + k * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * @param {HTMLElement} root  #sounder
 * @param {object} o
 * @param {(key:string, value:any) => void} o.onSet  a setting changed by the user
 * @param {() => void} o.onAck  the ACK key
 * @param {() => void} o.onClose
 * @param {() => ('unack'|'ack'|null)} [o.alarmState] the depth alarm as the alert list has it
 */
export function createSounderPanel(root, { onSet, onAck, onClose, alarmState = () => null }) {
  const q = (sel) => root.querySelector(sel);
  const canvas = q('.snd-gram');
  const ctx = canvas.getContext('2d');
  let snd = null, rev = -1, dim = 'day', drawn = '';

  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !snd) return;
    if (b.dataset.snd) {
      const [key, raw] = b.dataset.snd.split(':');
      const S = snd.settings;
      let v = raw;
      if (key === 'range') v = raw === 'auto' ? 'auto' : stepRange(raw === '+' ? 1 : -1);
      else if (key === 'gain') v = S.gain + Number(raw);
      else if (key === 'alarmOn') v = !S.alarmOn;
      else if (key === 'freq' || key === 'hist') v = Number(raw);
      onSet(key, v);
    } else if (b.id === 'snd-dim') {
      setDim(DIMS[(DIMS.indexOf(dim) + 1) % DIMS.length]);
    } else if (b.id === 'snd-ack') onAck();
    else if (b.id === 'snd-close') onClose();
  });
  root.addEventListener('change', (ev) => {
    const inp = ev.target, key = inp.dataset?.sndInput;
    if (!key || !snd) return;
    // An empty or unreadable field is no entry: the value stays as it was.
    const raw = String(inp.value).trim().replace(',', '.');
    const v = raw === '' ? NaN : Number(raw);
    if (Number.isFinite(v)) onSet(key, v);
    showInput(inp);   // as the set took it (rounded, or within its bounds)
  });
  // Enter commits a field and hands the keys back to the ship; Escape closes the drawer.
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('input[data-snd-input]')) { ev.preventDefault(); ev.target.blur(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); onClose(); }
  });
  root.addEventListener('focusout', (ev) => { if (ev.target.matches?.('input[data-snd-input]') && snd) showInput(ev.target); });

  function showInput(inp) {
    const key = inp.dataset.sndInput;
    inp.value = snd.settings[key].toFixed(key === 'alarmAt' ? 1 : 2);
  }

  /** The next manual scale up or down from the one in use. */
  function stepRange(dir) {
    const cur = snd.range();
    const i = SOUNDER_RANGES.indexOf(cur);
    const at = i < 0 ? SOUNDER_RANGES.findIndex((r) => r >= cur) : i;
    return SOUNDER_RANGES[Math.max(0, Math.min(SOUNDER_RANGES.length - 1, at + dir))];
  }

  function setDim(d) {
    dim = DIMS.includes(d) ? d : 'day';
    drawn = '';
    root.dataset.dim = dim;
    const b = q('#snd-dim');
    b.textContent = dim.toUpperCase();
  }

  /** The controls as the set has them (on a change of settings only). */
  function syncControls() {
    const S = snd.settings, u = SOUNDER_UNITS[S.unit];
    for (const b of root.querySelectorAll('button[data-snd]')) {
      const [key, raw] = b.dataset.snd.split(':');
      let on = null;
      if (key === 'ref' || key === 'unit' || key === 'xdcr') on = S[key] === raw;
      else if (key === 'freq' || key === 'hist') on = S[key] === Number(raw);
      else if (key === 'range' && raw === 'auto') on = S.range === 'auto';
      else if (key === 'alarmOn') { on = S.alarmOn; b.textContent = S.alarmOn ? 'ALM ON' : 'ALM OFF'; }
      if (on !== null) b.setAttribute('aria-pressed', String(on));
    }
    for (const inp of root.querySelectorAll('input[data-snd-input]')) if (inp !== document.activeElement) showInput(inp);
    q('#snd-unit').textContent = u.label;
    q('#snd-ref').textContent = S.ref;
    q('#snd-draft').textContent = `${S.draft.toFixed(2)} m`;
    q('#snd-keel').textContent = `${S.keel.toFixed(2)} m`;
    q('#snd-gain').textContent = `${S.gain} %`;
    q('#snd-freq').textContent = `${S.freq} kHz`;
    q('#snd-hist').textContent = `${S.hist} min`;
    q('#snd-alm').textContent = S.alarmOn ? `ALM ${inUnit(S.alarmAt, S.unit)} ${u.label}` : 'ALM OFF';
  }

  /** The readout and the echogram, as the set has them now. */
  function paint() {
    if (!snd || root.hidden) return;
    if (snd.rev !== rev) { rev = snd.rev; syncControls(); }
    const S = snd.settings, r = snd.reading();
    const depth = q('#snd-depth');
    const text = r.ok ? inUnit(r.value, S.unit) : WHY[r.why];
    if (depth.textContent !== text) depth.textContent = text;
    depth.dataset.state = r.ok ? 'ok' : 'none';
    // Flashing until acknowledged, then steady while the depth is still short (IEC 62923 BAM).
    if (snd.alarm) root.dataset.alarm = alarmState() === 'ack' ? 'ack' : 'unack';
    else delete root.dataset.alarm;
    const range = snd.range();
    const rangeText = `${Math.round(range * SOUNDER_UNITS[S.unit].per)} ${SOUNDER_UNITS[S.unit].label}${S.range === 'auto' ? ' A' : ''}`;
    const rEl = q('#snd-range');
    if (rEl.textContent !== rangeText) rEl.textContent = rangeText;
    // The echogram only when something on it changed: a new column, the settings, the scale, the dimmer or the size.
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const key = `${snd.columns.length}:${snd.columns.at(-1)?.t ?? -1}:${snd.rev}:${range}:${dim}:${W}x${H}:${window.devicePixelRatio}`;
    if (key !== drawn) { drawn = key; drawGram(range); }
  }

  function drawGram(range) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth || 336, H = canvas.clientHeight || 200;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const P = PALETTES[dim], S = snd.settings, u = SOUNDER_UNITS[S.unit];
    ctx.fillStyle = P.bg;
    ctx.fillRect(0, 0, W, H);
    const top = 4, bottom = H - 2, yOf = (d) => top + (d / range) * (bottom - top);
    // The depth lines, every fifth of the scale in the reference and unit shown.
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const stepM = niceStep((range * u.per) / 5) / u.per;
    for (let v = stepM; v < range + shift() + 1e-6; v += stepM) {
      const y = Math.round(yOf(v - shift())) + 0.5;
      if (y < top + 6 || y > bottom - 2) continue;
      ctx.fillStyle = P.grid; ctx.fillRect(0, y, W, 1);
      ctx.fillStyle = P.label; ctx.fillText(String(Math.round(v * u.per)), 3, y - 6);
    }
    const cols = snd.columns, per = (S.hist * 60) / SOUNDER_GUIDE.columnS;
    const first = Math.max(0, cols.length - per);
    const w = W / per;
    for (let i = first; i < cols.length; i++) {
      const c = cols[i], end = c[S.xdcr];
      const x = W - (cols.length - i) * w, cw = Math.max(1, Math.ceil(w));
      // Five-minute marks along the top.
      if (i > 0 && Math.floor(c.t / 300) !== Math.floor(cols[i - 1].t / 300)) { ctx.fillStyle = P.mark; ctx.fillRect(Math.round(x), 0, 1, H); }
      if (end.d === null) {
        if (i % 3 === 0) { ctx.fillStyle = P.grid; ctx.fillRect(x, top, cw, bottom - top); }
        continue;
      }
      // Aeration under the transducer: a cloud from the top, the deeper the more of it.
      if (end.a > 0.05) {
        const deep = Math.min(bottom - top, end.a * 0.45 * (bottom - top));
        for (let k = 0, n = Math.round(2 + end.a * 10); k < n; k++) {
          const yy = top + hash(i, k) * deep;
          ctx.fillStyle = k % 2 ? P.water[1] : P.water[0];
          ctx.fillRect(x, yy, cw, 2 + hash(i, k + 9) * 5);
        }
      }
      // Gain past the clutter guide: speckle through the water.
      if (S.gain > SOUNDER_GUIDE.clutterGain) {
        const n = Math.round((S.gain - SOUNDER_GUIDE.clutterGain) / 4);
        for (let k = 0; k < n; k++) {
          ctx.fillStyle = P.water[k % 2];
          ctx.fillRect(x, top + hash(i, 20 + k) * (Math.min(yOf(end.d), bottom) - top), cw, 1);
        }
      }
      // A shoal of fish, now and then, at the gain to show it.
      if (c.fish && S.gain >= 30 && end.a < SOUNDER_GUIDE.aerationBlank) {
        const yy = yOf(c.fish.z * end.d);
        if (yy < bottom) { ctx.fillStyle = P.water[0]; ctx.fillRect(x, yy - 2 - hash(i, 40) * 3, cw, 3 + c.fish.s * 4); }
      }
      if (end.a >= SOUNDER_GUIDE.aerationBlank) continue;
      const s = snd.strength(end.d) * (1 - end.a);
      const y = yOf(end.d);
      if (y > bottom) continue;
      if (s < SOUNDER_GUIDE.detect) {
        // Too weak to detect: a faint, broken line.
        if (s > SOUNDER_GUIDE.detect * 0.4 && hash(i, 50) < 0.6) { ctx.fillStyle = P.water[1]; ctx.fillRect(x, y, cw, 2); }
        continue;
      }
      // The bottom: the echo's strongest return at the top, its tail longer in a soft bottom.
      const tail = Math.min(bottom - y, 4 + 12 * Math.min(1.5, s) * (snd.seabed === 'mud' ? 1.4 : snd.seabed === 'rock' ? 0.6 : 1));
      ctx.fillStyle = P.bed[0]; ctx.fillRect(x, y, cw, Math.min(3, tail));
      ctx.fillStyle = P.bed[1]; ctx.fillRect(x, y + 3, cw, Math.max(0, tail * 0.45));
      ctx.fillStyle = P.bed[2]; ctx.globalAlpha = 0.55; ctx.fillRect(x, y + 3 + tail * 0.45, cw, Math.max(0, tail * 0.55)); ctx.globalAlpha = 1;
      // A double echo: bottom to surface to bottom, at twice the depth over a firm bottom at high gain.
      if (s > 1 && snd.seabed !== 'mud') {
        const y2 = yOf(end.d * 2);
        if (y2 < bottom) { ctx.globalAlpha = 0.35; ctx.fillStyle = P.bed[1]; ctx.fillRect(x, y2, cw, 2); ctx.globalAlpha = 1; }
      }
    }
    // The shallow-depth alarm's depth, as a dashed line.
    if (S.alarmOn) {
      const dbt = S.alarmAt - shift();
      if (dbt > 0 && dbt < range) {
        const y = Math.round(yOf(dbt)) + 0.5;
        ctx.strokeStyle = P.alarm; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    ctx.fillStyle = P.label; ctx.textAlign = 'right';
    ctx.fillText(`${S.xdcr.toUpperCase()} ${S.freq} kHz · ${S.ref} ${u.label}`, W - 4, H - 9);
    ctx.textAlign = 'left';
  }

  const shift = () => snd.shown(0);
  /** A round step (1, 2 or 5 × 10ⁿ) near v. */
  const niceStep = (v) => {
    const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
  };

  return {
    /** The set to show (a new run), and the dimmer the light starts it at. */
    setSounder(s, daylight) { snd = s; rev = -1; drawn = ''; setDim(daylight === 'night' ? 'night' : 'day'); },
    paint,
    get dim() { return dim; }
  };
}

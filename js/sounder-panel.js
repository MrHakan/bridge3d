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
  day: {
    bg: '#07111d', grid: 'rgb(124 203 248 / 18%)', label: '#8ab4d4', back: 'rgb(7 17 29 / 76%)', bed: ['#ff4d2e', '#f5a623', '#f5e050'], feather: ['rgb(245 224 80 / 35%)', 'rgb(38 118 176 / 22%)'],
    water: ['#3898d8', '#1b3d63'], speckle: [[27, 74, 115], [47, 125, 184]], fish: ['rgb(56 152 216 / 60%)', 'rgb(245 200 66 / 65%)'], tx: '#e04028', alarm: '#ff5454', mark: 'rgb(82 184 245 / 22%)'
  },
  dusk: {
    bg: '#060c14', grid: 'rgb(124 203 248 / 12%)', label: '#6f97b4', back: 'rgb(6 12 20 / 80%)', bed: ['#c83c24', '#c4841c', '#c4b340'], feather: ['rgb(196 179 64 / 30%)', 'rgb(30 94 140 / 20%)'],
    water: ['#2c78ad', '#16314f'], speckle: [[22, 60, 94], [38, 100, 148]], fish: ['rgb(44 120 173 / 55%)', 'rgb(196 160 52 / 60%)'], tx: '#b33420', alarm: '#d84444', mark: 'rgb(82 184 245 / 16%)'
  },
  night: {
    bg: '#050709', grid: 'rgb(196 90 70 / 14%)', label: '#b0723a', back: 'rgb(5 7 9 / 82%)', bed: ['#7a2216', '#9c5a18', '#8a6a20'], feather: ['rgb(156 90 24 / 28%)', 'rgb(74 42 34 / 22%)'],
    water: ['#4a2a22', '#24140f'], speckle: [[60, 30, 22], [96, 50, 34]], fish: ['rgb(96 50 34 / 60%)', 'rgb(156 90 24 / 65%)'], tx: '#7a2216', alarm: '#c45a46', mark: 'rgb(184 118 56 / 20%)'
  }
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
    const v = raw === '' || !/^[-+]?\d*\.?\d+$/.test(raw) ? NaN : Number(raw);
    // The alarm depth is entered in the unit shown, the offsets in metres (as the ship's particulars give them).
    if (Number.isFinite(v)) onSet(key, key === 'alarmAt' ? v / SOUNDER_UNITS[snd.settings.unit].per : v);
    showInput(inp);   // as the set took it (rounded, or within its bounds)
  });
  // Enter commits a field and hands the keys back to the ship; Escape closes the drawer.
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('input[data-snd-input]')) { ev.preventDefault(); ev.target.blur(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); onClose(); }
  });
  root.addEventListener('focusout', (ev) => { if (ev.target.matches?.('input[data-snd-input]') && snd) showInput(ev.target); });

  function showInput(inp) {
    const key = inp.dataset.sndInput, S = snd.settings;
    inp.value = key === 'alarmAt' ? inUnit(S.alarmAt, S.unit) : S[key].toFixed(2);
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
    q('#snd-alm-unit').textContent = u.label;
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
    const mono = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = P.bg;
    ctx.fillRect(0, 0, W, H);
    const top = 3, bottom = H - 2, yOf = (d) => top + (d / range) * (bottom - top);
    // The depth lines, every fifth of the scale in the reference and unit shown (labelled last, over the trace).
    const stepM = niceStep((range * u.per) / 5) / u.per;
    const lines = [];
    for (let v = stepM; v < range + shift() + 1e-6; v += stepM) {
      const y = Math.round(yOf(v - shift())) + 0.5;
      if (y < top + 6 || y > bottom - 2) continue;
      ctx.fillStyle = P.grid; ctx.fillRect(0, y, W, 1);
      lines.push([y, String(Math.round(v * u.per))]);
    }
    const cols = snd.columns, per = (S.hist * 60) / SOUNDER_GUIDE.columnS;
    const first = Math.max(0, cols.length - per);
    const w = W / per;
    const xOf = (i) => W - (cols.length - i) * w;
    // Five-minute marks behind the trace, dashed, each with its time back from now.
    const now = cols.at(-1)?.t ?? 0;
    const marks = [];
    ctx.strokeStyle = P.mark; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
    for (let i = Math.max(1, first); i < cols.length; i++) {
      if (Math.floor(cols[i].t / 300) === Math.floor(cols[i - 1].t / 300)) continue;
      const x = Math.round(xOf(i)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x, H - 18); ctx.stroke();
      const m = Math.round((now - cols[i].t) / 60);
      if (m > 0) marks.push([x, `-${m} min`]);
    }
    ctx.setLineDash([]);
    // The fish: each shoal an arch, shallowest as the ship passes over it.
    const runs = new Map();
    for (let i = first, start = -1; i <= cols.length; i++) {
      const f = cols[i]?.fish, prev = cols[i - 1]?.fish;
      const same = f && prev && f.z === prev.z;
      if (start >= 0 && !same) { for (let k = start; k < i; k++) runs.set(k, [start, i - 1]); start = -1; }
      if (f && start < 0) start = i;
    }
    // The transmission pulse along the top, where there are soundings.
    const x0 = Math.max(0, xOf(first));
    if (cols.length) {
      ctx.globalAlpha = 0.9; ctx.fillStyle = P.tx; ctx.fillRect(x0, top - 1, W - x0, 2.5); ctx.globalAlpha = 1;
      const taper = 4 + (S.gain / 100) * 6;
      const g = ctx.createLinearGradient(0, top + 1.5, 0, top + 1.5 + taper);
      g.addColorStop(0, P.bed[1]); g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.4; ctx.fillStyle = g; ctx.fillRect(x0, top + 1.5, W - x0, taper); ctx.globalAlpha = 1;
    }
    const speck = (t, a) => {
      const [p, q] = P.speckle;
      return `rgb(${Math.round(p[0] + (q[0] - p[0]) * t)} ${Math.round(p[1] + (q[1] - p[1]) * t)} ${Math.round(p[2] + (q[2] - p[2]) * t)} / ${Math.round(a * 100)}%)`;
    };
    for (let i = first; i < cols.length; i++) {
      const c = cols[i], end = c[S.xdcr];
      const x = xOf(i), cw = Math.max(1, Math.ceil(w));
      if (end.d === null) {
        if (i % 3 === 0) { ctx.fillStyle = P.grid; ctx.fillRect(x, top, cw, bottom - top); }
        continue;
      }
      const yBed = Math.min(yOf(end.d), bottom);
      // Aeration under the transducer: a cloud hanging from the surface, the deeper the more of it.
      if (end.a > 0.05) {
        const deep = Math.min(bottom - top, end.a * 0.45 * (bottom - top));
        for (let k = 0, n = Math.round(2 + end.a * 10); k < n; k++) {
          const h = hash(i, k);
          ctx.fillStyle = speck(hash(i, k + 5), 0.25 + 0.35 * (1 - h));
          ctx.fillRect(x, top + 3 + h * h * deep, cw, 2 + hash(i, k + 9) * 4);
        }
      }
      // Gain past the clutter guide: speckle through the water, thickest near the surface.
      if (S.gain > SOUNDER_GUIDE.clutterGain) {
        const n = Math.round((S.gain - SOUNDER_GUIDE.clutterGain) / 3);
        for (let k = 0; k < n; k++) {
          const h = hash(i, 20 + k);
          ctx.fillStyle = speck(hash(i, 60 + k), 0.22 + 0.38 * hash(i, 90 + k));
          ctx.fillRect(x, top + 3 + h * h * (yBed - top - 3), cw, 1);
        }
      }
      // A shoal of fish, at the gain to show it.
      const run = runs.get(i);
      if (run && S.gain >= 30 && end.a < SOUNDER_GUIDE.aerationBlank) {
        const p = (i - run[0] + 0.5) / (run[1] - run[0] + 1), lift = (3 + c.fish.s * 4) * (1 - (2 * p - 1) ** 2);
        const yy = yOf(c.fish.z * end.d) - lift + (hash(i, 40) - 0.5) * 1.5;
        const h = 3 + c.fish.s * 4;
        if (yy < yBed - 4) {
          ctx.fillStyle = P.fish[0]; ctx.fillRect(x, yy - h / 2, cw, h);
          ctx.fillStyle = P.fish[1]; ctx.fillRect(x, yy - h / 4, cw, h / 2);
        }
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
      // The bottom: the strongest return at the top, a tail longer in a soft bottom, feathered below.
      const tail = Math.min(bottom - y, 4 + 12 * Math.min(1.5, s) * (snd.seabed === 'mud' ? 1.4 : snd.seabed === 'rock' ? 0.6 : 1));
      ctx.fillStyle = P.bed[0]; ctx.fillRect(x, y, cw, Math.min(3, tail));
      ctx.fillStyle = P.bed[1]; ctx.fillRect(x, y + 3, cw, Math.max(0, tail * 0.45));
      ctx.fillStyle = P.bed[2]; ctx.globalAlpha = 0.55; ctx.fillRect(x, y + 3 + tail * 0.45, cw, Math.max(0, tail * 0.55)); ctx.globalAlpha = 1;
      const yf = y + 3 + tail, f1 = 2 + hash(i, 70) * 3, f2 = 1 + hash(i, 71) * 3;
      if (yf < bottom) {
        ctx.fillStyle = P.feather[0]; ctx.fillRect(x, yf, cw, Math.min(f1, bottom - yf));
        ctx.fillStyle = P.feather[1]; ctx.fillRect(x, yf + f1, cw, Math.max(0, Math.min(f2, bottom - yf - f1)));
      }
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
    // The depth labels at the right edge, by the newest soundings, on a backing.
    const tag = (text, xr, y, font) => {
      ctx.font = font; ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = P.back; ctx.fillRect(xr - tw - 8, y - 7, tw + 8, 14);
      ctx.fillStyle = P.label; ctx.textAlign = 'right'; ctx.fillText(text, xr - 4, y); ctx.textAlign = 'left';
    };
    // (none so near the top or the bottom that they would clash with the times or the legend)
    for (const [y, text] of lines) if (y >= 24 && y <= H - 24) tag(text, W - 5, y, `10px ${mono}`);
    ctx.font = `9px ${mono}`; ctx.textBaseline = 'top'; ctx.globalAlpha = 0.7;
    for (const [x, text] of marks) {
      const tw = ctx.measureText(text).width;
      if (x + 3 + tw > W - 4) continue;
      ctx.fillStyle = P.back; ctx.fillRect(x + 1, 11, tw + 4, 11);
      ctx.fillStyle = P.label; ctx.fillText(text, x + 3, 12);
    }
    ctx.globalAlpha = 1;
    tag(`${S.xdcr.toUpperCase()} ${S.freq} kHz · ${S.ref} ${u.label}`, W - 1, H - 9, `9px ${mono}`);
  }

  const shift = () => snd.shown(0);
  /** A round step (1, 2 or 5 × 10ⁿ) near v. */
  const niceStep = (v) => {
    const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
  };

  return {
    /** The set to show (a new run), and the dimmer the light starts it at. */
    setSounder(s, daylight) { snd = s; rev = -1; drawn = ''; setDim(DIMS.includes(daylight) ? daylight : 'day'); },
    paint,
    get dim() { return dim; }
  };
}

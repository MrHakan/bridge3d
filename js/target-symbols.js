/* ==========================================================================
   Bridge 3D — Target symbols (canvas 2D, no DOM)
   --------------------------------------------------------------------------
   The radar and the ECDIS draw AIS targets and tracked radar targets with
   the same symbols, after IEC 62288 (SN/Circ.243):
     AIS net buoy   AtoN diamond with a centre dot, no vector
     AIS-SART       a circle with a cross inside, in the danger colour, no vector
     AIS sleeping   small triangle on heading (COG when HDG is missing)
     AIS activated  triangle, heading line with a turn flag, dashed COG/SOG vector
     TT acquiring   broken circle; acquired automatically: bold, red, flashing until acknowledged
     TT tracked     circle, dashed vector, past positions
     dangerous      red and bold, flashing until the alert is acknowledged
     lost           the symbol crossed through, no vector
     selected       corner brackets
   An AIS target associated with a TT is drawn once, as the AIS symbol.
   ========================================================================== */

const RAD = Math.PI / 180;
const KN = 0.514444;
const EMPTY_DASH = [];

let cachedDpr = 0;
let dashNormal = [5.5, 3.5];
let dashDanger = [6, 4];
let labelFont = '600 10px ui-monospace, Menlo, Consolas, monospace';

function syncDpr(dpr) {
  if (dpr === cachedDpr) return;
  cachedDpr = dpr;
  dashNormal = [5.5 * dpr, 3.5 * dpr];
  dashDanger = [6 * dpr, 4 * dpr];
  labelFont = `600 ${Math.round(10 * dpr)}px ui-monospace, Menlo, Consolas, monospace`;
}

/**
 * Draws one target.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} t a target from the AIS list or the tracker
 * @param {{toScreen:(e:number,n:number)=>[number,number], up:number, pxPerM:number, vectorMin:number,
 *          dpr?:number, colours:{normal:string, danger:string, lost?:string}, relative?:boolean,
 *          ownV?:[number,number], selected?:boolean, blink?:boolean, past?:boolean, label?:boolean,
 *          trialDelayS?:number, presentV?:[number,number]}} o
 *   On a delayed trial (`trialDelayS`), relative vectors bend: own ship's present velocity
 *   (`presentV`) until the manoeuvre, then the trial velocity (`ownV`).
 */
export function drawTargetSymbol(ctx, t, o) {
  const dpr = o.dpr ?? 1;
  const pt = o.toScreen(t.e, t.n);
  const x = pt[0], y = pt[1];
  const danger = !!t.dangerous;
  const lost = t.state === 'lost';
  // Announced (acquired automatically, not yet acknowledged), whatever the filter's age.
  const autoNew = !!t.announce;
  // Dangerous, lost and automatically acquired targets flash (half the time hidden) until acknowledged.
  if (o.blink && (danger || lost || autoNew)) return pt;
  syncDpr(dpr);
  const colour = danger || autoNew ? o.colours.danger : lost ? (o.colours.lost ?? o.colours.normal) : o.colours.normal;
  const up = o.up;
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  let ve = t.ve, vn = t.vn;
  if (o.relative && o.ownV) { ve -= o.ownV[0]; vn -= o.ownV[1]; }
  const vecLen = Math.hypot(ve, vn) * 60 * o.vectorMin * o.pxPerM;

  let half;
  if (t.sart) {
    // An AIS-SART (SN.1/Circ.243/Rev.2): a circle with a cross in it, red; no heading, no vector.
    // Lost: crossed through again, beyond the circle.
    const r = 7 * dpr;
    half = r;
    ctx.strokeStyle = ctx.fillStyle = o.colours.danger;
    ctx.lineWidth = 1.8 * dpr;
    if (lost) ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    cross(ctx, x, y, r * 0.7071, 1.5 * dpr);
    if (lost) { ctx.globalAlpha = 1; cross(ctx, x, y, r * 1.45, 1.6 * dpr); }
    if (o.selected) {
      ctx.font = labelFont;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('SART', x + 14 * dpr, y);
    }
  } else if (t.netBuoy) {
    // A net marker reports a position, not a ship's heading or motion.
    half = 5 * dpr;
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    ctx.moveTo(x, y - half);
    ctx.lineTo(x + half, y);
    ctx.lineTo(x, y + half);
    ctx.lineTo(x - half, y);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 1.15 * dpr, 0, Math.PI * 2);
    ctx.fill();
    if (lost) cross(ctx, x, y, 7 * dpr, 1.6 * dpr);
    if (o.selected) {
      ctx.font = labelFont;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('NET', x + 14 * dpr, y);
    }
  } else if (t.kind === 'ais') {
    const sleeping = t.state === 'sleeping';
    const compact = sleeping && !danger && t.compact;
    if (compact) ctx.globalAlpha = 0.55;
    const h = (compact ? 6.5 : sleeping ? 11.5 : danger ? 18 : 16.5) * dpr;
    const b = (compact ? 4 : sleeping ? 6.8 : danger ? 10.4 : 9.5) * dpr;
    half = h / 2;
    const a = ((t.hdg ?? t.cog) - up) * RAD;
    const s = Math.sin(a), c = Math.cos(a);
    // Acute isosceles triangle with the reported position at half its height (SN.1/Circ.243/Rev.2, table 3).
    const fwApex = half, fwBase = -half, hb = b * 0.5;
    const ax = x + s * fwApex, ay = y - c * fwApex;
    const bx = x + s * fwBase + c * hb, by = y - c * fwBase + s * hb;
    const cx = x + s * fwBase - c * hb, cy = y - c * fwBase - s * hb;
    if (!sleeping && !lost) {
      // On a delayed trial the bent vector is drawn even when the trial leg itself is short.
      if (!trialBend(ctx, x, y, t, o, ve, vn, dpr, danger) && vecLen >= 2 * dpr) {
        const va = Math.atan2(ve, vn) - up * RAD;
        strokeVector(ctx, x, y, Math.sin(va), -Math.cos(va), vecLen, dpr, true, danger);
      }
      // Heading line from the apex with a sharp 90° turn flag when turning.
      if (t.hdg !== null) {
        const hdgLen = 1.9 * h;
        const tipX = ax + s * hdgLen, tipY = ay - c * hdgLen;
        ctx.lineWidth = (danger ? 1.65 : 1.05) * dpr;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'miter';
        ctx.miterLimit = 4;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(tipX, tipY);
        if (t.rot !== null && Math.abs(t.rot) >= 5) {
          const side = Math.sign(t.rot) * 0.44 * h;
          ctx.lineTo(tipX + c * side, tipY + s * side);
        }
        ctx.stroke();
      }
    }
    ctx.lineWidth = (danger ? 2.6 : sleeping ? 1.2 : 1.5) * dpr;
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 3.8;
    if (lost) ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.stroke();
    if (lost) {
      ctx.globalAlpha = 1;
      cross(ctx, x, y, h * 0.72, (danger ? 2.4 : 1.6) * dpr);
    }
  } else {
    const r = (danger ? 7.2 : 6.5) * dpr;
    half = r;
    const hist = t.history;
    if (o.past !== false && hist && hist.length) {
      const n = hist.length;
      for (let i = 0; i < n; i++) {
        const p = hist[i];
        const hp = o.toScreen(p.e, p.n);
        const frac = (i + 1) / n;
        ctx.globalAlpha = 0.32 + 0.58 * frac;
        ctx.beginPath();
        ctx.arc(hp[0], hp[1], (1.05 + 0.55 * frac) * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    let hasVec = false, vsx = 0, vsy = 0;
    if (t.state === 'acquiring') {
      // Broken circle: four crisp arcs with square ends (bold when acquired automatically).
      ctx.lineWidth = (autoNew ? 2.4 : 1.45) * dpr;
      ctx.lineCap = 'butt';
      const gap = 0.28;
      for (let q = 0; q < 4; q++) {
        ctx.beginPath();
        ctx.arc(x, y, r, q * (Math.PI / 2) + gap, (q + 1) * (Math.PI / 2) - gap);
        ctx.stroke();
      }
    } else {
      if (t.state === 'tracking') {
        if (vecLen >= 2 * dpr) {
          const va = Math.atan2(ve, vn) - up * RAD;
          vsx = Math.sin(va);
          vsy = -Math.cos(va);
          hasVec = true;
        }
        // Dashed, as the AIS vector (SN.1/Circ.243/Rev.2, table 2); bent on a delayed trial.
        if (!trialBend(ctx, x, y, t, o, ve, vn, dpr, danger) && hasVec) strokeVector(ctx, x, y, vsx, vsy, vecLen, dpr, true, danger);
      }
      ctx.lineWidth = (danger ? 2.6 : 1.5) * dpr;
      ctx.lineCap = 'round';
      if (lost) ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (lost) {
        ctx.globalAlpha = 1;
        cross(ctx, x, y, r * 1.42, (danger ? 2.4 : 1.6) * dpr);
      }
    }
    if (o.label !== false) {
      // Place TT number abeam of the vector (and history trail), or clear of the lost X / brackets.
      let nx = lost ? 1 : 0.7071, ny = lost ? 0 : -0.7071;
      if (hasVec) {
        nx = -vsy;
        ny = vsx;
        if (nx < -0.25 || (Math.abs(nx) <= 0.25 && ny > 0)) { nx = -nx; ny = -ny; }
      }
      const selS = half + 5.5 * dpr;
      const dist = o.selected
        ? selS / Math.max(Math.abs(nx), Math.abs(ny)) + 2.5 * dpr
        : r + (danger ? 4.2 : 3.2) * dpr;
      ctx.font = labelFont;
      ctx.textAlign = nx > 0.3 ? 'left' : nx < -0.3 ? 'right' : 'center';
      ctx.textBaseline = ny > 0.3 ? 'top' : ny < -0.3 ? 'bottom' : 'middle';
      ctx.fillText(String(t.number), x + nx * dist, y + ny * dist);
    }
  }
  if (o.selected) brackets(ctx, x, y, half + 5.5 * dpr, dpr);
  ctx.restore();
  return pt;
}

/**
 * A relative vector on a delayed trial: the present relative motion until the manoeuvre, then
 * the trial's, as targets.js trialApproach works out the CPA. False when there is no bend to draw.
 */
function trialBend(ctx, x, y, t, o, ve, vn, dpr, danger) {
  const T = o.vectorMin * 60;
  if (!o.relative || !o.presentV || !(o.trialDelayS > 0)) return false;
  const td = Math.min(o.trialDelayS, T);
  const upR = o.up * RAD, c = Math.cos(upR), s = Math.sin(upR), k = o.pxPerM;
  const e1 = (t.ve - o.presentV[0]) * td, n1 = (t.vn - o.presentV[1]) * td;
  const e2 = e1 + ve * (T - td), n2 = n1 + vn * (T - td);
  ctx.lineWidth = (danger ? 1.85 : 1.15) * dpr;
  ctx.lineCap = 'butt';
  ctx.setLineDash(danger ? dashDanger : dashNormal);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + (e1 * c - n1 * s) * k, y - (e1 * s + n1 * c) * k);
  ctx.lineTo(x + (e2 * c - n2 * s) * k, y - (e2 * s + n2 * c) * k);
  ctx.stroke();
  ctx.setLineDash(EMPTY_DASH);
  return true;
}

function strokeVector(ctx, x, y, vx, vy, len, dpr, dashed, danger) {
  ctx.lineWidth = (danger ? 1.85 : 1.15) * dpr;
  if (dashed) {
    ctx.lineCap = 'butt';
    ctx.setLineDash(danger ? dashDanger : dashNormal);
  } else {
    ctx.lineCap = 'round';
    ctx.setLineDash(EMPTY_DASH);
  }
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + vx * len, y + vy * len);
  ctx.stroke();
  if (dashed) ctx.setLineDash(EMPTY_DASH);
}

function cross(ctx, x, y, s, lw) {
  ctx.lineWidth = lw;
  ctx.lineCap = 'butt';
  ctx.setLineDash(EMPTY_DASH);
  ctx.beginPath();
  ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s);
  ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s);
  ctx.stroke();
}

function brackets(ctx, x, y, s, dpr) {
  const k = Math.max(4 * dpr, s * 0.34);
  ctx.lineWidth = 1.4 * dpr;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;
  ctx.setLineDash(EMPTY_DASH);
  ctx.beginPath();
  ctx.moveTo(x - s, y - s + k); ctx.lineTo(x - s, y - s); ctx.lineTo(x - s + k, y - s);
  ctx.moveTo(x + s - k, y - s); ctx.lineTo(x + s, y - s); ctx.lineTo(x + s, y - s + k);
  ctx.moveTo(x + s, y + s - k); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s - k, y + s);
  ctx.moveTo(x - s + k, y + s); ctx.lineTo(x - s, y + s); ctx.lineTo(x - s, y + s - k);
  ctx.stroke();
}

/** The target nearest a screen point within `maxPx`, or null. */
export function pickTarget(targets, toScreen, x, y, maxPx) {
  let best = null, bd = maxPx;
  for (const t of targets) {
    const [tx, ty] = toScreen(t.e, t.n);
    const d = Math.hypot(tx - x, ty - y);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

const pad3 = (v) => String(Math.round(((v % 360) + 360) % 360) % 360).padStart(3, '0');
const nm = (m) => `${(m / 1852).toFixed(2)} NM`;
const mins = (s) => `${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s)) % 60).padStart(2, '0')}`;

/** The target's state as the target data shows it. */
export function targetState(t) {
  if (t.dangerous) return 'DANGEROUS';
  return { sleeping: 'SLEEPING', activated: 'ACTIVATED', acquiring: 'ACQUIRING', tracking: 'TRACKING', lost: 'LOST' }[t.state] ?? t.state.toUpperCase();
}

/**
 * The target data readout: label/value pairs for one target, as a radar or
 * ECDIS target data window lists them.
 */
export function targetData(t) {
  if (!t) return [];
  const rows = [];
  if (t.kind === 'ais') {
    rows.push(['NAME', t.static.name || '—'], ['MMSI', String(t.mmsi)], ['CALL', t.static.callsign || '—'],
      ['AIS', `${t.sart ? 'AIS-SART' : `Class ${t.static.cls}`}${t.tt ? ` · TT ${t.tt}` : ''} · ${Math.round(t.age)} s`]);
    if (t.sart) rows.push(['TYPE', 'AIS-SART: survivors, SART ACTIVE']);
    if (t.netBuoy) rows.push(['TYPE', 'AIS net buoy (from its particulars)']);
  } else rows.push(['TT', `No. ${t.number}`]);
  rows.push(['BRG', `${pad3(t.bearing)}°T`], ['RNG', nm(t.range)]);
  if (t.kind === 'tt' && t.state === 'acquiring') {
    rows.push(['COG', '***'], ['SOG', '***'], ['CPA', '***'], ['TCPA', '***']);
  } else if (t.state === 'lost') {
    // Last known motion; no CPA or TCPA from a target that is no longer seen.
    rows.push(['COG', `${t.cog.toFixed(1).padStart(5, '0')}°`], ['SOG', `${t.sog.toFixed(1)} kn`], ['CPA', 'LOST'], ['TCPA', 'LOST']);
  } else {
    rows.push(['COG', `${t.cog.toFixed(1).padStart(5, '0')}°`], ['SOG', `${t.sog.toFixed(1)} kn`]);
    rows.push(['CPA', nm(t.cpa)], ['TCPA', t.tcpa >= 0 ? mins(t.tcpa) : `−${mins(t.tcpa)}`]);
    rows.push(['BCR', t.bcr === null ? '—' : nm(t.bcr)], ['BCT', t.bct === null ? '—' : mins(t.bct)]);
  }
  if (t.kind === 'ais') {
    rows.push(['HDG', t.hdg === null ? '***' : `${pad3(t.hdg)}°`], ['ROT', t.rot === null ? '***' : `${t.rot >= 0 ? '+' : '−'}${Math.abs(t.rot)}°/min`]);
    if (t.report.navText) rows.push(['NAV', t.report.navText]);
    if (!t.sart) rows.push(['SIZE', `${t.static.length} × ${t.static.beam} m`]);
    if (t.static.draught !== null) rows.push(['DRAUGHT', `${t.static.draught.toFixed(1)} m`]);
  }
  rows.push(['STATE', targetState(t)]);
  return rows;
}

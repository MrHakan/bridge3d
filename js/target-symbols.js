/* ==========================================================================
   Bridge 3D — Target symbols (canvas 2D, no DOM)
   --------------------------------------------------------------------------
   The radar and the ECDIS draw AIS targets and tracked radar targets with
   the same symbols, after IEC 62288 (SN/Circ.243):
     AIS sleeping   small triangle on heading (COG when HDG is missing)
     AIS activated  triangle, heading line with a turn flag, dashed COG/SOG vector
     TT acquiring   broken circle
     TT tracked     circle, solid vector, past positions
     dangerous      red and bold, flashing until the alert is acknowledged
     lost           the symbol crossed through, no vector
     selected       corner brackets
   An AIS target associated with a TT is drawn once, as the AIS symbol.
   ========================================================================== */

const RAD = Math.PI / 180;
const KN = 0.514444;

/**
 * Draws one target.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} t a target from the AIS list or the tracker
 * @param {{toScreen:(e:number,n:number)=>[number,number], up:number, pxPerM:number, vectorMin:number,
 *          dpr?:number, colours:{normal:string, danger:string, lost?:string}, relative?:boolean,
 *          ownV?:[number,number], selected?:boolean, blink?:boolean, past?:boolean, label?:boolean}} o
 */
export function drawTargetSymbol(ctx, t, o) {
  const dpr = o.dpr ?? 1;
  const [x, y] = o.toScreen(t.e, t.n);
  const danger = t.dangerous;
  // Dangerous and lost targets flash (half the time hidden) until acknowledged.
  if (o.blink && (danger || t.state === 'lost')) return [x, y];
  const colour = danger ? o.colours.danger : t.state === 'lost' ? (o.colours.lost ?? o.colours.normal) : o.colours.normal;
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = (danger ? 2 : 1.25) * dpr;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Screen angle of a true direction.
  const dir = (deg) => (deg - o.up) * RAD;
  const vector = (dashed) => {
    let ve = t.ve, vn = t.vn;
    if (o.relative && o.ownV) { ve -= o.ownV[0]; vn -= o.ownV[1]; }
    const len = Math.hypot(ve, vn) * 60 * o.vectorMin * o.pxPerM;
    if (len < 2 * dpr) return;
    const a = dir(Math.atan2(ve, vn) / RAD);
    if (dashed) ctx.setLineDash([5 * dpr, 3.5 * dpr]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(a) * len, y - Math.cos(a) * len); ctx.stroke();
    ctx.setLineDash([]);
  };
  let half;
  if (t.kind === 'ais') {
    const sleeping = t.state === 'sleeping';
    const h = (sleeping ? 11 : 15) * dpr, b = (sleeping ? 7.5 : 10) * dpr;
    half = h * 0.62;
    const a = dir(t.hdg ?? t.cog);
    const s = Math.sin(a), c = Math.cos(a);
    // Apex ahead of the position by two thirds of the height, base behind by one third.
    const pt = (fw, rt) => [x + s * fw + c * rt, y - c * fw + s * rt];
    const tri = [pt((2 * h) / 3, 0), pt(-h / 3, b / 2), pt(-h / 3, -b / 2)];
    if (!sleeping && t.state !== 'lost') {
      vector(true);
      // Heading line from the apex, twice the symbol's height, with a flag towards the turn.
      if (t.hdg !== null) {
        const tip = pt((2 * h) / 3 + 2 * h, 0);
        ctx.beginPath(); ctx.moveTo(...tri[0]); ctx.lineTo(...tip); ctx.stroke();
        if (t.rot !== null && Math.abs(t.rot) >= 5) {
          const side = Math.sign(t.rot) * 0.45 * h;
          ctx.beginPath(); ctx.moveTo(...tip); ctx.lineTo(tip[0] + c * side, tip[1] + s * side); ctx.stroke();
        }
      }
    }
    ctx.beginPath(); ctx.moveTo(...tri[0]); ctx.lineTo(...tri[1]); ctx.lineTo(...tri[2]); ctx.closePath(); ctx.stroke();
    if (t.state === 'lost') cross(ctx, x, y, h * 0.75);
  } else {
    const r = 6.5 * dpr;
    half = r;
    if (o.past !== false && t.history) {
      for (const p of t.history) {
        const [px, py] = o.toScreen(p.e, p.n);
        ctx.beginPath(); ctx.arc(px, py, 1.3 * dpr, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (t.state === 'acquiring') {
      // Broken circle: four arcs.
      for (let q = 0; q < 4; q++) { ctx.beginPath(); ctx.arc(x, y, r, (q * Math.PI) / 2 + 0.25, ((q + 1) * Math.PI) / 2 - 0.25); ctx.stroke(); }
    } else {
      if (t.state === 'tracking') vector(false);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      if (t.state === 'lost') cross(ctx, x, y, r * 1.35);
    }
    if (o.label !== false) {
      ctx.font = `${Math.round(10 * dpr)}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(t.number), x + r + 2 * dpr, y - r);
    }
  }
  if (o.selected) brackets(ctx, x, y, half + 5 * dpr, dpr);
  ctx.restore();
  return [x, y];
}

function cross(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s);
  ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s);
  ctx.stroke();
}

function brackets(ctx, x, y, s, dpr) {
  const k = s * 0.45;
  ctx.lineWidth = 1.25 * dpr;
  ctx.setLineDash([]);
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + sx * s, y + sy * (s - k)); ctx.lineTo(x + sx * s, y + sy * s); ctx.lineTo(x + sx * (s - k), y + sy * s);
  }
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
      ['AIS', `Class ${t.static.cls}${t.tt ? ` · TT ${t.tt}` : ''} · ${Math.round(t.age)} s`]);
  } else rows.push(['TT', `No. ${t.number}`]);
  rows.push(['BRG', `${pad3(t.bearing)}°T`], ['RNG', nm(t.range)]);
  if (t.kind === 'tt' && t.state === 'acquiring') {
    rows.push(['COG', '***'], ['SOG', '***'], ['CPA', '***'], ['TCPA', '***']);
  } else {
    rows.push(['COG', `${t.cog.toFixed(1).padStart(5, '0')}°`], ['SOG', `${t.sog.toFixed(1)} kn`]);
    rows.push(['CPA', nm(t.cpa)], ['TCPA', t.tcpa >= 0 ? mins(t.tcpa) : `−${mins(t.tcpa)}`]);
    rows.push(['BCR', t.bcr === null ? '—' : nm(t.bcr)], ['BCT', t.bct === null ? '—' : mins(t.bct)]);
  }
  if (t.kind === 'ais') {
    rows.push(['HDG', t.hdg === null ? '***' : `${pad3(t.hdg)}°`], ['ROT', t.rot === null ? '***' : `${t.rot >= 0 ? '+' : '−'}${Math.abs(t.rot)}°/min`]);
    if (t.report.navText) rows.push(['NAV', t.report.navText]);
    rows.push(['SIZE', `${t.static.length} × ${t.static.beam} m`]);
    if (t.static.draught !== null) rows.push(['DRAUGHT', `${t.static.draught.toFixed(1)} m`]);
  }
  rows.push(['STATE', targetState(t)]);
  return rows;
}

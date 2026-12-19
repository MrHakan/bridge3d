// Heavy weather. The dial and the dot move at the conning display's cadence. Redraw the
// shaded paper only for a change of sea, signs of dangerous behaviour or night colours.
import { dangerZones, encounterPeriod, SYNC, HALF, SURF, ATTACK, HOLD } from './heavy-weather.js';

const RAD = Math.PI / 180, X = 160, Y = 126, R = 106;
const bearing = a => `${String((Math.round(a) % 360 + 360) % 360).padStart(3, '0')}°`;
const period = t => Number.isFinite(t) ? t.toFixed(1) : '∞';
const names = ['1:1 roll', 'Half period', 'Surf-riding', 'High waves'];
const risks = bits => names.filter((_, i) => bits & (1 << i)).join(' + ') || 'Outside shading';

function advice(h) {
  if (h.zones & SURF) return 'Risk of broaching. Reduce speed or take her out of the following sea.';
  if (h.zones & ATTACK) return 'High seas in succession. Reduce speed or alter course.';
  if (h.zones & HALF) return 'Parametric roll: two crests in one roll. Change course or speed.';
  if (h.zones & SYNC) return 'One crest per roll. Alter course or speed to break the rhythm.';
  if (h.clear) return `Outside the zones for ${HOLD} s. Check how she rides, then debrief.`;
  if (h.drill && h.action) return `Steady outside the zones: ${Math.floor(h.outside)} / ${HOLD} s.`;
  return 'Keep watch on the roll, the bow and the propeller.';
}

function circle(c, x, y, r) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
}
function line(c, x, y, u, v) {
  c.beginPath(); c.moveTo(x, y); c.lineTo(u, v); c.stroke();
}

// North up, radius in knots. Figures 2 and 3 rotated to the sea's true bearing;
// the other two bands are the period comparisons of §4.2.3. Stripe overlaps.
function paper(c, h, scale, ink) {
  c.setTransform(2, 0, 0, 2, 2 * X, 2 * Y);
  c.fillStyle = ink.well; c.fillRect(-X, -Y, X * 2, Y * 2);
  c.globalAlpha = 0.58;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const r = Math.sqrt(x * x + y * y);
    if (r > R) continue;
    const bits = dangerZones(h, r / scale, h.from - Math.atan2(x, -y) / RAD);
    if (!bits) continue;
    const bit = (bits & (bits - 1)) && ((x + y) & 4) ? 31 - Math.clz32(bits) : Math.log2(bits & -bits);
    c.fillStyle = ink.zones[bit]; c.fillRect(x, y, 1, 1);
  }
  c.globalAlpha = 1;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '11px monospace';
  c.lineWidth = 0.75; c.strokeStyle = ink.grid;
  for (let a = 0; a < 360; a += 30) {
    const dx = Math.sin(a * RAD), dy = -Math.cos(a * RAD);
    line(c, 0, 0, R * dx, R * dy);
    c.fillStyle = a % 90 ? ink.muted : ink.on;
    c.fillText(bearing(a), (R + 21) * dx, (R + 11) * dy);
  }
  for (let i = 1; i <= 3; i++) {
    const r = i * R / 3;
    circle(c, 0, 0, r); c.stroke();
    c.fillStyle = ink.text; c.fillText(`${Math.round(r / scale)}`, r - 7, -7);
  }
  c.textAlign = 'left'; c.fillStyle = ink.muted; c.fillText('°T / kn', -X + 9, -Y + 13);
  c.save(); c.rotate(h.from * RAD); c.strokeStyle = ink.text; c.lineWidth = 2;
  line(c, 0, -R - 4, 0, -R + 14);
  line(c, -5, -R + 8, 0, -R + 14); line(c, 5, -R + 8, 0, -R + 14);
  c.restore();
}

function dial(c, degrees, ink) {
  c.setTransform(2, 0, 0, 2, 154, 117); c.clearRect(-77, -59, 154, 66);
  c.textAlign = 'center'; c.font = '10px monospace'; c.fillStyle = ink.muted;
  c.fillText('P', -66, -5); c.fillText('S', 66, -5);
  for (let a = -30; a <= 30; a += 5) {
    const x = Math.sin(2 * a * RAD), y = -Math.cos(2 * a * RAD);
    c.strokeStyle = a % 10 ? ink.grid : ink.muted;
    line(c, 40 * x, 40 * y, (a % 10 ? 36 : 32) * x, (a % 10 ? 36 : 32) * y);
    if (!(a % 10)) c.fillText(String(Math.abs(a)), x * 54, y * 49);
  }
  c.save(); c.rotate(Math.max(-60, Math.min(60, 2 * degrees)) * RAD);
  c.strokeStyle = ink.on; c.lineWidth = 2.5; line(c, 0, 0, 0, -40);
  circle(c, 0, 0, 4); c.fillStyle = ink.on; c.fill(); c.restore();
}

export function createHeavyPanel() {
  const el = id => document.getElementById(id);
  const panel = el('heavyweather'), body = el('hw-body'), fold = el('hw-fold'), open = el('ro-roll');
  const plot = el('hw-polar'), c = plot.getContext('2d'), level = el('hw-level').getContext('2d');
  const chart = document.createElement('canvas');
  chart.width = plot.width; chart.height = plot.height;
  let rev, signs, theme, ink, scale, drill, trial = false, hd, kn, from = 0, tw, tr;
  function show(on, folded = false) {
    panel.hidden = !on; body.hidden = folded;
    open.setAttribute('aria-expanded', String(on && !folded));
    fold.setAttribute('aria-expanded', String(!folded));
    fold.textContent = folded ? 'Open' : drill ? 'Fold' : 'Close';
  }
  const toggle = () => show(panel.hidden || body.hidden || drill, drill && !panel.hidden && !body.hidden);
  fold.addEventListener('click', toggle);
  open.addEventListener('click', toggle);
  open.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); toggle(); }
  });
  function pick(ev) {
    const x = ev.offsetX * 320 / plot.clientWidth - X, y = ev.offsetY * 252 / plot.clientHeight - Y;
    const r = Math.hypot(x, y);
    trial = r <= R;
    hd = (Math.round(Math.atan2(x, -y) / RAD) + 360) % 360;
    kn = Math.round(10 * r / scale) / 10;
  }
  plot.addEventListener('pointermove', pick);
  plot.addEventListener('pointerdown', pick);
  return {
    start(s) {
      drill = s.heavyweather.drill;
      rev = -1; trial = false; tw = tr = undefined;
      scale = R / Math.max(30, Math.ceil(s.own.spec.maxSpeedKn / 15) * 15);
      show(drill);
    },
    paint(s, set) {
      const h = s.heavyweather, roll = h.m.incline / RAD;
      const angle = `${Math.abs(roll).toFixed(1)}° ${roll < -0.05 ? 'P' : roll > 0.05 ? 'S' : ''}`;
      set('c-roll', angle); set('c-periods', `${period(h.tr)} / ${period(h.te)} s`);
      if (panel.hidden) return;
      set('hw-heel', angle);
      if (body.hidden) return;
      // A wind veering through the run moves the sea's bearing: redraw for a whole degree, not each step.
      const turned = Math.abs(((h.from - from + 540) % 360) - 180) >= 1;
      if ((rev !== h.rev && (turned || tw !== h.tw || tr !== h.tr)) || signs !== h.signs || theme !== document.documentElement.dataset.daylight) {
        rev = h.rev; signs = h.signs; theme = document.documentElement.dataset.daylight;
        from = h.from; tw = h.tw; tr = h.tr;
        const css = getComputedStyle(panel), colour = id => css.getPropertyValue(`--${id}`).trim();
        ink = { well: colour('well'), grid: colour('line-hi'), muted: colour('muted'), text: colour('text'),
          on: colour('on'), zones: ['warning', 'caution', 'alarm', 'muted'].map(colour) };
        paper(chart.getContext('2d'), h, scale, ink);
      }
      dial(level, roll, ink);
      c.setTransform(2, 0, 0, 2, 0, 0); c.drawImage(chart, 0, 0, 320, 252);
      const a = s.own.heading * RAD, r = Math.min(R, h.kn * scale);
      const x = X + r * Math.sin(a), y = Y - r * Math.cos(a);
      c.lineWidth = 2; c.strokeStyle = ink.on; line(c, X, Y, x, y);
      circle(c, x, y, 5); c.fillStyle = ink.on; c.fill(); c.strokeStyle = ink.well; c.stroke();
      if (trial) {
        circle(c, X + kn * scale * Math.sin(hd * RAD), Y - kn * scale * Math.cos(hd * RAD), 5);
        c.strokeStyle = ink.text; c.stroke();
      }
      set('hw-roll', `${period(h.tr)} s`); set('hw-enc', `${period(h.te)} s`);
      set('hw-pitch', `${Math.abs(h.m.pitch / RAD).toFixed(1)}° ${h.m.pitch < 0 ? 'up' : 'down'}`);
      set('hw-sea', `Sea from ${bearing(h.from)} T · Hs ${h.hs.toFixed(1)} m · Wave period ${period(h.tw)} s`);
      set('hw-course', `● ${bearing(s.own.heading)} T  ${h.kn.toFixed(1)} kn · ${risks(h.zones)}`);
      set('hw-trial', trial ? `○ ${bearing(hd)} T  ${kn.toFixed(1)} kn · ${period(encounterPeriod(h.tw, kn, h.from - hd))} s · ${risks(dangerZones(h, kn, h.from - hd))}` : 'Point on the plot to try a course and speed.');
      set('hw-advice', advice(h));
      const event = h.surfing ? 'Surfing' : h.racing ? 'Governor cutting back' : h.impact ? 'Slam' : h.wash ? 'Water on deck' : `Screw racing ${h.races}`;
      set('hw-events', `Green water ${h.green} · Slams ${h.slams} · ${event}`);
    }
  };
}

/** The glass, the wind at relief and the regional warning centre's latest message. */
import { degrees } from './cyclone.js';

const get = (id) => document.getElementById(`tc-${id}`);
function set(id, value) {
  const el = get(id);
  if (el.textContent !== value) el.textContent = value;
}
function show(button, target, open, yes, no) {
  get(target).hidden = !open;
  get(button).setAttribute('aria-expanded', String(open));
  set(button, open ? yes : no);
}

const others = ['heli', 'steer', 'compass', 'trials', 'emsteer', 'handover', 'identify', 'satc', 'navtex', 'mob', 'sar', 'pilot', 'anchor'];
export function syncCyclone(form, changed) {
  const f = form.elements;
  if (f.play.value !== 'solo' && f.area.value === 'ocean') f.area.value = 'med';
  const available = f.play.value === 'solo' && f.area.value === 'ocean';
  form.querySelector('[data-cyclone-only]').hidden = !available;
  if (!available || (others.includes(changed?.name) && changed.value !== 'off')) f.cyclone.value = 'off';
  if (f.cyclone.value !== 'off') for (const name of others) f[name].value = 'off';
}

let shown, lastTrace, plotted;
export function startCyclone(s) {
  const c = s.cyclone;
  document.getElementById('cyclone').hidden = !c;
  shown = lastTrace = plotted = null;
  if (!c) return;
  show('fold', 'body', true, 'Fold', 'Open');
  show('read', 'message', false, 'Close', 'Read');
  get('side').value = get('brg').value = '';
  set('reply', '');
  set('watch', `Wind ${degrees(c.watch.before)} → ${degrees(c.watch.from)} in 3 h · stopped`);
  paintCyclone(s);
}

export function bindCyclone(app, setLayout) {
  get('fold').onclick = () => show('fold', 'body', get('body').hidden, 'Fold', 'Open');
  get('read').onclick = () => {
    const s = app.session;
    if (get('message').hidden && s?.cyclone) {
      const m = s.satc.egc.find((x) => x.id === s.cyclone.warning.id);
      if (m) s.satc.read(m.uid);
    }
    show('read', 'message', get('message').hidden, 'Close', 'Read');
  };
  get('log').onclick = () => {
    const s = app.session, c = s?.cyclone;
    if (!c || s.result) return;
    if (!get('brg').validity.valid || !c.answer(s.time, get('side').value, get('brg').valueAsNumber)) {
      set('reply', 'Name the semicircle and enter a bearing, 000–359°.'); return;
    }
    const note = `Logged: ${c.reply.side === 'path' ? 'in the path' : c.reply.side}, centre ${degrees(c.reply.bearing)}T.`;
    s.record.event(s.time, 'note', note); set('reply', note);
  };
  get('plot').onclick = () => {
    const s = app.session, c = s?.cyclone;
    if (!c || s.result) return;
    c.plot(s.time);
    s.record.event(s.time, 'note', `Warning ${c.chart.nr}: track and 1-2-3 danger area plotted.`);
    app.ecdis.showCyclone();
    setLayout('ecdis');
    paintCyclone(s);
  };
}

function barograph(trace) {
  const high = 1016, low = Math.floor(Math.min(...trace.map((w) => w.pressure)) / 2) * 2;
  set('top', String(high)); set('mid', String((high + low) / 2)); set('base', String(low));
  const path = (key) => trace.map((w, i) => `${i ? 'L' : 'M'}${(34 + 295 * i / (trace.length - 1)).toFixed(1)} ${(9 + 50 * (high - w[key]) / (high - low)).toFixed(1)}`).join('');
  get('mean').setAttribute('d', path('mean'));
  get('trace').setAttribute('d', path('pressure'));
}

export function paintCyclone(s) {
  const c = s.cyclone;
  if (!c || (shown === c.now && plotted === c.chart)) return;
  shown = c.now; plotted = c.chart;
  const { pressure, mean, deficit, from, kn, swell, sky } = shown, w = c.warning;
  set('title', `${c.title} · ${Math.floor(s.time / 3600)} / 30 h`);
  set('glass', `${pressure.toFixed(1)} hPa`);
  set('normal', `– – Normal now ${mean.toFixed(1)} hPa`);
  if (lastTrace !== c.trace.at(-1)) { lastTrace = c.trace.at(-1); barograph(c.trace); }
  get('fall').dataset.low = String(deficit >= 3);
  set('fall', `${deficit.toFixed(1)} hPa below normal · ${deficit >= 5 ? 'Consider avoiding action' : deficit >= 3 ? 'Suspect a storm' : 'First warning at 3 hPa below'}`);
  const threeHoursAgo = c.trace.at(-19).from;
  set('wind', `${degrees(threeHoursAgo)} → ${degrees(from)}T in 3 h · ${kn.toFixed(1)} kn`);
  set('swell', `${degrees(swell.from)}T · ${swell.height.toFixed(1)} m · ${swell.period} s`);
  set('sky', sky);
  set('warning', `SafetyNET ${w.id} · ${w.points[0].label}`);
  set('message', w.text);
  set('radii', `1-2-3 · ${w.points.map((p) => p.radius).join(' / ')} NM`);
  get('status').dataset.new = String(!!plotted && plotted !== w);
  set('status', !plotted ? 'Practice only: largest 34 kt radius + 100 NM per day.' : plotted !== w ? `New warning. Update plot ${plotted.nr}.` : `Warning ${w.nr} plotted · at issue, +24, +48 and +72 h.`);
}

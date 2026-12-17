import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASSIC_WAVES, SEA_WAVES, setSeaWaves, seaSpectrum, spectrumWaves, pmHs, pmPeakPeriod, setHs, seaHeight, SPECTRUM_GUIDE } from '../js/sea-waves.js';
import { SEA_STATES } from '../js/sim.js';

const norm180 = (d) => ((d % 360) + 540) % 360 - 180;

test('sea waves: Pierson–Moskowitz heights and periods against the Beaufort scale (WMO probable heights)', () => {
  // Force 4 (11–16 kn): 1–1.5 m; force 7 (28–33 kn): 4–5.5 m; force 2 (4–6 kn): 0.1–0.3 m.
  assert.ok(pmHs(SEA_STATES.calm.windKn) > 0.1 && pmHs(SEA_STATES.calm.windKn) < 0.3);
  assert.ok(pmHs(SEA_STATES.moderate.windKn) > 1 && pmHs(SEA_STATES.moderate.windKn) < 1.8);
  assert.ok(pmHs(SEA_STATES.rough.windKn) > 4 && pmHs(SEA_STATES.rough.windKn) < 5.5);
  // A fully developed sea in 28 kn: a peak period of about 11 s.
  assert.ok(Math.abs(pmPeakPeriod(28) - 10.8) < 0.3, pmPeakPeriod(28).toFixed(2));
});

test('sea waves: the spectrum keeps the sea\'s height, longest first, its crests coming from the wind\'s side', () => {
  for (const kn of [6, 16, 28]) for (const from of [0, 45, 200]) {
    const sp = seaSpectrum({ windKn: kn, windFrom: from });
    assert.equal(sp.length, 4);
    for (let i = 1; i < 4; i++) assert.ok(sp[i].len < sp[i - 1].len, `${kn} kn: longest first`);
    for (const c of sp) assert.ok(c.len >= SPECTRUM_GUIDE.minLen && 2 * c.amp / c.len <= SPECTRUM_GUIDE.steepMax + 1e-12);
    const hs = 4 * Math.sqrt(sp.reduce((s, c) => s + c.amp * c.amp / 2, 0));
    assert.ok(Math.abs(hs - pmHs(kn)) < 1e-9, `${kn} kn: Hs ${hs.toFixed(2)} against ${pmHs(kn).toFixed(2)}`);
    for (const c of sp) {
      const dir = Math.atan2(c.east, c.north) * 180 / Math.PI;
      assert.ok(Math.abs(norm180(dir - from)) <= 35, `${kn} kn from ${from}: a band from ${dir.toFixed(0)}°`);
    }
  }
  // In the water's axes (x west, z north) the crests come from where d points: a north wind's d is +z.
  const [dx, dz] = spectrumWaves(seaSpectrum({ windKn: 16, windFrom: 0 }), 1)[0];
  assert.ok(Math.abs(dx) < 1e-9 && dz > 0.99);
  // An east wind: d points east, which is −x.
  assert.ok(spectrumWaves(seaSpectrum({ windKn: 16, windFrom: 90 }), 1)[0][0] < -0.99);
});

test('sea waves: the live set changes in place; the water, her motion and the floats read the same one', async () => {
  const first = SEA_WAVES[0];
  try {
    const chop = SEA_STATES.rough.chop;
    setSeaWaves(spectrumWaves(seaSpectrum({ windKn: 28, windFrom: 30 }), chop));
    assert.equal(SEA_WAVES[0], first, 'the same objects');
    assert.ok(Math.abs(setHs(SEA_WAVES, chop) - pmHs(28)) < 1e-9);
    const sk = await import('../js/seakeeping.js');
    assert.equal(sk.SEA_WAVES, SEA_WAVES);
    // The height at a point is the sum of the components, at the sea's chop.
    const w = SEA_WAVES, x = 30, z = -40, t = 7;
    let h = 0;
    for (const c of w) h += c.amp * chop * Math.sin(c.k * (c.dx * x + c.dz * z) + t * c.w);
    assert.ok(Math.abs(seaHeight(x, z, t, chop) - h) < 1e-9);
  } finally {
    setSeaWaves(CLASSIC_WAVES);
  }
  assert.equal(SEA_WAVES[0].len, 118);
  assert.ok(Math.abs(SEA_WAVES[0].amp - 0.62) < 1e-12);
});

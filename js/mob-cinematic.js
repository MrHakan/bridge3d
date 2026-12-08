/* ==========================================================================
   Man overboard recovery cinematic: plays for ~9.5 s after a successful MOB
   recovery before the debrief opens.
     · Shot 1 (0–4.5 s): slow orbit along own ship's side as the rescue boat
       is hoisted from the water on its falls.
     · Shot 2 (4.5–9.5 s): closer shot of the boat arriving at the embarkation
       deck with the rescued person aboard, followed by the title card
       ("PERSON RECOVERED", "Time in the water mm:ss", turn label).
     · prefers-reduced-motion: reduce → one still shot with the title card
       for 3 s, no camera motion.
     · Skip button or Esc ends the cinematic immediately. Silent (no audio).
   Zero per-frame allocations; all vectors are preallocated.
   ========================================================================== */

const DURATION_S = 9.5;
const REDUCED_S = 3.0;
const SHOT2_S = 4.5;
const CARD_AT_S = 6.0;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth01 = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (x) => {
  const t = clamp(x, 0, 1);
  return 1 - (1 - t) * (1 - t);
};

function formatMmSs(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * @param {typeof import('three')} THREE
 * @param {{onStateChange?: (active: boolean) => void}} [opts]
 */
export function createMobCinematic(THREE, { onStateChange } = {}) {
  const _camLocal = new THREE.Vector3();
  const _targetLocal = new THREE.Vector3();
  const _camWorld = new THREE.Vector3();
  const _targetWorld = new THREE.Vector3();

  // Shared mutable state passed to mobVisual.update() without allocating.
  const override = { active: false, hoistFrac: 0 };

  let active = false;
  let reduced = false;
  let elapsed = 0;
  let duration = DURATION_S;
  let playedSession = null;
  let playedResult = null;
  let cardShown = false;
  let resolvePlay = null;
  let ownSide = 1;

  const doc = globalThis.document ?? null;
  const elOverlay = () => doc?.getElementById('mob-cinematic') ?? null;
  const elCard = () => doc?.getElementById('mob-cine-card') ?? null;
  const elTime = () => doc?.getElementById('mob-cine-time') ?? null;
  const elTurn = () => doc?.getElementById('mob-cine-turn') ?? null;
  const elSkip = () => doc?.getElementById('mob-cine-skip') ?? null;

  function onKeyDown(ev) {
    if (!active) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    }
  }

  function onSkipClick(ev) {
    if (!active) return;
    ev.preventDefault();
    finish(false);
  }

  function syncVisualState() {
    if (reduced) {
      override.hoistFrac = 0.86;
    } else if (elapsed < SHOT2_S) {
      override.hoistFrac = lerp(0.04, 0.78, smooth01(elapsed / SHOT2_S));
    } else {
      override.hoistFrac = lerp(0.78, 1.0, easeOut((elapsed - SHOT2_S) / 2.1));
    }

    const wantCard = reduced || elapsed >= CARD_AT_S;
    if (wantCard !== cardShown) {
      cardShown = wantCard;
      const card = elCard();
      if (card) {
        card.hidden = !wantCard;
        card.classList.toggle('is-visible', wantCard);
      }
    }
  }

  function cleanupDom() {
    const ov = elOverlay();
    if (ov) ov.hidden = true;
    const card = elCard();
    if (card) {
      card.hidden = true;
      card.classList.remove('is-visible');
    }
    if (doc?.documentElement) delete doc.documentElement.dataset.mobCinematic;
    globalThis.window?.removeEventListener('keydown', onKeyDown, true);
    elSkip()?.removeEventListener('click', onSkipClick);
  }

  function finish(cancelled) {
    if (!active) return;
    active = false;
    override.active = false;
    cardShown = false;
    cleanupDom();
    onStateChange?.(false);
    const done = resolvePlay;
    resolvePlay = null;
    done?.({ skipped: !cancelled && elapsed < duration, cancelled });
  }

  /**
   * Plays the recovery cinematic for `session` (once per unique session.result).
   * @param {object} session
   * @returns {Promise<{skipped:boolean, cancelled:boolean}>}
   */
  function play(session) {
    if (!session || !session.mob || !session.result) return Promise.resolve({ skipped: true, cancelled: false });
    if (session.result === playedResult) return Promise.resolve({ skipped: true, cancelled: false });
    if (active) finish(true);

    playedSession = session;
    playedResult = session.result;
    const mob = session.mob;
    ownSide = (mob.boat?.side ?? mob.side) >= 0 ? 1 : -1;
    reduced = !!globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    elapsed = 0;
    duration = reduced ? REDUCED_S : DURATION_S;
    active = true;
    override.active = true;
    cardShown = false;

    const waterS = Math.max(0, (mob.recoveredAt ?? session.time ?? 0) - (mob.fallTime ?? 0));
    const turnLabel = mob.turn?.().label ?? '';
    const tEl = elTime();
    if (tEl) tEl.textContent = `Time in the water ${formatMmSs(waterS)}`;
    const turnEl = elTurn();
    if (turnEl) {
      turnEl.textContent = turnLabel;
      turnEl.hidden = !turnLabel;
    }
    const ov = elOverlay();
    if (ov) {
      ov.hidden = false;
      ov.dataset.reduced = reduced ? 'true' : 'false';
    }
    if (doc?.documentElement) doc.documentElement.dataset.mobCinematic = 'true';

    syncVisualState();

    globalThis.window?.addEventListener('keydown', onKeyDown, true);
    const skipBtn = elSkip();
    if (skipBtn) {
      skipBtn.addEventListener('click', onSkipClick);
      skipBtn.focus?.({ preventScroll: true });
    }
    onStateChange?.(true);

    return new Promise((resolve) => { resolvePlay = resolve; });
  }

  /** Advances the cinematic clock by frame dt; cancels if the session changed or a dialog opened. */
  function step(dt, currentSession) {
    if (!active) return;
    if (currentSession !== playedSession || doc?.querySelector?.('dialog[open]')) {
      finish(true);
      return;
    }
    elapsed += Math.min(Math.max(0, dt || 0), 0.1);
    syncVisualState();
    if (elapsed >= duration) finish(false);
  }

  /** Places the camera along own ship's davit side (zero allocations). */
  function applyCamera(camera, ownVisual, session) {
    if (!active || !ownVisual || !session) return;
    const sp = session.own.spec;
    const L = sp.L;
    const halfB = sp.B * 0.5;
    const deckY = Math.max(4, sp.D - sp.T + 3);
    const outSign = -ownSide;            // starboard (+1) is -X, port (-1) is +X
    const ax = outSign * (halfB + 2.0);
    const boatY = lerp(0.5, deckY + 0.35, override.hoistFrac);
    let wantFov = 40;

    if (reduced) {
      // One calm still composition showing own ship, davit and hoisted rescue boat.
      _camLocal.set(ax + outSign * 16.5, deckY + 4.8, 10.5);
      _targetLocal.set(ax * 0.88, boatY + 0.95, -0.2);
      wantFov = 38;
    } else if (elapsed < SHOT2_S) {
      // Shot 1: slow orbiting wide shot along own ship's side as the boat rises on its falls.
      const u = smooth01(elapsed / SHOT2_S);
      const R = clamp(L * 0.25, 26, 54);
      const ang = lerp(1.04, 0.16, u);
      _camLocal.set(
        ax + outSign * Math.cos(ang) * R,
        lerp(deckY + 11.5, deckY + 5.8, u),
        Math.sin(ang) * R
      );
      _targetLocal.set(
        ax * 0.70,
        boatY + 1.4,
        lerp(-L * 0.06, -L * 0.02, u)
      );
      wantFov = 42;
    } else {
      // Shot 2: closer slightly elevated view looking into the boat arriving at deck with the person aboard.
      const u = clamp((elapsed - SHOT2_S) / (DURATION_S - SHOT2_S), 0, 1);
      const e = smooth01(u);
      _camLocal.set(
        ax + outSign * lerp(12.8, 11.0, e),
        deckY + lerp(4.9, 3.7, e),
        lerp(8.8, 4.0, e)
      );
      _targetLocal.set(
        ax,
        boatY + lerp(0.95, 0.85, e),
        lerp(0.55, 0.35, e)
      );
      wantFov = lerp(34, 32, e);
    }

    ownVisual.holder.updateMatrixWorld(true);
    _camWorld.copy(_camLocal);
    ownVisual.holder.localToWorld(_camWorld);
    if (_camWorld.y < 2.2) _camWorld.y = 2.2;
    _targetWorld.copy(_targetLocal);
    ownVisual.holder.localToWorld(_targetWorld);

    camera.position.copy(_camWorld);
    camera.up.set(0, 1, 0);
    camera.lookAt(_targetWorld);
    if (Math.abs(camera.fov - wantFov) > 0.01) {
      camera.fov = wantFov;
      camera.updateProjectionMatrix();
    }
  }

  return {
    override,
    get active() { return active; },
    get elapsed() { return elapsed; },
    get duration() { return duration; },
    get reduced() { return reduced; },
    play,
    step,
    applyCamera,
    /** Jumps to a specific timestamp (s) while active — handy for visual probes. */
    seek(seconds) {
      if (!active) return;
      elapsed = clamp(seconds, 0, duration - 0.001);
      syncVisualState();
    },
    skip() { finish(false); },
    cancel() { finish(true); },
    dispose() { finish(true); }
  };
}

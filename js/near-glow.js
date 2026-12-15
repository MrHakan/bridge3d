/* Light glows that the wheelhouse hides. A glow is drawn without a depth test so the sea, the hull it
   stands on and the lantern itself never cut into it; then the window frames, the console and her own
   decks did not hide it either. Here its depth is taken as a point at most NEAR_GLOW.reach (and at most
   half its distance) in front of the eye: anything nearer than that (the frames, her own decks, cranes
   and cargo) hides it where it covers it; nothing farther does, as before (the far ones are the
   line-of-sight tests'). No DOM. */

/** The nearest an occluder hides a glow from (m), and the share of the glow's distance it is kept to. */
export const NEAR_GLOW = Object.freeze({ reach: 400, share: 0.5, key: 'near-glow-400' });

// The vertex's clip depth moved to that of a point `k` metres in front of the eye, its x, y and w kept.
const DEPTH = /* glsl */`
  {
    float nearGlowD = gl_Position.w;
    float nearGlowK = min(${NEAR_GLOW.reach.toFixed(1)}, max(nearGlowD * ${NEAR_GLOW.share.toFixed(2)}, min(nearGlowD, 2.0)));
    gl_Position.z = (projectionMatrix[3][2] - projectionMatrix[2][2] * nearGlowK) / nearGlowK * gl_Position.w;
  }
`;

/** A vertex shader with the glow's depth set after its position (at the end of main). */
export function nearGlowShader(src) {
  const at = src.lastIndexOf('}');
  if (at < 0 || !/gl_Position\s*=/.test(src)) throw new Error('near glow: no vertex position to set');
  return src.slice(0, at) + DEPTH + src.slice(at);
}

/**
 * Makes a glow material (Sprite, Mesh or Points, built-in or ShaderMaterial) depth-tested at its near
 * depth. It still writes no depth. Returns the material.
 */
export function nearGlow(material) {
  if (material.userData.nearGlow) return material;
  material.userData.nearGlow = true;
  material.depthTest = true;
  material.depthWrite = false;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.vertexShader = nearGlowShader(shader.vertexShader);
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => `${key.call(material)}|${NEAR_GLOW.key}`;
  material.needsUpdate = true;
  return material;
}

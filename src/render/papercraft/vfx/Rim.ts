// Camera-space light on the card which actually caught the blade. Reuse the
// figure's edge samples, so there is no second rim mesh or impact-only program.
export const impactRim = /* glsl */ `
    if (uRim != 0.) {
      float rim = uRim > 0. ? lit : sky;
      float glint = max(rim, .42 * outN);
      float height = (uFoot.x - (1.-vCardUv.y)*uCanvas.y) / uFoot.y;
      float strength = abs(uRim) * inside * (.18+.82*smoothstep(.14,.6,height));
      vec3 beam = sqrt(uFlashColor);
      col = mix(col, col * (.23 + beam), strength * .59);
      col += beam * strength * (.092 + .82 * glint + .17 * ink * ink);
      col = mix(col, vec3(.9,1.,1.), .51 * strength * rim);
    }
`;

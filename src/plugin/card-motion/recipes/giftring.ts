/** A band of light crosses the red bow. A little dust rises through the sunlit gates. */
export default `
vec4 card(vec2 q, vec3 m) {
  vec3 c = paint(q);
  float bow = m.r * smoothstep(.10, .33, c.r - c.g);
  float light = glint(q, vec2(.92, .35), 2., .11, .14);
  float dust = m.g * flecks(q, 20., vec2(1., -3.), .004, 4., .8);
  float sky = m.g * smoothstep(.4, .9, c.r) * breathe(1., .15);
  vec3 sun = vec3(1., .73, .35);
  return vec4(c + sun * (.42 * light * bow + .55 * dust + .13 * sky), max(m.r, m.g));
}`;

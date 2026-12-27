// The renderer and the foley worker use the same falls. All times start
// at the split, in milliseconds at normal pace.
const seed = (n: number) => {
  const a = Math.sin(n*23.06+17)*7447.62;
  return a-Math.floor(a);
};
export const GROUND = .67, REBOUND = .21;
/** Tiles run from -4 to +4. Low fragments glance back inside the bevel
 * with a little over half their incoming speed along its normal. */
export const RIM = 3.82;
export const RESTITUTION = .56;
export function glance(at: number, limit = RIM) {
  if (Math.abs(at) <= limit) return at;
  return Math.sign(at)*(limit-RESTITUTION*(Math.abs(at)-limit));
}

export const scraps = Array.from({length:22}, (_,i) => {
  const broad = i%6===0;
  return {
    broad, x: Math.cos(2.4*i), y: Math.sin(2.4*i), lag: seed(i)*52, length: .07+seed(i+27)*.104,
    height: .17+seed(i+52)*.79, life: 258+seed(i+83)*91+(broad ? 21 : 0),
    spin: 8.5*(seed(i+108)-.5), range: .48+seed(i+131)*.77,
  };
});
export const plates = scraps.filter(p => p.broad)
  .map(p => ({ landing: p.lag+GROUND*p.life, skip: REBOUND*p.life }))
  .sort((a,b) => a.landing-b.landing);

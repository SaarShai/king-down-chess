import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';

const here = 'src/interface/pixel/', sheets = readdirSync(here).filter(name => name.endsWith('.css'));
const css = Object.fromEntries(sheets.map(name => [name, readFileSync(here + name, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]));
const skin = sheets.filter(name => name !== 'fonts.css');

it('keeps an edge on each control where the system paints with its own few colours', () => {
  const forced = css['skin.css'].split('@media (forced-colors: active) {')[1] ?? '';
  expect(forced).toMatch(/& \.kd-button \{ border: 1px solid ButtonText; border-image-source: none; \}/);
  expect(forced).toMatch(/\[aria-disabled=true\]\) \{ border: 1px dashed GrayText;/);
  expect(forced).toMatch(/\[data-kind=main\]:not\(:disabled, \[aria-disabled=true\]\) \{ forced-color-adjust: none;/);
});

it('the short Guide cuts a wide card picture to its plate, so the picture never lies on the name', () => {
  expect(css['guide.css']).toMatch(/\.field-guide\[data-brief\] \.fg-plate \[src\*='\/pixel-art\/card-'\] \{ max-width: 100%; object-fit: cover; \}/);
});
it('dresses the page only while the Pixel look is on', () => {
  for (const name of skin) {
    // One wrapper holds the whole sheet: outside it stands nothing.
    let depth = 0; const roots: string[] = []; let word = '';
    for (const c of css[name]) { if (c === '{') { if (!depth++) roots.push(word.trim()); word = ''; } else if (c === '}') { depth--; word = ''; } else word += c; }
    expect(depth, name).toBe(0);
    // The first paint comes before the skin: next.html marks it with data-look.
    if (name === 'opening.css') expect([...new Set(css[name].match(/:root\S*/g))].filter(root => !/^:root\[data-look=pixel\](\[data-(?:kings|hall-first)\])?$/.test(root)), name).toEqual([]);
    else expect(roots.filter(root => !root.startsWith('@keyframes px-')), name).toEqual([':root:not(#_#_#_)[data-gui=pixel]']);
  }
});

it('uses no blur, no round corner and no smooth colour change', () => {
  for (const name of skin) {
    expect(css[name], name).not.toMatch(/blur\(|(?:radial|conic)-gradient/);
    expect(css[name].match(/border-radius: (?!0)[^;]+/g), name).toBeNull();
    // A linear gradient is allowed as one flat colour, or as stripes with a hard edge: each colour starts at 0, below the last one.
    for (const [all, body] of css[name].matchAll(/linear-gradient\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g)) {
      const flat = body.replace(/^\d+deg, /, '').replace(/calc\((?:[^()]|\([^()]*\))*\)/g, '1px');
      expect(flat, `${name}: ${all}`).toMatch(/^(?:#[\da-f]+|var\(--[\w-]+\)) 0 [\w%]+(?:, #[\da-f]+ 0 [\w%]+)*$/);
    }
  }
});

it('takes a frame away in the form that the finished build keeps', () => {
  // The build turns `border-image: none` into an empty value, so the frame of the sheet below would come back.
  for (const name of skin) expect(css[name], name).not.toMatch(/border-image:\s*none/);
});

it('knows each stop of the journey map by its number', () => {
  const stops = readFileSync('src/interface/play/journey.ts', 'utf8').split('const stops')[1].split(';')[0].match(/\[\d+,\d+\]/g)!;
  stops.forEach((_, at) => expect(css['learn.css']).toContain(`.way-map[data-stop="${at}"]`));
  for (const name of skin) expect(css[name], name + ': such a rule makes every change of a style slow').not.toMatch(/:has\([^)]*\[(?:style|data-pxi)/);
});
it('has every file that a sheet names', () => {
  const named = new Set(Object.values(css).flatMap(text => [...text.matchAll(/url\('\.\/([^']+)'\)/g)].map(m => m[1])));
  for (const file of named) expect(existsSync(here + file), file).toBe(true);
  const files = ['parts', 'icons', 'minis', 'art', 'fonts', 'learn', 'daily', 'guide', 'people', 'review'].filter(dir => existsSync(here + dir)).flatMap(dir => readdirSync(here + dir).filter(file => !/\.txt$|^\./.test(file)).map(file => `${dir}/${file}`));
  expect(existsSync(here + 'fonts/OFL.txt')).toBe(true);
  // The whole look, before compression: the first board of a new player waits for no more than this.
  expect(files.reduce((sum, file) => sum + statSync(here + file).size, 0)).toBeLessThan(350_000);
});

it('names an icon for each line drawing it knows', () => {
  const list = readFileSync(here + 'dress.ts', 'utf8').match(/const ICONS[\s\S]*?\n};/)![0], icons = [...list.matchAll(/': '([a-z]+)'/g)].map(m => m[1]);
  expect(icons.length).toBeGreaterThan(20);
  // Each line drawing of the play page has its drawn one: the start of its path names it.
  const starts = [...list.matchAll(/'([^']+)': '/g)].map(m => m[1]), paths = [...readFileSync('src/interface/play/insignia.ts', 'utf8').matchAll(/^ {2}(\w+): '(M[^']+|m[^']+)'/gm)];
  expect(paths.length).toBeGreaterThan(20);
  for (const [, name, path] of paths) expect(starts.filter(start => path.startsWith(start)), name).toHaveLength(1);
  for (const icon of icons) expect(css['skin.css'], icon).toContain(`svg[data-ico=${icon}] {`);
});

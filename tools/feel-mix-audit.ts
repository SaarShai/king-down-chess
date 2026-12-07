/**
 * Feel-mix audit: find each FEEL_BEATS parameter and FEEL_PORT leaf of src/render/papercraft/feel-mix.ts that no
 * non-test file reads, and each read of a FEEL object that a static scan cannot follow.
 *
 * TypeScript 7 has no classic compiler API, so the tool asks the native checker through typescript/unstable/sync.
 * For each property access, literal element access and destructured name, it asks the checker for the symbol and
 * matches the declaration to a leaf. A parameter that only a FEEL_PORT leaf reads is live only when that leaf is live.
 * A read in a *.test.ts file does not make a leaf live.
 *
 * Output: one JSON object on stdout. `--exclude <path>` drops one file from the scan (the self-check of the test).
 * Run: node_modules/.bin/tsx tools/feel-mix-audit.ts [--exclude src/render/effects/check.ts]
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const FEEL_FILE = path.join(ROOT, 'src/render/papercraft/feel-mix.ts');
/** A module path of feel-mix, with or without a file extension. */
const FEEL_MODULE = /feel-mix(?:\.[cm]?[jt]s)?$/;
const ROOTS = ['FEEL', 'FEEL_BEATS', 'FEEL_PORT'];
const ei = process.argv.indexOf('--exclude');
const EXCLUDE = ei > 0 ? path.resolve(ROOT, process.argv[ei + 1]) : undefined;

const req = createRequire(path.join(ROOT, 'package.json'));
let api: any, K: any;
try {
  api = await import(pathToFileURL(req.resolve('typescript/unstable/sync')).href);
  K = (await import(pathToFileURL(req.resolve('typescript/unstable/ast')).href)).SyntaxKind;
  if (typeof api.API !== 'function' || typeof K?.PropertyAccessExpression !== 'number') throw new Error('unexpected export shape');
} catch (error) {
  throw new Error(`feel-mix-audit: the TypeScript checker API (typescript/unstable/sync) is missing or changed: ${String(error)}`);
}

const t0 = performance.now();
const A = new api.API({ cwd: ROOT });
const configs = [path.join(ROOT, 'tsconfig.json'), path.join(ROOT, 'tsconfig.tools.json')];
const snap = A.updateSnapshot({ openProjects: configs });
const projects = configs.map(c => snap.getProject(c));
const feelSf = projects[0].program.getSourceFile(FEEL_FILE);
if (!feelSf) throw new Error('feel-mix-audit: the checker does not see ' + FEEL_FILE);

const isTest = (f: string) => /\.test\.tsx?$/.test(f);
const rel = (f: string) => path.relative(ROOT, f);
const lineOf = (sf: any, n: any) => {
  const t: string = sf.text;
  let p = n.pos;
  while (p < n.end && /\s/.test(t[p])) p++;
  if (t.startsWith('//', p) || t.startsWith('/*', p)) p += t.slice(p, n.end).match(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*/)![0].length;
  return { start: p, line: t.slice(0, p).split('\n').length };
};
const unwrap = (e: any): any => [K.AsExpression, K.SatisfiesExpression, K.ParenthesizedExpression].includes(e.kind) ? unwrap(e.expression) : e;
const pname = (p: any) => p.name && (p.name.kind === K.Identifier || p.name.kind === K.StringLiteral) ? p.name.text : '?';
const isLiteralKey = (e: any) => e.kind === K.StringLiteral || e.kind === K.NoSubstitutionTemplateLiteral;
const within = (n: any, anc: any) => { for (let c = n; c; c = c.parent) if (c === anc) return true; return false; };

type Leaf = { id: string; key: string; node: any; kind: 'param' | 'port'; readers: string[] };
const leaves: Leaf[] = [];
const declKey = (file: string, pos: number) => file.toLowerCase() + '@' + pos;
const leafByDecl = new Map<string, Leaf>();
/** Declarations that hold a whole FEEL object (not a leaf): the roots, beats, params objects, port groups, aliases. */
const innerByDecl = new Map<string, string>();

const rootDecl: Record<string, any> = {};
(function find(n: any) {
  if (n.kind === K.VariableDeclaration && n.name.kind === K.Identifier && ROOTS.includes(n.name.text)) rootDecl[n.name.text] = n;
  n.forEachChild(find);
})(feelSf);
for (const r of ROOTS) {
  if (!rootDecl[r]) throw new Error(`feel-mix-audit: ${r} is not declared in feel-mix.ts`);
  innerByDecl.set(declKey(FEEL_FILE, rootDecl[r].pos), r);
}
const addLeaf = (p: any, id: string, kind: Leaf['kind']) => {
  const l: Leaf = { id, key: pname(p), node: p, kind, readers: [] };
  leaves.push(l);
  leafByDecl.set(declKey(FEEL_FILE, p.pos), l);
};
for (const beat of unwrap(rootDecl.FEEL_BEATS.initializer).properties) {
  const bid = pname(beat);
  innerByDecl.set(declKey(FEEL_FILE, beat.pos), 'FEEL_BEATS.' + bid);
  const params = beat.initializer.properties.find((p: any) => pname(p) === 'params');
  innerByDecl.set(declKey(FEEL_FILE, params.pos), `FEEL_BEATS.${bid}.params`);
  for (const p of params.initializer.properties) addLeaf(p, `${bid}.${pname(p)}`, 'param');
}
(function walk(o: any, prefix: string) {
  for (const p of o.properties) {
    if (p.kind !== K.PropertyAssignment) throw new Error('feel-mix-audit: unexpected FEEL_PORT element kind ' + p.kind);
    const id = prefix ? `${prefix}.${pname(p)}` : pname(p);
    const init = unwrap(p.initializer);
    if (init.kind === K.ObjectLiteralExpression) { innerByDecl.set(declKey(FEEL_FILE, p.pos), 'FEEL_PORT.' + id); walk(init, id); }
    else addLeaf(p, id, 'port');
  }
})(unwrap(rootDecl.FEEL_PORT.initializer), '');
const keys = new Set(leaves.map(l => l.key));
const enclosingPortLeaf = (n: any) => {
  for (let c = n; c; c = c.parent) { const l = leafByDecl.get(declKey(FEEL_FILE, c.pos)); if (l && l.node === c && l.kind === 'port') return l; }
  return undefined;
};

const paramReadByPort = new Map<Leaf, Set<Leaf>>();
type Site = { file: string; line: number; test: boolean; inner: string; text: string };
const wholesale: Site[] = [], computed: Site[] = [], aliases: (Site & { exported: boolean })[] = [], strayParamReads: Site[] = [];
let filesScanned = 0, feelBeatAccessSites = 0;
const seen = new Set<string>();

for (const proj of projects) {
  const ch = proj.checker;
  for (const fn of proj.program.getSourceFileNames() as string[]) {
    if (fn.includes('/node_modules/') || fn.endsWith('.d.ts') || seen.has(fn)) continue;
    seen.add(fn);
    if (EXCLUDE && fn === EXCLUDE) continue;
    const sf = proj.program.getSourceFile(fn);
    if (!sf) continue;
    filesScanned++;
    const test = isTest(fn), isFeel = fn === FEEL_FILE;
    const importsFeel = isFeel || /feel-mix/.test(sf.text);
    const site = (n: any, inner: string, text: any): Site => ({ file: rel(fn), line: lineOf(sf, n).line, test, inner, text: sf.text.slice(lineOf(sf, text).start, text.end).replace(/\s+/g, ' ') });

    // Leaf reads: property names, literal element keys and destructured names.
    const names: { name: any; site: any }[] = [], binds: any[] = [], wholeCands: any[] = [];
    (function visit(n: any) {
      if (n.kind === K.PropertyAccessExpression && keys.has(n.name.text)) names.push({ name: n.name, site: n });
      else if (n.kind === K.ElementAccessExpression) {
        const arg = n.argumentExpression;
        if (isLiteralKey(arg) && keys.has(arg.text)) names.push({ name: arg, site: n });
        else if (!isLiteralKey(arg) && arg.kind !== K.NumericLiteral && importsFeel) wholeCands.push(n.expression);
      } else if (n.kind === K.BindingElement && n.parent.kind === K.ObjectBindingPattern) {
        const kn = n.propertyName ?? n.name;
        if ((kn.kind === K.Identifier || kn.kind === K.StringLiteral) && keys.has(kn.text)) binds.push(n);
      }
      // A namespace import or a star export of feel-mix hides which values a file reads.
      if ((n.kind === K.ImportDeclaration && n.importClause?.namedBindings?.kind === K.NamespaceImport || n.kind === K.ExportDeclaration && !n.exportClause)
        && FEEL_MODULE.test(n.moduleSpecifier?.text ?? '')) wholesale.push(site(n, 'feel-mix module', n));
      if (importsFeel && (n.kind === K.Identifier || n.kind === K.PropertyAccessExpression || (n.kind === K.ElementAccessExpression && isLiteralKey(n.argumentExpression)))) wholeCands.push(n);
      n.forEachChild(visit);
    })(sf);
    const hits: { site: any; decl: any }[] = [];
    const syms = names.length ? ch.getSymbolAtLocation(names.map(c => c.name)) : [];
    names.forEach((c, i) => { for (const d of syms[i]?.declarations ?? []) hits.push({ site: c.site, decl: d }); });
    for (const b of binds) {
      const prop = ch.getPropertyOfType(ch.getTypeAtLocation(b.parent), (b.propertyName ?? b.name).text);
      for (const d of prop?.declarations ?? []) hits.push({ site: b, decl: d });
    }
    const leafBinds = new Set<any>();
    for (const { site: s, decl } of hits) {
      const dn = decl.resolve();
      const l = dn && leafByDecl.get(declKey(decl.path, dn.pos));
      if (!l || l.node.pos !== dn.pos) continue;
      if (s.kind === K.BindingElement) leafBinds.add(s);
      if (isFeel) {
        if (within(s, l.node)) continue;
        const pl = enclosingPortLeaf(s);
        if (pl && l.kind === 'param') { if (!paramReadByPort.has(l)) paramReadByPort.set(l, new Set()); paramReadByPort.get(l)!.add(pl); continue; }
        // A parameter must reach the game through a FEEL_PORT leaf: a read in a helper or an extra export is reported.
        if (l.kind === 'param') strayParamReads.push(site(s, l.id, s));
      }
      l.readers.push(`${test ? 'TEST ' : ''}${rel(fn)}:${lineOf(sf, s).line}`);
    }

    // Whole-object reads: an expression that denotes FEEL, FEEL_BEATS, FEEL_PORT, an inner object or an alias of one.
    if (!wholeCands.length) continue;
    const targets = wholeCands.map(n => n.kind === K.PropertyAccessExpression ? n.name : n.kind === K.ElementAccessExpression ? n.argumentExpression : n);
    const ws = ch.getSymbolAtLocation(targets);
    const declsOf = wholeCands.map((_, i) => (ws[i]?.declarations ?? []).map((d: any) => ({ d, dn: d.resolve() })).filter((x: any) => x.dn));
    const innerOf = new Map<any, string>();
    const aliasNames = new Set<string>();
    // Two passes: a use of an alias can sit above the alias in the text (inside a function).
    for (let pass = 0; pass < 2; pass++) wholeCands.forEach((n, i) => {
      let inner: string | undefined;
      for (const { d, dn } of declsOf[i]) {
        if (dn.kind === K.ImportSpecifier) {
          let imp = dn; while (imp && imp.kind !== K.ImportDeclaration) imp = imp.parent;
          const orig = (dn.propertyName ?? dn.name).text;
          if (FEEL_MODULE.test(imp?.moduleSpecifier?.text ?? '') && ROOTS.includes(orig)) inner = orig;
        } else inner = innerByDecl.get(declKey(d.path, dn.pos));
        if (inner) break;
      }
      // FEEL has a mapped type, so FEEL.<beat> has no declaration: mark it by syntax.
      if (!inner && (n.kind === K.PropertyAccessExpression || n.kind === K.ElementAccessExpression) && innerOf.get(n.expression) === 'FEEL') {
        inner = 'FEEL.' + (n.kind === K.PropertyAccessExpression ? n.name.text : n.argumentExpression.text);
      }
      if (!inner) return;
      if (!innerOf.has(n) && inner.startsWith('FEEL.')) feelBeatAccessSites++;
      innerOf.set(n, inner);
      const p = n.parent;
      // An imported root counts as an alias, so a bare re-export of it below is reported.
      if (p.kind === K.ImportSpecifier && ROOTS.includes(inner)) aliasNames.add(p.name.text);
      if (p.kind === K.VariableDeclaration && p.initializer === n) {
        if (p.name.kind === K.Identifier) { innerByDecl.set(declKey(fn, p.pos), `${inner} (alias ${p.name.text})`); aliasNames.add(p.name.text); }
        else if (p.name.kind === K.ObjectBindingPattern) for (const e of p.name.elements) if (!leafBinds.has(e)) { innerByDecl.set(declKey(fn, e.pos), `${inner}.${(e.propertyName ?? e.name).text} (local ${e.name.text})`); aliasNames.add(e.name.text); }
      }
    });
    for (const n of wholeCands) {
      const inner = innerOf.get(n);
      if (!inner) continue;
      const p = n.parent;
      if (n.kind === K.Identifier && p.kind === K.PropertyAccessExpression && p.name === n) continue;
      if (n.kind === K.Identifier && ((p.kind === K.VariableDeclaration && p.name === n) || p.kind === K.ImportSpecifier || (p.kind === K.PropertyAssignment && p.name === n) || p.kind === K.BindingElement)) continue;
      if (isFeel && [rootDecl.FEEL_BEATS, rootDecl.FEEL_PORT].some(d => within(n, d))) continue;
      const accessed = (p.kind === K.PropertyAccessExpression && p.expression === n)
        || (p.kind === K.ElementAccessExpression && p.expression === n && isLiteralKey(p.argumentExpression))
        || (p.kind === K.VariableDeclaration && p.initializer === n && p.name.kind === K.ObjectBindingPattern);
      if (accessed) continue;
      if (p.kind === K.VariableDeclaration && p.initializer === n && p.name.kind === K.Identifier) {
        let st = p; while (st && st.kind !== K.VariableStatement) st = st.parent;
        aliases.push({ ...site(n, inner, p), exported: !!st && /^\s*export\b/.test(sf.text.slice(lineOf(sf, st).start, st.end)) });
      } else (p.kind === K.ElementAccessExpression && p.expression === n ? computed : wholesale).push(site(n, inner, p));
    }
    // The checker gives an export specifier its own symbol, so match it by name: a re-export of a root or an alias.
    (function visit(n: any) {
      if (n.kind === K.ExportSpecifier) {
        const local = (n.propertyName ?? n.name).text, from = n.parent.parent.moduleSpecifier?.text;
        if (from ? FEEL_MODULE.test(from) && ROOTS.includes(local) : aliasNames.has(local)) wholesale.push(site(n, local, n.parent.parent));
      }
      n.forEachChild(visit);
    })(sf);
  }
}
A.close();

const directLive = (l: Leaf) => l.readers.some(r => !r.startsWith('TEST '));
const live = new Set(leaves.filter(directLive));
for (let changed = true; changed;) {
  changed = false;
  for (const [p, ports] of paramReadByPort) if (!live.has(p) && [...ports].some(x => live.has(x))) { live.add(p); changed = true; }
}
const params = leaves.filter(l => l.kind === 'param'), ports = leaves.filter(l => l.kind === 'port');
console.log(JSON.stringify({
  totals: { params: params.length, ports: ports.length, filesScanned, feelBeatAccessSites },
  deadParams: params.filter(l => !live.has(l)).map(l => l.id),
  deadPorts: ports.filter(l => !live.has(l)).map(l => l.id),
  wholesale, computed, aliases, strayParamReads,
  timingMs: Math.round(performance.now() - t0),
}, null, 1));

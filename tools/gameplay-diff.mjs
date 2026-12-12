import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';

const defaults = /^src\/(?:rules\/(?:rules|setup|registry|game-config|engine)|content\/cards)\.ts$/;
const tracker = /(?:^|[\/ _.-])(?:FRAMEWORK|BACKLOG|GRAVEYARD|STATUS|ROADMAP)(?:[ _.-][^/]*)?\.(?:md|mdx|markdown|txt|rst)$|(?:^|\/)(?:FRAMEWORK|BACKLOG|GRAVEYARD|STATUS|ROADMAP)$/i;
const decisionPath = 'docs/gameplay/DECISIONS.md';

export function gameplayFaults(changes, description, decisions) {
  const faults = [];
  for (const [status, path] of changes) {
    if (status === 'A' && !path.startsWith('docs/archive/') && tracker.test(path)) {
      faults.push(`${path}: use docs/QUEUE.md or archive the historical document under docs/archive/.`);
    }
  }
  if (!changes.some(([, path]) => defaults.test(path))) return faults;
  const body = description.replace(/<!-- capy-badge:start -->[\s\S]*?<!-- capy-badge:end -->/g, '')
    .replace(/<!--[\s\S]*?-->/g, '').trim();
  if (/^No-rule-change:[ \t]+\S.+$/i.test(body.split(/\r?\n/).at(-1))) return faults;
  if (!changes.some(([status, path]) => ['A', 'M'].includes(status) && path === 'docs/RULES.md')) {
    faults.push('Gameplay defaults: update docs/RULES.md in this PR.');
  }
  const ids = new Set([...decisions.matchAll(/^## (KD-[A-Z0-9-]+)\s*$/gm)].map(m => m[1]));
  const references = body.match(/\bKD-[A-Z0-9-]+\b/g) ?? [];
  if (!references.some(id => ids.has(id))) {
    faults.push(`Cite a decision ID from ${decisionPath} in the PR body. For refactors, end with No-rule-change: and the reason.`);
  }
  return faults;
}

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const fields = git('diff', '--no-renames', '--name-status', '-z', `${pr.base.sha}...${pr.head.sha}`, '--').split('\0');
  const changes = [];
  for (let i = 0; i < fields.length - 1; i += 2) changes.push([fields[i], fields[i + 1]]);
  const decisions = git('ls-files', '--', decisionPath) ? readFileSync(decisionPath, 'utf8') : '';
  const faults = gameplayFaults(changes, pr.body ?? '', decisions);
  if (faults.length) {
    console.error(faults.join('\n'));
    process.exitCode = 1;
  }
}

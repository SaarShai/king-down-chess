#!/usr/bin/env node
// Tool gate: a Claude Code PreToolUse hook on Bash and on the browser tools.
// It refuses commands that print the environment, process command lines or a secret file.
// It also refuses an npm install into a linked node_modules folder.
// It asks before production, DNS and pages actions and before a git hook bypass.
// It asks before a browser tool opens a production or dashboard site.
// In bypassPermissions and dontAsk mode an ask can pass with no prompt, so there an ask becomes a deny.
// It stops mistakes, not an adversary. A fault or bad input gives "ask", never a pass.
import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_DEPTH = 8;

// ---------------------------------------------------------------- shell lexer

/**
 * Splits a command line into simple commands.
 * Each simple command is { words, redirects }. Text in $(...), (...) and back quotes
 * becomes more simple commands. Heredoc bodies and comments are ignored.
 */
export function parse(line, depth = 0) {
  return scan(line, 0, depth, '').commands;
}

/** Scans from `start` to the end of the line, or to `closer` (")" or a back quote). */
function scan(line, start, depth, closer) {
  if (depth > MAX_DEPTH) throw new Error('the command nests too deep');
  const commands = [];
  let words = [], redirects = [], word = '', inWord = false, redirect = null, heredocs = [];
  let i = start;
  const n = line.length;

  const endWord = () => {
    if (!inWord) return;
    if (redirect) { redirects.push({ op: redirect, target: word }); redirect = null; }
    else words.push(word);
    word = ''; inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length || redirects.length) commands.push({ words, redirects });
    words = []; redirects = [];
  };
  // Scans a nested part that starts at `from`; returns its text and moves i past its closer.
  const sub = (from, close) => {
    const result = scan(line, from, depth + 1, close);
    commands.push(...result.commands);
    i = result.end;
    return line.slice(from, result.end - 1);
  };
  // Skips $(( ... )) arithmetic.
  const arithmetic = () => {
    let level = 0;
    for (; i < n; i++) {
      if (line[i] === '(') level++;
      else if (line[i] === ')' && --level === 0) { i++; return; }
    }
    throw new Error('unclosed "$(("');
  };
  const skipHeredocBodies = () => {
    // i is just after a newline. Skip each pending heredoc body up to its end line.
    for (const { tag, strip } of heredocs) {
      for (;;) {
        if (i >= n) throw new Error(`heredoc "${tag}" has no end line`);
        let end = line.indexOf('\n', i);
        if (end < 0) end = n;
        const text = strip ? line.slice(i, end).replace(/^\t+/, '') : line.slice(i, end);
        i = end + 1;
        if (text === tag) break;
      }
    }
    heredocs = [];
  };

  while (i < n) {
    const c = line[i];
    if (c === closer) { endCommand(); return { commands, end: i + 1 }; }
    if (c === '\\') { inWord = true; if (line[i + 1] !== '\n') word += line[i + 1] ?? ''; i += 2; continue; }
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) throw new Error('unclosed single quote');
      word += line.slice(i + 1, end); inWord = true; i = end + 1; continue;
    }
    if (c === '"') {
      inWord = true; i++;
      for (;;) {
        if (i >= n) throw new Error('unclosed double quote');
        const d = line[i];
        if (d === '"') { i++; break; }
        if (d === '\\' && '"\\$`\n'.includes(line[i + 1])) { word += line[i + 1]; i += 2; continue; }
        if (d === '$' && line.startsWith('$((', i)) { const from = i; i++; arithmetic(); word += line.slice(from, i); continue; }
        if (d === '$' && line[i + 1] === '(') { word += `$(${sub(i + 2, ')')})`; continue; }
        if (d === '`') { word += `\`${sub(i + 1, '`')}\``; continue; }
        word += d; i++;
      }
      continue;
    }
    if (c === '$' && line.startsWith('$((', i)) { const from = i; i++; arithmetic(); word += line.slice(from, i); inWord = true; continue; }
    if (c === '$' && line[i + 1] === '(') { word += `$(${sub(i + 2, ')')})`; inWord = true; continue; }
    if (c === '`') { word += `\`${sub(i + 1, '`')}\``; inWord = true; continue; }
    if (c === '#' && !inWord) { while (i < n && line[i] !== '\n') i++; continue; }
    if (c === '\n') { endCommand(); i++; skipHeredocBodies(); continue; }
    if (c === ' ' || c === '\t') { endWord(); i++; continue; }
    if (c === '&' && line[i + 1] === '>') { endWord(); redirect = line[i + 2] === '>' ? '>>' : '>'; i += redirect.length + 1; continue; }
    if (c === '(') { endCommand(); sub(i + 1, ')'); continue; }
    if (c === ';' || c === '|' || c === '&' || c === ')') { endCommand(); i++; continue; }
    if (c === '<' || c === '>') {
      if (inWord && /^\d+$/.test(word)) { word = ''; inWord = false; } // a file descriptor number
      endWord();
      if (line.startsWith('<<<', i)) { redirect = '<<<'; i += 3; continue; }
      if (line.startsWith('<<', i)) {
        i += 2;
        const strip = line[i] === '-';
        if (strip) i++;
        while (line[i] === ' ' || line[i] === '\t') i++;
        const m = /^(['"]?)([^\s'";|&<>()]+)\1/.exec(line.slice(i));
        if (!m) throw new Error('a heredoc has no end word');
        heredocs.push({ tag: m[2], strip });
        i += m[0].length;
        continue;
      }
      redirect = c === '>' && line[i + 1] === '>' ? '>>' : c;
      i += redirect.length;
      if (line[i] === '&' || line[i] === '|') i++; // >&2, <&0, >|
      continue;
    }
    word += c; inWord = true; i++;
  }
  if (closer) throw new Error(closer === ')' ? 'unclosed "("' : 'unclosed back quote');
  endCommand();
  return { commands, end: i };
}

// ---------------------------------------------------------------- rules

const SECRET_PATH = /(^|[\/~])\.secrets(\/|$)|(^|\/)\.config\/typesafe\/key$/;
const PROC_FILE = /\/proc\/[^/\s]+\/(environ|cmdline)\b/;
const READERS = new Set([
  'cat', 'head', 'tail', 'less', 'more', 'bat', 'nl', 'tac', 'rev', 'od', 'xxd', 'hexdump', 'strings',
  'base64', 'jq', 'grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk', 'cut', 'sort', 'uniq', 'fold', 'column',
  'diff', 'cmp',
]);
const NPM_INSTALL = new Set([
  'ci', 'clean-install', 'ic', 'install-clean', 'isntall-clean', 'install', 'i', 'in', 'ins', 'inst',
  'insta', 'instal', 'isnt', 'isnta', 'isntal', 'isntall', 'add',
  'update', 'up', 'upgrade', 'uninstall', 'un', 'remove', 'rm', 'unlink', 'prune', 'dedupe', 'ddp', 'link', 'ln', 'rebuild', 'rb',
]);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
// Options that take a value, per wrapper.
const WRAPPER_VALUE_OPTIONS = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U']),
  doas: new Set(['-u', '-C']),
  npx: new Set(['-p', '--package', '-c', '--call']),
  bunx: new Set(['-p', '--package']),
  pnpx: new Set(['-p', '--package']),
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string', '-P']),
  nice: new Set(['-n', '--adjustment']),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  xargs: new Set(['-I', '-L', '-n', '-P', '-s', '-d', '-E', '-a']),
  time: new Set(['-f', '--format', '-o', '--output']),
};
// Shell words that can stand before a command.
const KEYWORDS = new Set(['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']);
const PLAIN_WRAPPERS = new Set(['time', 'nohup', 'command', 'builtin', 'exec', 'nice', 'xargs', 'sudo', 'doas', 'npx', 'bunx', 'pnpx', 'timeout', 'env', 'caffeinate', 'stdbuf']);
// Package managers that run a package through a sub-command, such as `pnpm dlx vercel`.
const RUNNER_SUBCOMMANDS = { pnpm: new Set(['dlx', 'exec']), yarn: new Set(['dlx', 'exec']), npm: new Set(['exec', 'x']) };
const RUNNER_VALUE_OPTIONS = new Set(['-C', '--dir', '-F', '--filter', '-w', '--workspace', '-p', '--package']);
const SSH_VALUE_OPTIONS = new Set('BbcDEeFIiJLlmOoPpQRSWw'.split('').map(c => `-${c}`));

const SAFE_PROCESS = 'Use `pgrep -x <name>` for a PID, `ps -o pid,stat -p <pid>` for its state, or `ps -o pid=,command= -p <pid>` for the command line of that one process.';
const SAFE_ENV = 'To test one variable, use `echo "${VAR:+set}"`.';
const deny = reason => ({ decision: 'deny', reason });
const ask = reason => ({ decision: 'ask', reason });
const NO_PROMPT_MODES = new Set(['bypassPermissions', 'dontAsk']);
const PORKBUN_API = /\bapi\.porkbun\.com\b|\bporkbun\.com\/api\b/i;
const HOOKS_PATH = /^core\.hookspath$/i;
// Global git options that take a value as the next word.
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);
// git commit short options that take a value.
const COMMIT_VALUE_FLAGS = 'mFcCt';
const COMMIT_VALUE_OPTIONS = new Set(['--message', '--file', '--reuse-message', '--reedit-message', '--template', '--author', '--date', '--fixup', '--squash', '--trailer']);
const NODE_VALUE_OPTIONS = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '-C',
  '--conditions', '--env-file', '--env-file-if-exists', '--inspect-port', '--watch-path',
  '--test-reporter', '--test-reporter-destination', '--test-name-pattern', '--test-skip-pattern', '--test-shard']);
const vitest = name => /^vitest(?:\.mjs|@.+)?$/.test(name) || /(?:^|\/)vitest\/dist\/cli\.m?js$/.test(name);

function runsNodeTests(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return vitest(args[i + 1] ?? '') || vitest(basename(args[i + 1] ?? ''));
    if (/^--test(?:=|$)/.test(arg)) return true;
    if (!arg.startsWith('-')) return vitest(arg) || vitest(basename(arg));
    if (NODE_VALUE_OPTIONS.has(arg)) i++;
  }
  return false;
}

function npmInstallTarget(args, cwd) {
  let command;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') break;
    if (arg === '-g' || arg === '--global') return null;
    if (arg === '--prefix' && args[i + 1]) cwd = resolve(cwd, args[++i]);
    else if (arg.startsWith('--prefix=')) cwd = resolve(cwd, arg.slice('--prefix='.length));
    else if (arg === '--workspace' || arg === '-w') i++;
    else if (!arg.startsWith('-')) command ??= arg;
  }
  return NPM_INSTALL.has(command) && isLink(join(cwd, 'node_modules')) ? { command, cwd } : null;
}

function inMainCheckout(cwd) {
  const result = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], {
    cwd, encoding: 'utf8', timeout: 1000,
  });
  if (result.status !== 0) return false;
  const [gitDir, commonDir] = result.stdout.trim().split('\n');
  return gitDir === commonDir;
}

/** Removes leading VAR=value words and wrappers such as sudo, npx, env and time. */
function unwrap(words) {
  let rest = words;
  for (;;) {
    while (rest.length && (KEYWORDS.has(rest[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(rest[0]))) rest = rest.slice(1);
    const name = rest.length ? basename(rest[0]) : '';
    if (RUNNER_SUBCOMMANDS[name]) {
      let k = 1;
      while (k < rest.length && rest[k].startsWith('-')) k += RUNNER_VALUE_OPTIONS.has(rest[k]) ? 2 : 1;
      if (!RUNNER_SUBCOMMANDS[name].has(rest[k])) return rest;
      rest = ['npx', ...rest.slice(k + 1)]; // the same shape as npx, so the npx loop below strips it
      continue;
    }
    if (!PLAIN_WRAPPERS.has(name)) return rest;
    const valueOptions = WRAPPER_VALUE_OPTIONS[name] ?? new Set();
    let k = 1;
    while (k < rest.length && rest[k].startsWith('-') && rest[k] !== '-') {
      if (rest[k] === '--') { k++; break; }
      k += valueOptions.has(rest[k]) ? 2 : 1;
    }
    if (name === 'env') while (k < rest.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(rest[k])) k++;
    if (name === 'timeout') k++; // the duration
    if (name === 'env' && k >= rest.length) return ['env']; // bare env prints all
    rest = rest.slice(k);
  }
}

/** The text of a nested command line: ssh's remote command, sh -c, eval. Else null. */
function innerLine(name, args) {
  if (name === 'ssh') {
    let k = 0;
    while (k < args.length && args[k].startsWith('-')) k += SSH_VALUE_OPTIONS.has(args[k]) ? 2 : 1;
    return args.slice(k + 1).join(' ') || null; // args[k] is the host
  }
  if (SHELLS.has(name)) {
    const k = args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a));
    return k >= 0 && k + 1 < args.length ? args[k + 1] : null;
  }
  if (name === 'eval') return args.join(' ');
  return null;
}

const operands = args => args.filter(a => !a.startsWith('-') && !a.startsWith('+'));

function psRule(args) {
  // ps shows a command line unless every column comes from -o lists without a command column.
  // One exception (AGENTS.md, Secrets): a command column for one process that `-p <pid>` selects.
  const columns = [], pids = [];
  let formatFlags = false, otherSelect = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const bsd = k === 0 && !a.startsWith('-');
    if (!a.startsWith('-') && !bsd) { otherSelect = true; continue; } // a bare word: BSD flags or a pid list
    if (a === '--format' || a === '-o' || a === 'o') { columns.push(args[++k] ?? ''); continue; }
    if (a.startsWith('--format=')) { columns.push(a.slice(9)); continue; }
    if (a.startsWith('--')) continue;
    const flags = bsd ? a : a.slice(1);
    const o = flags.indexOf('o');
    if (o >= 0) {
      if (/[fFljuvOsX]/.test(flags.slice(0, o))) formatFlags = true;
      if (/[aAexUGgtqp]/.test(flags.slice(0, o))) otherSelect = true;
      columns.push(o + 1 < flags.length ? flags.slice(o + 1) : (args[++k] ?? ''));
      continue;
    }
    if (/[fFljuvOsX]/.test(flags)) formatFlags = true;
    if (!bsd && /^p\d/.test(flags)) { pids.push(flags.slice(1)); continue; }
    if (/^[pUGgtq]$/.test(flags)) { // a selection value, such as -p 123
      const value = args[++k] ?? '';
      if (flags === 'p') pids.push(value); else otherSelect = true;
      continue;
    }
    if (/[aAexUGgtqp]/.test(flags)) otherSelect = true;
  }
  const names = columns.join(',').split(/[,\s]+/).map(c => c.replace(/=.*$/, '').toLowerCase());
  const oneProcess = pids.length === 1 && /^\d+$/.test(pids[0]) && !otherSelect;
  if (formatFlags || !columns.length || (names.some(c => ['command', 'args', 'cmd'].includes(c)) && !oneProcess)) {
    return deny(`ps here shows process command lines, which can hold secrets. ${SAFE_PROCESS}`);
  }
  return null;
}

/** Restricts checkout-wide changes and asks before a hook bypass. */
function gitRule(args, cwd) {
  let k = 0;
  let bypass = null;
  for (; k < args.length && args[k].startsWith('-'); k++) {
    if ((args[k] === '-c' || args[k] === '--config-env') && HOOKS_PATH.test((args[k + 1] ?? '').replace(/=.*$/, ''))) {
      bypass = ask(`\`git ${args[k]} ${args[k + 1]}\` changes core.hooksPath, so the git hooks do not run.`);
    }
    if (cwd && args[k] === '-C' && args[k + 1]) cwd = resolve(cwd, args[k + 1]);
    if (cwd && args[k].startsWith('-C') && args[k].length > 2) cwd = resolve(cwd, args[k].slice(2));
    if (GIT_VALUE_OPTIONS.has(args[k])) k++;
  }
  const sub = args[k];
  const subArgs = args.slice(k + 1);
  if (sub === 'checkout' && subArgs[0] === 'main' && subArgs[1] === '--' && subArgs[2] === '.') {
    return deny('Open main in a separate worktree. Checking out its whole tree here replaces branch files.');
  }
  if (subArgs.includes('--no-verify')) bypass ??= ask(`\`git ${sub} --no-verify\` skips the git hooks.`);
  if (sub === 'commit') {
    let all = false;
    for (let j = 0; j < subArgs.length; j++) {
      const a = subArgs[j];
      if (a === '--') break;
      if (COMMIT_VALUE_OPTIONS.has(a)) { j++; continue; }
      if (a === '--all') all = true;
      if (!/^-[^-]/.test(a)) continue;
      for (let c = 1; c < a.length; c++) {
        if (a[c] === 'a') all = true;
        if (a[c] === 'n') bypass ??= ask('`git commit -n` skips the git hooks.');
        if (a[c] === 'S') break; // The optional signing key must be attached.
        if (COMMIT_VALUE_FLAGS.includes(a[c])) { if (c === a.length - 1) j++; break; }
      }
    }
    if (all && cwd && inMainCheckout(cwd)) {
      return deny('Stage the intended files with `git add -- <files>`, then use `git commit` in the main checkout.');
    }
  }
  if (bypass) return bypass;
  if (sub === 'config') {
    const key = subArgs.findIndex(a => HOOKS_PATH.test(a));
    if (key < 0) return null;
    const read = subArgs.some(a => ['--get', '--get-all', '--get-regexp', 'get', '--list', '-l', 'list'].includes(a))
      || (key === subArgs.length - 1 && !subArgs.some(a => ['--unset', '--unset-all', 'unset', 'set', '--add', '--replace-all'].includes(a)));
    if (!read) return ask('This changes core.hooksPath, so the git hooks can stop running.');
  }
  return null;
}

/** Commands that change production, DNS or the pages site, or skip the git hooks. Else null. */
function askRule(name, rest, words, cwd) {
  const all = rest.slice(1);
  if (/^vercel(@.*)?$/.test(name)) return ask('vercel can change the production site, its domains or its environment.');
  if (name === 'psql') return ask('psql can change the production database.');
  if (/^supabase(@.*)?$/.test(name)) return ask('supabase can change the production database or project.');
  if (rest.some(w => /^deploy(\.sh)?$/.test(basename(w))) && all.some(a => a === '--publish' || a.startsWith('--publish='))) {
    return ask('The deploy script with --publish puts a build on the live site.');
  }
  if (name === 'gh') {
    const w = all.indexOf('workflow');
    if (w >= 0 && all.slice(w + 1).find(a => !a.startsWith('-')) === 'run') {
      return ask('gh workflow run starts a GitHub workflow, such as the pages deploy.');
    }
  }
  if (name === 'git') {
    const result = gitRule(all, cwd);
    if (result) return result;
  }
  if (words.some(w => /^GIT_CONFIG_(KEY_\d+|PARAMETERS)=/.test(w) && /core\.hookspath/i.test(w))) {
    return ask('A GIT_CONFIG variable changes core.hooksPath, so the git hooks can stop running.');
  }
  return null;
}

function checkCommand({ words, redirects }, cwd, depth) {
  const proc = [...words, ...redirects.map(r => r.target)].find(w => PROC_FILE.test(w));
  if (proc) return deny(`${proc} holds a process environment or command line. ${SAFE_PROCESS}`);
  const input = redirects.find(r => r.op === '<' && SECRET_PATH.test(r.target));
  if (input) {
    return deny(`This sends the secret file ${input.target} into a command. Let the tool read the file itself, or test it with \`test -s "${input.target}"\`.`);
  }

  const porkbun = [...words, ...redirects.map(r => r.target)].some(w => PORKBUN_API.test(w));
  const porkbunAsk = porkbun ? ask('This calls the Porkbun API, which can change DNS for the domain.') : null;

  const rest = unwrap(words);
  if (!rest.length) return porkbunAsk ?? askRule('', rest, words);
  const name = basename(rest[0]);
  const args = rest.slice(1);

  const inner = innerLine(name, args);
  if (inner !== null) return strongest(decideLine(inner, name === 'ssh' ? null : cwd, depth + 1), porkbunAsk);

  if (vitest(name) || (/^(?:node(?:js)?|tsx)$/.test(name) && runsNodeTests(args))) {
    return deny('Run tests with `npm test`. To select a file, set `KINGDOWN_TEST_FILE=<file>` before that command.');
  }
  if ((name === 'sed' || name === 'perl') && args.some(arg => /^-[a-zA-Z]*i/.test(arg)) &&
      args.some(arg => /(?:^|\/)src\//.test(arg))) {
    return deny('Use a patch to edit files under src/. In-place replacements can affect files outside the intended edit.');
  }

  switch (name) {
    case 'printenv':
      return deny(`printenv prints environment values, which can hold secrets. ${SAFE_ENV}`);
    case 'env':
      return deny(`Bare env prints every environment value, which can hold secrets. ${SAFE_ENV}`);
    case 'export': case 'set': case 'declare': case 'typeset': case 'readonly':
      if (operands(args).length === 0 && (name !== 'set' || args.length === 0)) {
        return deny(`\`${rest.join(' ')}\` prints every variable, which can hold secrets. ${SAFE_ENV}`);
      }
      return null;
    case 'pgrep':
      if (words.includes('while') || words.includes('until')) {
        return deny('Use the job log and exit status to track completion. Avoid a loop that polls for a process name.');
      }
      if (args.some(a => /^-[a-zA-Z]*[la]/.test(a) || a === '--list-name' || a === '--list-full')) {
        return deny(`pgrep with -l or -a prints process command lines, which can hold secrets. Use \`pgrep -x <name>\` for the PID only.`);
      }
      return null;
    case 'ps':
      return psRule(args);
    case 'pkill': case 'killall':
      return deny('Stop the intended process with `kill <PID>`. Use `pgrep -x <name>` to find its PID if needed.');
    case 'npm': {
      const target = cwd && npmInstallTarget(args, cwd);
      if (target) {
        return deny(`node_modules in ${target.cwd} is a link to a shared folder. Remove the link before you install a private copy. The worktree helper is \`wt add <path>\`.`);
      }
      break;
    }
  }
  if (READERS.has(name)) {
    const secret = args.find(a => SECRET_PATH.test(a));
    if (secret) {
      return deny(`${name} would send the secret file ${secret} to the transcript. Let the tool read the file itself, or test it with \`test -s "${secret}"\`.`);
    }
  }
  return strongest(porkbunAsk, askRule(name, rest, words, cwd));
}

/** deny is stronger than ask, and ask is stronger than a pass (null). */
const strongest = (a, b) => (a?.decision === 'deny' ? a : b?.decision === 'deny' ? b : a ?? b);

function isLink(path) {
  try { return lstatSync(path).isSymbolicLink(); } catch { return false; }
}

function decideLine(line, cwd, depth) {
  let result = null;
  for (const command of parse(line, depth)) {
    result = strongest(result, checkCommand(command, cwd, depth));
    if (result?.decision === 'deny') return result;
    const [name, dir] = command.words;
    if (cwd && name === 'cd' && dir) {
      const next = resolve(cwd, dir);
      if (statSync(next, { throwIfNoEntry: false })?.isDirectory()) cwd = next;
    }
  }
  return result;
}

/** In a mode with no prompt, an ask becomes a deny that tells the agent to ask the owner. */
function forMode(result, mode) {
  if (result?.decision !== 'ask' || !NO_PROMPT_MODES.has(mode)) return result;
  return deny(`${result.reason} In ${mode} mode a hook ask can pass with no prompt, so the gate refuses it: ask the owner in chat.`);
}

/**
 * The pure decision. In: the command line, the working folder and the permission mode.
 * Out: { decision, reason } or null for a pass.
 */
export function decide({ command, cwd, mode }) {
  if (typeof command !== 'string') throw new TypeError(`command is ${typeof command}, not a string`);
  if (typeof cwd !== 'string') throw new TypeError(`cwd is ${typeof cwd}, not a string`);
  return forMode(decideLine(command, cwd, 0), mode);
}

// ---------------------------------------------------------------- browser sites

// Production and dashboard sites, each with its sub-domains. The gate matches the host, not the URL text.
const SITES = [
  /(^|\.)kingdown\.dev$/, /(^|\.)kingdown[^.]*\.vercel\.app$/, /(^|\.)vercel\.com$/,
  /(^|\.)supabase\.com$/, /(^|\.)supabase\.co$/, /(^|\.)porkbun\.com$/,
];
// Schemes with no "//". Other text with no scheme is a host, because the browser tools add https://.
const NO_SLASH_SCHEMES = /^(about|blob|data|file|javascript|mailto|view-source):/i;

/** The host that a browser tool opens for `url`. It throws on a URL that does not parse. */
function hostOf(url) {
  if (typeof url !== 'string') throw new TypeError(`url is ${url === null ? 'null' : typeof url}, not a string`);
  const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || NO_SLASH_SCHEMES.test(url) ? url : `https://${url}`);
  if (parsed.protocol === 'view-source:') return hostOf(url.slice('view-source:'.length));
  return parsed.hostname.replace(/\.$/, '');
}

/** A JSON text becomes its value, because a model can send a list as text. */
function fromJson(value) {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

/** Each url value in the tool input, also in the steps of a batch. */
function urlsIn(value, depth = 0, found = []) {
  if (depth > MAX_DEPTH) throw new Error('the tool input nests too deep');
  value = fromJson(value);
  if (Array.isArray(value)) for (const item of value) urlsIn(item, depth + 1, found);
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'url') found.push(item);
      else urlsIn(item, depth + 1, found);
    }
  }
  return found;
}

/**
 * The pure decision for a browser tool. In: the tool name, its input and the permission mode.
 * Out: { decision, reason } or null for a pass.
 */
export function decideBrowser({ tool, input, mode }) {
  if (tool.endsWith('__browser_batch') && !Array.isArray(fromJson(input.actions))) {
    throw new Error('the batch has no actions list');
  }
  const urls = urlsIn(input);
  if (urls.some(url => typeof url === 'string' && /^(?:view-source:)*file:/i.test(url.trim()))) {
    return deny('Serve the page over HTTP and open its localhost URL.');
  }
  for (const url of urls) {
    const host = hostOf(url);
    if (SITES.some(site => site.test(host))) {
      return forMode(ask(`${host} is a production or dashboard site. A browser there can act with the owner's sign-in, so it opens only on the owner's yes.`), mode);
    }
  }
  return null;
}

// ---------------------------------------------------------------- hook wrapper

const output = (decision, reason, mode) => {
  const result = forMode({ decision, reason }, mode);
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: result.decision, permissionDecisionReason: result.reason },
  });
};

/** Hook JSON text in; PreToolUse JSON text out, or '' for a pass. */
export function hook(stdin) {
  let input;
  try { input = JSON.parse(stdin); } catch (error) {
    return output('ask', `Tool gate fault: the hook input is not JSON (${error.message}).`);
  }
  const mode = input?.permission_mode;
  if (!input || typeof input.tool_input !== 'object' || input.tool_input === null) {
    return output('ask', 'Tool gate fault: the hook input has no tool_input.', mode);
  }
  const bash = input.tool_name === 'Bash';
  try {
    const result = bash
      ? decide({ command: input.tool_input.command, cwd: input.cwd ?? process.cwd(), mode })
      : decideBrowser({ tool: String(input.tool_name ?? ''), input: input.tool_input, mode });
    return result ? output(result.decision, `Tool gate: ${result.reason}`) : '';
  } catch (error) {
    return output('ask', `Tool gate fault: ${error.message}. Check the ${bash ? 'command' : 'URL'} by hand.`, mode);
  }
}

// Run as the hook: always exit 0, because another exit code lets the call through.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let text;
  try { text = hook(readFileSync(0, 'utf8')); } catch (error) {
    text = output('ask', `Tool gate fault: ${error.message}. Check the command by hand.`);
  }
  if (text) process.stdout.write(`${text}\n`);
}

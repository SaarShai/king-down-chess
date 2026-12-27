/** The page of a puzzle that starts with a choice (boards.ts): `?moment=<id>`. A playtest page; the game does not know it. */
import '../../interface/pixel/fonts.css';
import './page.css';
import { mountBoard, type Board } from '../../interface/board-api';
import { gameLayout, type Box } from '../../interface/play/layout';
import { cardLine, kingLabel, pieces, powerLines } from '../../interface/play/texts';
import { sideWords } from '../../interface/play/side-words';
import { cardName, POWER_NAME } from '../../powers-ui';
import { findKing, sqName, typeOf, type Move } from '../../rules/engine';
import { placeGuard, TRIALS, trialGame, type Trial } from './boards';

const id = new URLSearchParams(location.search).get('moment') ?? '', trial: Trial = TRIALS[id] ?? TRIALS['guard-one'];
const root = document.querySelector<HTMLElement>('#trial')!, base = import.meta.env.BASE_URL;
const tell = (message: object) => { if (parent !== window) parent.postMessage({ kit: 1, moment: id, ...message }, '*'); };
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const node = <T extends keyof HTMLElementTagNameMap>(tag: T, name = '', text = '') => { const e = document.createElement(tag); e.className = name; e.textContent = text; return e; };

const WORDS = {
  guard: ['Put the Guard down', 'The Bot has three checkmates. One square stops them all.'],
  tear: ['Tear up one card', 'You want checkmate this turn. The Bot can answer with these three cards.'],
  king: ['Which king gets out?', 'You are in checkmate. One of these kings turns it round.'],
} as const;
const [title, task] = WORDS[trial.kind];
// The names play-game, play-board and play-board-host bring the sunset of the board (Landscape.css).
const table = node('div', 'play-board'), stand = node('div', 'play-board-host'), wood = node('div', 'trial-wood');
const paper = node('section', 'trial-paper'), words = node('div', 'trial-words'), head = node('h1', '', title), line = node('p', 'trial-line', task), tray = node('div', 'trial-tray'), foot = node('div', 'trial-foot');
line.setAttribute('role', 'status');
root.className = 'play-game'; root.dataset.kind = trial.kind;
table.append(stand); words.append(head, line); paper.append(words); root.replaceChildren(table, wood, paper, tray, foot);

/** Each part stands where a normal puzzle has it: the task on the scroll, the three choices on the place of the cards. */
function layout() {
  const l = gameLayout(root.clientWidth, root.clientHeight, trial.kind === 'guard' ? 'pieces' : 'cards', 2, 0, false), t = l.table!, wide = l.kind === 'rail';
  const place = (part: HTMLElement, { x, y, w, h }: Box) => Object.assign(part.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  Object.assign(root.dataset, { layout: wide ? 'wide' : 'portrait', form: l.form });
  for (const [name, value] of Object.entries({ board: l.board, 'board-x': l.boardX, 'board-y': l.boardY })) root.style.setProperty(`--${name}`, `${value}px`);
  // No king of yours stands beside the scroll here, so it is as wide as the cards.
  const scroll = t.hand.h ? { ...t.paper, x: t.hand.x, w: t.hand.w } : t.paper, end = t.hand.h ? t.wait.y + t.wait.h : scroll.y + scroll.h;
  place(wood, wide ? { x: scroll.x - 14, y: scroll.y - 14, w: scroll.w + 28, h: end - scroll.y + 28 } : { x: 0, y: t.top, w: l.W, h: l.H - t.top });
  place(paper, scroll); place(tray, t.hand); place(foot, t.wait);
}
layout(); new ResizeObserver(layout).observe(root);

let game = trialGame(trial), busy = true, tries = 0;
// `a`: the figures stand from the first picture. The opening of a match lets the crowns land last.
const still = { quiet: true, plainMarks: true, daylight: true, engine: 'pixel', intro: 'a' } as const;
const started = performance.now(), board: Board = mountBoard(stand, square => { void tap(square); }, still);
board.setPosition(game.pos, game.context);
await board.ready();
busy = false; tell({ type: 'ready' });

const over = (what: string) => { const ms = Math.round(performance.now() - started); tell({ type: 'stat', wrong: tries, undo: 0, longest: ms, ms }); tell({ type: 'over', what }); };
const say = (text: string, kind = '', name: string = title) => { head.textContent = name; line.textContent = text; line.dataset.kind = kind; };

/** The same board once more. The board keeps a mated King on the floor, so for one frame it gets a king who is not in checkmate. */
const again = () => {
  const free = trial.kind === 'king' && trial.kings.map(k => trialGame(trial, k)).find(g => g.status !== 'checkmate');
  if (free) board.setPosition(free.pos, free.context);
  board.setPosition(game.pos, game.context); say(task); busy = false;
};

/** What the Bot's checkmate does, in one short line. */
function mateLine(before: typeof game.pos, m: Move): string {
  const name = (square: number) => pieces[typeOf(before.board[square])].name;
  return `Their ${name(m.from)} ${m.captures.length ? `captures on ${sqName(m.captures.at(-1)!)}` : `goes to ${sqName(m.to)}`}: checkmate.`;
}

async function tap(square: number) {
  if (trial.kind !== 'guard' || busy) return;
  const put = placeGuard(game, square);
  if (!put) return;
  busy = true; paper.classList.add('empty');
  const after = game.context.makeMove(game.pos, put.move);
  board.setPosition(after, game.context); board.highlight({ last: [square] } as never);
  // Each try shows another checkmate when more than one is left.
  const mate = put.mates[tries % put.mates.length];
  if (!mate) {
    say('The Bot has no checkmate left.', 'won'); board.rally?.(new Map([[square, 0]]));
    over('solved'); return;
  }
  tries++; await wait(420);
  const end = game.context.makeMove(after, mate);
  say(mateLine(after, mate), 'lost');
  await board.play(mate, end);
  await board.play({ kind: 'fall', square: findKing(end.board, 0) });
  await wait(1700);
  again(); paper.classList.remove('empty');
}

/** Three things to choose from. A tap shows one; only the wide button chooses it. */
function choices(all: { id: string; name: string; rule: string; art: string }[], verb: (name: string) => string, choose: (index: number) => void) {
  const go = node('button', 'trial-go', verb(''));
  go.disabled = true; let now = -1;
  const buttons = all.map((x, i) => {
    const b = node('button', 'trial-choice'), art = node('img'); art.src = `${base}ui/${x.art}.webp`; art.alt = '';
    b.append(art, node('strong', '', x.name)); b.setAttribute('aria-pressed', 'false');
    b.onclick = () => { if (busy) return; now = i; buttons.forEach(o => o.setAttribute('aria-pressed', String(o === b))); say(x.rule, '', x.name); go.textContent = verb(x.name); go.disabled = false; };
    return b;
  });
  go.onclick = () => { if (!busy && now >= 0) choose(now); };
  tray.replaceChildren(...buttons); foot.replaceChildren(go);
  // A tap on the scroll brings the task back.
  paper.onclick = () => { if (!busy) say(task); };
  return { buttons, go };
}
/** The turn itself is a normal puzzle on the game's own board. */
const turn = (name: string) => { tell({ type: 'stat', wrong: tries, undo: 0, longest: 0, ms: 0 }); location.replace(`${base}?build=4&moment=${id}-${name}&from=${id}`); };

if (trial.kind === 'guard') {
  const art = node('img', 'trial-guard'); art.src = `${base}ui/pixel/guard-w.webp`; art.alt = 'Your Guard';
  paper.prepend(art); words.append(node('p', 'trial-rule', 'Tap an empty square. Only a king can capture the Guard.'));
} else if (trial.kind === 'tear') {
  const short: Partial<Record<string, string>> = { Vault: 'hop' };
  const { buttons } = choices(trial.cards.map(card => ({ id: card, name: cardName(card), rule: sideWords(cardLine(card), 'Black'), art: `pixel-art/card-${card.toLowerCase()}` })), name => name ? `Tear up ${name}` : 'Tear up', async i => {
    busy = true; buttons[i].classList.add('torn'); await wait(650); turn(short[trial.cards[i]] ?? trial.cards[i].toLowerCase());
  });
} else {
  const word: Partial<Record<string, string>> = { Mud: 'earth', Stratus: 'sky' };
  const { buttons } = choices(trial.kings.map(([king, power]) => ({ id: king, name: kingLabel(king, 0), rule: `${POWER_NAME[power]}: ${powerLines[power]}`, art: `pixel/king-${king.toLowerCase()}-w` })), name => name ? `Choose the ${name}` : 'Choose', async i => {
    busy = true;
    const next = trialGame(trial, trial.kings[i]); board.setPosition(next.pos, next.context);
    if (next.status !== 'checkmate') { await wait(700); turn(word[trial.kings[i][0]] ?? trial.kings[i][0].toLowerCase()); return; }
    tries++; await wait(500); say('Still checkmate.', 'lost');
    await board.play({ kind: 'fall', square: findKing(next.pos.board, 0) });
    await wait(1500); buttons[i].disabled = true; buttons[i].setAttribute('aria-pressed', 'false');
    again();
  });
}

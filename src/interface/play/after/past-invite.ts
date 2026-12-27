import './past-invite.css';
import { around } from '../page/around';
import { ready, write } from '../page/letters';

/** An old invitation (Saar, 26 December: qm1-03): the letter with the broken seal on its table. One line, one thing to do, and the way out.
 * It is drawn for the window of the hall, one dot for one CSS pixel. The heading and the buttons are real. */
const SCENE = '/ui/lands/sword/cloth/invite.webp';
export function pastInvite({ title, invite, close, onInvite, onClose }: { title: string; invite: string; close: string; onInvite(): void; onClose(): void }): HTMLElement {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, words = '') => { const made = document.createElement(tag); made.className = css; made.textContent = words; return made; };
  const page = make('section', 'past-invite'), canvas = make('canvas', 'past-invite-art'), pen = canvas.getContext('2d')!, head = make('h1', 'past-invite-title', title), go = make('button', 'past-invite-go', invite), out = make('button', 'past-invite-close'), scene = new Image();
  canvas.width = 718; canvas.height = 937; canvas.ariaHidden = 'true'; head.id = 'past-invite-title'; head.tabIndex = -1; page.setAttribute('aria-labelledby', head.id); go.type = out.type = 'button'; out.setAttribute('aria-label', close);
  go.addEventListener('click', onInvite); out.addEventListener('click', onClose);
  const draw = (dip = 0) => {
    pen.drawImage(scene, 0, 0); write(pen, title, { size: 32, tone: '#2b1825', x: 359, y: 593 });
    const { x, w } = write(pen, invite, { size: 28, tone: ['#ffefbe', '#ffc348'], edge: '#110c18', x: 359, y: 776 + dip }); pen.fillStyle = '#ffce73'; pen.fillRect(x, 799 + dip, w, 2);
  };
  // The picture and its words come together.
  scene.src = SCENE; void Promise.all([ready(), scene.decode()]).then(() => { page.style.setProperty('--around', around(scene)); draw(); page.dataset.ready = ''; go.addEventListener('pointerdown', () => draw(2)); for (const type of ['pointerup', 'pointercancel', 'pointerleave']) go.addEventListener(type, () => draw()); }, () => { page.dataset.plain = ''; });
  page.append(canvas, head, out, go); return page;
}

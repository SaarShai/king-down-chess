import { feedbackTitle, type IdeaKind } from '../../../ideas/feature';
import { draftFor, keepDraft, offlineNote, sendIdea } from '../../../ideas/client';
import { messageProblem } from '../../../ideas/message';
import { chevron } from '../field-guide/draw';
import type { View } from '../page/frame';
import { inscribe, isReady, ready, wrap } from '../page/letters';
import './scroll.css';

export const ideaTitle = (kind: IdeaKind) => kind === 'feedback' ? feedbackTitle : `Your ${kind}`;

/** The page uses CSS zoom. Work in visible pixels, then convert to the painter's dots.
 * Keep the top of the paper still while the box can shrink. Pan only the minimum
 * necessary on short phones. iOS can scroll the visual viewport as well as resize it. */
function followKeyboard(form: HTMLElement) {
  const viewport = window.visualViewport, page = form.closest<HTMLElement>('.look-page, .idea-panel');
  if (!viewport || !page) return;
  const original = form.getBoundingClientRect(), scale = original.width / form.offsetWidth;
  const fit = () => {
    const bottom = viewport.offsetTop + viewport.height - 10;
    const top = Math.max(viewport.offsetTop + 8, Math.min(original.top, bottom - 288));
    page.style.translate = `0 ${(top - original.top) / scale}px`;
    form.style.height = `${Math.min(original.height, bottom - top) / scale}px`;
    form.toggleAttribute('data-short', bottom - top < 390);
  };
  const stop = () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
    page.style.removeProperty('translate');
    form.style.removeProperty('height');
    form.removeAttribute('data-short');
    observer.disconnect();
    page.removeEventListener('close', stop);
    form.removeEventListener('focusout', stop);
  };
  const observer = new MutationObserver(() => { if (!form.isConnected || !form.contains(document.activeElement)) stop(); });
  observer.observe(page.parentElement ?? page, { childList: true, subtree: true });
  page.addEventListener('close', stop, { once: true });
  form.addEventListener('focusout', stop, { once: true });
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  fit();
}

export function ideaForm(kind: IdeaKind, phone?: boolean): HTMLElement {
  const form = document.createElement('form'), title = document.createElement('h2'), question = document.createElement('label');
  const field = document.createElement('textarea'), note = document.createElement('p'), send = document.createElement('button');
  form.className = 'idea-form';
  const plain = phone === undefined, width = plain ? 226 : phone ? 390 : 460;
  const prompt = kind === 'feedback'
    ? 'Suggest a piece, a king, a card, a rule, a mode or a feature. Or tell us what went wrong.'
    : 'What does it do?';
  question.htmlFor = field.id = 'idea-message';
  note.id = 'idea-note';
  note.role = 'status';
  const hint = 'Leave out names, links and personal details.';
  // Only fixed game copy goes through the Guide's letter cutter. The player's
  // message stays native text, including scripts the Guide does not contain.
  let status = hint;
  const say = (message: string) => {
    if (message === status && note.hasAttribute('data-cut')) return;
    status = message;
    const size = plain ? 16 : phone ? 22 : 18;
    const lines = phone && message === hint ? ['Leave out names, links', 'and personal details.'] : undefined;
    if (isReady()) inscribe(note, lines ?? wrap(message, size, width), { size, step: size + 5, tone: '#59444b', edge: false });
    else note.textContent = message;
  };
  const action = (busy: boolean) => {
    const label = busy ? 'Sending…' : 'Send';
    if (isReady()) inscribe(send, label, { size: phone ? 26 : 20, tone: 'sun' });
    else send.textContent = label;
  };
  const headings = () => {
    const size = plain ? 16 : phone ? 24 : 20;
    inscribe(title, ideaTitle(kind), { size: plain ? 22 : phone ? 34 : 32, tone: '#2b1825', edge: false });
    const lines = phone && kind === 'feedback'
      ? ['Suggest a piece, a king, a card,', 'a rule, a mode or a feature.', 'Or tell us what went wrong.']
      : wrap(prompt, size, width);
    inscribe(question, lines, { size, step: size + 7, tone: '#2b1825', edge: false });
    action(send.disabled);
    say(status);
  };
  if (isReady()) headings();
  else {
    title.textContent = ideaTitle(kind);
    question.textContent = prompt;
    send.textContent = 'Send';
    void ready().then(headings).catch(() => { /* Keep the readable offline copy. */ });
  }
  const update = () => say((field.value && messageProblem(field.value)) || (field.value && !navigator.onLine ? offlineNote : hint));
  field.value = draftFor(kind)?.message ?? '';
  update();
  field.addEventListener('input', () => { keepDraft(kind, field.value); update(); });
  field.setAttribute('aria-describedby', note.id);
  field.autocomplete = 'off';
  // Pixel type snaps to fixed sizes. Keep the editable text at 16 visible pixels.
  field.dataset.pxt = 'no';
  field.addEventListener('focus', () => followKeyboard(form));
  // Keep the keyboard up through pointer release so the tap still lands on Send.
  send.addEventListener('pointerdown', event => { if (document.activeElement === field) event.preventDefault(); });
  send.type = 'submit';
  form.append(title, question, field, note, send);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (send.disabled || form.hasAttribute('data-sent')) return;
    send.disabled = field.readOnly = true;
    action(true);
    try {
      const issue = await sendIdea(kind, field.value);
      if (issue) { say(issue); return; }
      const message = document.createElement('blockquote'), seal = document.createElement('span');
      message.dataset.pxt = 'no';
      message.textContent = field.value.trim();
      message.tabIndex = 0;
      seal.className = 'idea-seal';
      seal.ariaHidden = 'true';
      field.value = '';
      status = 'Sent. Thank you.';
      if (isReady()) inscribe(note, status, { size: plain ? 18 : phone ? 26 : 22, tone: '#2b1825', edge: false });
      else note.textContent = status;
      form.replaceChildren(title, message, seal, note);
      form.dataset.sent = '';
      note.tabIndex = -1;
      note.focus({ preventScroll: true });
    } finally {
      send.disabled = field.readOnly = false;
      action(false);
    }
  });
  return form;
}

export function feedbackView(phone: boolean, back: () => void): View {
  return {
    phone, scene: `/ui/lands/guide/${phone ? 'phone/' : ''}page.webp`,
    keys: [{ id: 'back', text: 'Settings', at: phone ? [12, 77, 176, 78] : [22, 14, 150, 60],
      word: { x: phone ? 46 : 60, y: phone ? 112 : 44, size: phone ? 26 : 20, anchor: 0, tone: 'cream' }, press: back }],
    paint(pen) { chevron(pen, phone ? 30 : 44, phone ? 112 : 44, -1, 7, '#d4e1f9'); },
    parts: [ideaForm('feedback', phone)],
  };
}

import type { guidePage as Page } from './guide';
import { button } from '../ui/kit.js';
import { text } from './texts';

let guide: typeof import('./field-guide/page') | undefined;
export const closeGuidePanel = () => guide?.closeGuidePanel();

/** Keep the shell and its Back action usable while the book loads. */
export const guidePage: typeof Page = (...args) => {
  if (guide) return guide.fieldGuide(...args);
  const [, , go, , options] = args;
  const target = options?.backLabel ?? text.homeLabel;
  const back = button(target, { icon: 'back', onPress: options?.onBack ?? (() => go()) });
  back.className = 'guide-back';
  back.setAttribute('aria-label', text.backTo(target));
  const title = document.createElement('h1');
  title.textContent = text.guide;
  title.tabIndex = -1;
  const top = document.createElement('div');
  top.className = 'guide-top';
  top.append(back, title);
  const head = document.createElement('header');
  head.className = 'guide-head';
  head.append(top);
  const page = document.createElement('section');
  page.className = 'shell-page guide-page';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const load = () => {
    status.textContent = 'Opening Field Guide…';
    page.replaceChildren(head, status);
    void import('./field-guide/page').then(module => {
      guide = module;
      if (page.isConnected) page.replaceWith(module.fieldGuide(...args));
    }).catch(() => {
      if (!page.isConnected) return;
      status.textContent = 'The Field Guide could not open.';
      const retry = button('Try again', { onPress: load });
      page.replaceChildren(head, status, retry);
    });
  };
  load();
  return page;
};

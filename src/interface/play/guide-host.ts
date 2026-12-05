import type { guidePage as Page } from './guide';

let guide: typeof import('./field-guide/page') | undefined;
export const closeGuidePanel = () => guide?.closeGuidePanel();

/** Keep the shell and its Back action usable while the book loads. */
export const guidePage: typeof Page = (...args) => {
  if (guide) return guide.fieldGuide(...args);
  const page = document.createElement('section');
  const status = document.createElement('p');
  status.textContent = 'Opening Field Guide…';
  status.setAttribute('role', 'status');
  page.append(status);
  const load = () => {
    void import('./field-guide/page').then(module => {
      guide = module;
      if (page.isConnected) page.replaceWith(module.fieldGuide(...args));
    }).catch(() => {
      if (!page.isConnected) return;
      status.textContent = 'The Field Guide could not open.';
      const retry = document.createElement('button');
      retry.textContent = 'Try again';
      retry.onclick = load;
      page.replaceChildren(status, retry);
    });
  };
  load();
  return page;
};

/** In the page: text that a clipping box cuts, and words that break over two lines. A scroll box can show its text. */
export function cutText() {
  const out = [], modal = window.playSceneModal?.(), walk = document.createTreeWalker(modal ?? document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  const name = node => `${node.tagName.toLowerCase()}${node.className && typeof node.className === 'string' ? `.${node.className.trim().split(/\s+/).join('.')}` : ''}`;
  textNodes: for (let text; (text = walk.nextNode());) {
    const host = text.parentElement, words = text.textContent.trim();
    if (!words || host.closest('[inert], [aria-hidden="true"], script, style') || modal && !modal.contains(host) || !host.checkVisibility({ visibilityProperty: true })) continue;
    range.selectNodeContents(text);
    // Each line, less a quarter of its height at the top and the bottom: a tall font box may pass its line box.
    let lines = [...range.getClientRects()].filter(r => r.width >= 2 && r.height >= 2).map(r => ({ left: r.left, right: r.right, top: r.top + r.height / 4, bottom: r.bottom - r.height / 4 }));
    if (!lines.length) continue;
    for (let node = host; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node), edge = node.getBoundingClientRect();
      if (style.clipPath === 'inset(50%)') continue textNodes; // nothing of it is on the screen: words for a screen reader
      if (edge.width <= 2 || edge.height <= 2) break; // a text for screen readers only
      if (/auto|scroll/.test(style.overflowX + style.overflowY)) { lines = [edge]; continue; }
      // A scroll shows a long turn in two lines at most; the button's name holds it in full.
      if (node.matches('.scroll-words')) { lines = [edge]; continue; }
      // A Home game row, the "Next game" button and the head of a match cut a long name on one line with "…" on purpose; the row text, the button's name and the last action hold it in full.
      if (node.matches('.home-game-row > strong, .next-name, .play-opponent-name') && style.textOverflow === 'ellipsis' && style.whiteSpace === 'nowrap') { lines = [edge]; continue; }
      // A box that draws an ellipsis cuts its text at the first part of a pixel.
      const slack = style.textOverflow === 'ellipsis' ? .05 : 1;
      if (/hidden|clip/.test(style.overflowX + style.overflowY) && lines.some(box => box.left < edge.left - slack || box.right > edge.right + slack || box.top < edge.top - 1 || box.bottom > edge.bottom + 1)) { out.push(`text "${words.slice(0, 40)}" is cut by ${name(node)}`); break; }
    }
    // The browser can wrap at a hyphen. Check the parts between legal breaks.
    for (const word of text.textContent.matchAll(/[^\s\u00ad\u2010-]+/g)) {
      range.setStart(text, word.index); range.setEnd(text, word.index + word[0].length);
      if (new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top / 4))).size > 1) {
        const king = host.closest('.king-block')?.getAttribute('aria-label');
        out.push(`word "${word[0]}" breaks over two lines in ${name(host)}${king ? ` (${king})` : ''}`);
      }
    }
  }
  return out;
}

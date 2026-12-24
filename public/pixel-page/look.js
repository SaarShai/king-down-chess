// A page of text wears the look of the game: Pixel, unless this device chose another board style.
try { if ((localStorage.getItem('kingdown.board-style') || 'pixel') === 'pixel') document.documentElement.dataset.gui = 'pixel'; } catch { /* no storage: the page stays as it is */ }

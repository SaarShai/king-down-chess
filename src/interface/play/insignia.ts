/** Small line drawings for the table. Each lives beside text, or inside a named control. */
const paths = {
  lock: 'M6 10h12l1 1v9l-1 1H6l-1-1v-9ZM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  names: 'M2 12Q6 5 12 5T22 12Q18 19 12 19T2 12ZM15.25 12a3.25 3.25 0 1 1-6.5 0 3.25 3.25 0 1 1 6.5 0Z',
  crown: 'M3 6l5 5 4-7 4 7 5-5-2 11H5L3 6ZM6 20h12 M12 12v1',
  bot: 'M8 5V2m8 3V2M5 7l3-2h8l3 2v10l-5 4h-4l-5-4V7ZM5 9l5 2v4m9-6-5 2v4M12 5v2',
  setup: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  duel: 'M4 3l4 1 11 12-3 3L4 7 4 3ZM14 20l6-6m-2 4 3 3M5 16l3-3m5-5 4-4 4-1-1 4-4 4M4 14l6 6M3 21l6-6',
  calendar: 'M5 5h14l2 2v12l-2 2H5l-2-2V7l2-2ZM7 3v4m10-4v4M3 10h18m-9 2 1.3 2.5L16 16l-2.7 1L12 20l-1.3-3L8 16l2.7-1.5L12 12Z',
  learn: 'M3 3c0 8 10 8 9 18M3 3c8 0 8 10 18 9M3 3l9 18 9-9L3 3ZM4 20 17 7m-4 0h4v4M4 17v3h3',
  guide: 'M12 7c-2.5-2-6.5-2.5-10-2v14c3.5-.5 7 0 10 2 3-2 6.5-2.5 10-2V5c-3.5-.5-7.5 0-10 2Zm0 0v14M6 9l2 .5M6 13l2 .5M16 9.5l2-.5M16 13.5l2-.5',
  back: 'M4 12h16M11 5l-7 7 7 7',
  next: 'M4 12h16m-7-7 7 7-7 7',
  undo: 'M3 9h11a6 6 0 0 1 0 12H9M9 3 3 9l6 6',
  pause: 'M7 5v14h3V5H7ZM14 5v14h3V5h-3Z',
  home: 'M3 11 12 3l9 8-1 10h-6v-7h-4v7H4L3 11Z',
  share: 'M12 15V2m-5 5 5-5 5 5M5 10H3v11h18V10h-2',
  play: 'M8 5l11 7-11 7V5Z',
  tick: 'M5 12l4.5 4.5L19 7',
  close: 'M5 5l14 14M19 5 5 19',
  clock: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0ZM12 7v5l3 2',
  star: 'M12 2q1 9 10 10-9 1-10 10Q11 13 2 12q9-1 10-10Z',
  person: 'M12 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8ZM4 20v-2c0-6 16-6 16 0v2',
  replay: 'M3 11A9 9 0 1 1 5 18M3 5v6h6m3-4v5l3 2',
  film: 'M10 8l6 4-6 4V8Zm11 4a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  settings: 'm9 3 1-1h4l1 3 2 1 3-.3 2 3.6L20 12l2 2.7-2 3.6-3-.3-2 1-1 3h-4l-1-3-2-1-3 .3-2-3.6L4 12 2 9.3l2-3.6L7 6 9 5V3Zm6.5 9a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
};
const ns = 'http://www.w3.org/2000/svg';
export function mark(key: keyof typeof paths) {
  const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'table-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  path.setAttribute('d', paths[key]);
  svg.append(path);
  return svg;
}

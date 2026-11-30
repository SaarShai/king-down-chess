// The papercraft board build on a phone viewport (<= PHONE_MAX_WIDTH). 2, the default, is the owner's pick of the phone
// board-size bakeoff (2026-11-29): a slim cream lip, coordinates on the corner squares, a 4 px page gutter. ?boardfit=1 is
// the classic cream coordinate frame, for QA. A wider page always draws 1.
export type BoardFit = 1 | 2;

export const boardFitOf = (search = globalThis.location?.search ?? ''): BoardFit =>
  new URLSearchParams(search).get('boardfit') === '1' ? 1 : 2;

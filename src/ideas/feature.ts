/** Private until the first update. No URL or local preference can turn this on. */
export const ideasEnabled = false;
export const ideaKinds = ['piece', 'king', 'card', 'rule', 'feedback'] as const;
export type IdeaKind = typeof ideaKinds[number];
export const ideaLimit = 500;
export const feedbackTitle = 'Ideas & feedback';

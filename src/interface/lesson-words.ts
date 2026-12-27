import wording from './lesson-words.json';

interface LessonText { line: string; second?: string; brief?: string }
const prompts: Readonly<Record<string, LessonText>> = wording;
export const lessonText = (id: string): LessonText | undefined => prompts[id];

// The painted page has one column. Cards share a power's short rule only for identical effects.
export function briefRule(id: string): string | undefined {
  const entry = lessonText(id);
  if (!entry) return;
  const power = /^card\/(Freeze|IceWall|Flight|Sacrifice|Leap)$/.test(id) && lessonText(id.replace('card/', 'power/'));
  return entry.brief || power && power.brief || [entry.line, entry.second].filter(Boolean).join(' ');
}

export const lessonWords = {
  wrong: wording['state/wrong'].line,
  daily: wording['state/daily'].line,
  reply: wording['state/reply'].line,
  answer: wording['state/answer'].line,
  solved: wording['state/solved'].line,
};

/** Match the one-line exercise on the narrow table. Use the full prompt on wider screens. */
export const beastLesson = () => lessonLine('tc-a2-beast-three-in-a-row', 'Mate in 1. A Beast can capture up to 3 times.').slice('Mate in 1. '.length);

export function lessonLine(id: string, compact: string, narrow = typeof window === 'undefined' || !(window.innerWidth > 375)): string {
  return narrow ? compact : lessonText(id)?.line ?? compact;
}

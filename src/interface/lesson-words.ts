import wording from './lesson-words.json';

interface LessonText { line: string; second?: string }
const prompts: Readonly<Record<string, LessonText>> = wording;
export const lessonText = (id: string): LessonText | undefined => prompts[id];

/** Match the one-line exercise on the narrow table. Use the full prompt on wider screens. */
export const beastLesson = () => lessonLine('tc-a2-beast-three-in-a-row', 'Mate in 1. A Beast can capture up to 3 times.').slice('Mate in 1. '.length);

export function lessonLine(id: string, compact: string, narrow = typeof window === 'undefined' || !(window.innerWidth > 375)): string {
  return narrow ? compact : lessonText(id)?.line ?? compact;
}

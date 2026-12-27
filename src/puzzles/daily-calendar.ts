/** The first playable three-puzzle link and v1 save appeared together in PR #495 (5efeda26e). */
export const FIRST_DAILY_DATE = '2026-11-30';

const DAY = 86_400_000;
const first = Date.parse(FIRST_DAILY_DATE + 'T00:00:00Z');
// Use UTC only to subtract calendar labels. Local midnights can be 23 or 25 hours apart.
const civil = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
const key = (time: number) => new Date(time).toISOString().slice(0, 10);

export const dayKey = (date: Date): string => key(civil(date));
export const dailyNumber = (date: Date): number => Math.max(1, 1 + (civil(date) - first) / DAY);
export const dateOfSet = (number: number): string => key(first + (number - 1) * DAY);
export const nextMidnight = (date: Date): number => new Date(date).setHours(24, 0, 0, 0);

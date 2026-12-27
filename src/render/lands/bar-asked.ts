import { lookOf } from './look';
/** The bar of 26 December below a painted board (bar.ts), a trial with `&bar=c`. `&bar=sword` is the bottom that Saar chose after it (sword.ts): it stands in a window of 718 x 937 and on a phone of 390 x 844, and form c everywhere else. */
const asked = (search: string) => lookOf(search).get('bar') ?? '';
export const barAsked = (search: string = globalThis.location?.search ?? ''): boolean => /^(c|sword)$/.test(asked(search));
export const swordAsked = (search: string = globalThis.location?.search ?? ''): boolean => asked(search) === 'sword';

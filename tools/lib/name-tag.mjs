/** Eight letters from an account number, for the made-up names of the checks: a new name may hold at most four digits.
 * They stay in a to f, so the reports still know the tag (plugin-known.mjs). */
export const nameTag = (id, length = 8) => id.replaceAll('-', '').slice(0, length).replace(/\d/g, digit => 'abcdef'[digit % 6]);

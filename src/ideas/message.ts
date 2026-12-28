import { ideaLimit } from './feature';

/** Same refusal before transmission and on the server. Never use a submitted
 * string in an error. Preserve the spelling and spacing of ordinary game text. */
export function messageProblem(input: string): string | undefined {
  if (!input.trim()) return 'Write a message first.';
  if (input.length > ideaLimit * 2 || [...input].length > ideaLimit) return `Use up to ${ideaLimit} characters.`;
  const text = input.normalize('NFKC').toLowerCase();
  if (/[\p{Cc}\p{Cf}\p{Cs}\ufffd]/u.test(text.replace(/[\n\r\t]/g, ''))) return 'Remove hidden characters.';
  // Compare common written and encoded separators without rewriting the stored message.
  const plain = text.replace(/\s+/g, ' ')
    .replace(/%40|&#(?:0*64|x0*40);?|&commat;|\[\s*at\s*\]|\(\s*at\s*\)/gu, '@')
    .replace(/[。｡․]|%2e|&#(?:0*46|x0*2e);?|&period;|\[\s*(?:dot|\.)\s*\]|\(\s*(?:dot|\.)\s*\)/gu, '.');
  const contact = 'Leave out links and contact details.';
  // Links, bare hosts, handles, common disguised addresses and social contacts. A full stop with a space after it ends a
  // sentence, so only endings that are no word of a sentence count there. The number of a move (1.Nf3) is no host.
  const hosts = plain.replace(/(^|[\s(])\d{1,3}\.+(?=(?:[nbrqk][a-h1-8]?)?x?[a-h][1-8])/gu, '$1');
  if (/@|:\s*\/|\/\/|\b(?:https?|mailto|ftp|javascript)\s*:|\b(?:tel|sms|data):\S|\bwww\s*\./u.test(plain)
    || /[\p{L}\p{N}]\s*\.\p{L}{2,}/u.test(hosts)
    || /[\p{L}\p{N}]\s*\.\s*(?:com|org|io|gg|xyz|edu|biz)\b/u.test(plain)
    || /\bdot\s*(?:com|org|net|dev|me|io|co|gg|app|uk|ch|info|xyz|edu|ly|ai|biz|de|fr|us)\b/u.test(plain)
    || /\bat\s+(?!(?:a|the|this|that|each|every|one|my) )[\p{L}\p{N}-]+\s+dot\s+\p{L}{2,}/u.test(plain)
    || /\b(?:e-?mail me|my e-?mail|whatsapp|telegram|discord|snapchat|instagram|tiktok|signal me|call me|text me|dm me|contact me|my (?:address|phone|number(?! of)|handle)|i live at)\b/u.test(plain)
    || /\b\d{1,6} (?:(?!(?:of|on|in|the|a|to|for|at|and|with|its|their|my|along|down|up|crowns?) )[\p{L}'-]+ ){1,4}(?:street|st|road|rd|avenue|ave|ln|drive|dr|boulevard|blvd)\b/u.test(plain)) return contact;
  const numbers = plain.replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine)\b/g, '0');
  // Six digits in a row can be a phone number. A date, with or without its hour, and two round ratings are not.
  const runs = numbers.match(/\p{N}(?:[\s().+\/\p{Pd}]*\p{N}){5,}/gu) ?? [];
  if (runs.some(run => !/^(?:(?:[0-3]?\d([./-])[0-3]?\d\1(?:19|20)\d\d|(?:19|20)\d\d-[01]?\d-[0-3]?\d)(?:\s+\d{1,2})?|[1-3]?\d\d0\s*[\/\p{Pd}]\s*[1-3]?\d\d0)$/u.test(run))
    || /(?:\d{1,3}\.){3}\d{1,3}/.test(plain)) return contact;
}

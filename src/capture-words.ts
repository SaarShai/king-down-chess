/** Only for legacy rule phrases. Never apply this to dialogue or player names. */
export const captureWords = (text: string): string => text
  .replace(/\btak(e|es|en|ing)\b/g, (_m, end: string) => ({ e: 'capture', es: 'captures', en: 'captured', ing: 'capturing' })[end]!)
  .replace(/\bTak(e|es|en|ing)\b/g, (_m, end: string) => ({ e: 'Capture', es: 'Captures', en: 'Captured', ing: 'Capturing' })[end]!);

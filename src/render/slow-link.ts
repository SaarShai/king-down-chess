const connection = () => (globalThis.navigator as Navigator & {
  connection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
} | undefined)?.connection;

export const savingData = (): boolean => !!connection()?.saveData;

/** Save-Data, or a phone link that bulk audio would block. */
export function slowLink(): boolean {
  const link = connection();
  return !!link && (!!link.saveData || ['slow-2g', '2g', '3g'].includes(link.effectiveType ?? '')
    || typeof link.downlink === 'number' && link.downlink > 0 && link.downlink < 3);
}

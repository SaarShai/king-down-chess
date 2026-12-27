/** Two rivals can differ only at the end. Keep both ends when the full handle won't fit. */
export function fitHandle(name: string, fits: (text: string) => boolean): string {
  if (fits(name) || name.length <= 3) return name;
  const shorten = (n: number) => name.slice(0, Math.ceil(n / 2)) + '…' + name.slice(-Math.floor(n / 2));
  let low = 2, high = name.length - 2;
  while (low < high) {
    const n = Math.ceil((low + high) / 2);
    if (fits(shorten(n))) low = n;
    else high = n - 1;
  }
  return shorten(low);
}

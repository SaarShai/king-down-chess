/** Optional art must not hold a usable board or controls behind it. */
export async function inTime<T>(art: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Picture unavailable')), 1500);
  });
  try { return await Promise.race([art, deadline]); }
  finally { clearTimeout(timer); }
}

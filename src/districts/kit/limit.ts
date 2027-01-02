/** how long a download may take before the district goes on without it, seconds */
export const DOWNLOAD_LIMIT = 45;

/** `p`, or a rejection once `seconds` have gone by: a request that never answers must not hold up everything after it */
export function within<T>(p: Promise<T>, seconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`it did not arrive within ${seconds} s`)), seconds * 1000); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

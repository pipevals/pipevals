/**
 * Rejects when `ms` are over. For a call that takes no signal:
 * `Promise.race([call, silence(ms)])` ends the wait, whatever becomes of the call.
 */
export function silence(ms: number): Promise<never> {
  const limit = AbortSignal.timeout(ms);
  return new Promise((_, reject) => {
    limit.addEventListener("abort", () => reject(limit.reason));
  });
}

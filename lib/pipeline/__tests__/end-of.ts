const HARD_LIMIT_MS = 5000;

/**
 * What a call ends with, its value or its error, or "still waiting" if it
 * doesn't end. Bun's own test limit can't stop `await expect(call).rejects`: on
 * a promise that never settles, the whole test run hangs.
 */
export async function endOf(call: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise((resolve) => {
    timer = setTimeout(resolve, HARD_LIMIT_MS, "still waiting");
  });
  try {
    return await Promise.race([call.catch((error) => error), limit]);
  } finally {
    clearTimeout(timer);
  }
}

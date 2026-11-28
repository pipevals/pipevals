import { afterAll, beforeAll } from "bun:test";

/**
 * jsdom has no ResizeObserver, which recharts' ResponsiveContainer needs.
 * A no-op one lets the charts mount (at zero size) so the text around
 * them can be tested; the shaping itself is tested as pure functions.
 */
export function stubResizeObserver() {
  const original = globalThis.ResizeObserver;
  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });
  afterAll(() => {
    globalThis.ResizeObserver = original;
  });
}

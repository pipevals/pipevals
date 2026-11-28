import { afterAll, beforeAll } from "bun:test";

// jsdom has no ResizeObserver, which recharts' ResponsiveContainer and
// Radix's positioned popups need. A no-op one lets them mount at zero size.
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

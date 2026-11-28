import type JestDom from "@testing-library/jest-dom/matchers";
import type { expect } from "bun:test";

declare module "bun:test" {
  // Module augmentation has to be an interface, even with nothing to add.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Matchers<T> extends JestDom.TestingLibraryMatchers<
    typeof expect.stringContaining,
    T
  > {}
}

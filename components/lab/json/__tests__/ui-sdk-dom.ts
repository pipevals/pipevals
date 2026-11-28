// The shared jsdom preload exposes only some DOM classes as globals; ui-sdk
// also checks `instanceof HTMLFieldSetElement` and friends. Import this
// before rendering a ui-sdk component.

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const fromWindow = [
  "HTMLFieldSetElement",
  "HTMLLabelElement",
  "HTMLAnchorElement",
  "HTMLSelectElement",
  "HTMLOptionElement",
  "HTMLDialogElement",
  "SVGElement",
  "ShadowRoot",
  "PointerEvent",
  "Document",
  "HTMLDocument",
  "DOMException",
] as const;

const win = window as unknown as Record<string, unknown>;
const globals = globalThis as unknown as Record<string, unknown>;
for (const key of fromWindow) {
  if (!(key in globals) && key in win) globals[key] = win[key];
}

Element.prototype.scrollIntoView = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;

export {};

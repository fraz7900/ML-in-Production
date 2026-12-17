import { JSDOM } from "jsdom";

// The React Native jest preset runs in a node environment, so a DOM is created by hand for react-dom.
// This module must be imported BEFORE react-dom: react-dom decides at load time whether a DOM exists
// (`canUseDOM`), and without one it never wires up `input` events for text fields.
export const dom = new JSDOM("<!doctype html><html><body></body></html>");

for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "HTMLInputElement", "Node", "Event", "MouseEvent"] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: key === "window" ? dom.window : (dom.window as unknown as Record<string, unknown>)[key],
  });
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

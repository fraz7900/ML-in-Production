import { dom } from "./dom"; // must come first: sets up the DOM globals before react-dom loads
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";

export interface Mounted {
  el: HTMLElement;
  text: () => string;
  has: (label: string) => boolean;
  click: (label: string) => Promise<void>;
  /** Types into the input whose aria-label is `label` (fires the same events a keyboard would). */
  type: (label: string, value: string) => Promise<void>;
  /** Flips the checkbox (Switch) whose aria-label is `label`. */
  toggle: (label: string) => Promise<void>;
  unmount: () => Promise<void>;
}

function input(el: HTMLElement, label: string): HTMLInputElement {
  const found = el.querySelector(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no input labelled "${label}"`);
  return found as HTMLInputElement;
}

function button(el: HTMLElement, label: string): HTMLButtonElement {
  const found = [...el.querySelectorAll("button")].find((b) => b.textContent === label);
  if (found === undefined) throw new Error(`no button labelled "${label}"`);
  return found;
}

/** Lets pending promises and effects run. */
export const settle = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/** Renders `element` into a detached DOM node and returns helpers; always unmount when done. */
export async function mount(element: ReactElement): Promise<Mounted> {
  const el = document.createElement("div");
  document.body.appendChild(el); // React's event delegation expects the container to be in the document
  const root = createRoot(el);
  await act(async () => root.render(element));
  return {
    el,
    text: () => el.textContent ?? "",
    has: (label) => [...el.querySelectorAll("button")].some((b) => b.textContent === label),
    click: async (label) => {
      const target = button(el, label);
      await act(async () => target.click());
    },
    type: async (label, value) => {
      const target = input(el, label);
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setter.call(target, value);
        target.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    },
    toggle: async (label) => {
      const target = input(el, label);
      await act(async () => target.click());
    },
    unmount: async () => {
      await act(async () => root.unmount());
      el.remove();
    },
  };
}

export { act };

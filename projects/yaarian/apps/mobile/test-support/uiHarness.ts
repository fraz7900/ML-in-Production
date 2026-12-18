/** Shared state for tests that stand in for the `useLoader` hook (see __tests__/behaviour.test.ts). */
export interface LoaderBox {
  data: unknown;
  error: string | null;
  set: (next: unknown) => void;
  reload: () => void;
}

const ref: { current: LoaderBox } = { current: { data: null, error: null, set: () => undefined, reload: () => undefined } };

export const currentLoader = (): LoaderBox => ref.current;

/** The data the screen's loader holds (possibly stale on purpose). */
export function useLoaderData(initial: unknown): void {
  const box: LoaderBox = {
    data: initial,
    error: null,
    set: (next) => {
      box.data = typeof next === "function" ? (next as (current: unknown) => unknown)(box.data) : next;
    },
    reload: () => undefined,
  };
  ref.current = box;
}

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

const sequence: { loaders: LoaderBox[]; next: number } = { loaders: [], next: 0 };

/** For a screen that calls `useLoader` several times per render: the n-th call gets the n-th loader (cycling). */
export function setLoaders(loaders: LoaderBox[]): void {
  sequence.loaders = loaders;
  sequence.next = 0;
}

export function nextLoader(): LoaderBox {
  const loader = sequence.loaders[sequence.next % sequence.loaders.length]!;
  sequence.next += 1;
  return loader;
}

export function loaderOf(data: unknown, errorCode: string | null = null): LoaderBox & { errorCode: string | null } {
  return { data, error: null, errorCode, set: () => undefined, reload: () => undefined };
}

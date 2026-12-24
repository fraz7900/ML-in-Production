/**
 * A minimal hook shim so a function component can be driven WITHOUT a renderer (none is declared): it keeps
 * hook state per mount, runs effects once after the first render, and `render()` simply calls the component
 * again and returns the element tree. Install it with
 * `jest.mock("react", () => jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react")))`.
 */
interface Mount {
  slots: unknown[];
  cursor: number;
  effects: (() => unknown)[];
  cleanups: (() => void)[];
  mounted: boolean;
}

const state: { active: Mount | null } = { active: null };

function slot<T>(create: () => T): T {
  const mount = state.active;
  if (mount === null) throw new Error("a hook was called outside a shim render");
  const index = mount.cursor++;
  if (!(index in mount.slots)) mount.slots[index] = create();
  return mount.slots[index] as T;
}

export function shimmedReact<R extends object>(actual: R): R {
  const shim = {
    useState: <T>(initial: T | (() => T)): [T, (next: T | ((current: T) => T)) => void] => {
      const cell = slot(() => {
        const box: { value: T; set: (next: T | ((current: T) => T)) => void } = {
          value: typeof initial === "function" ? (initial as () => T)() : initial,
          set: (next) => {
            box.value = typeof next === "function" ? (next as (current: T) => T)(box.value) : next;
          },
        };
        return box;
      });
      return [cell.value, cell.set];
    },
    useRef: <T>(initial: T) => slot(() => ({ current: initial })),
    useMemo: <T>(factory: () => T) => slot(factory),
    useCallback: <T>(callback: T) => callback,
    // No renderer, so no provider above the component: a test sets the context's value around a render.
    useContext: <T>(context: { _currentValue: T }) => context._currentValue,
    useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    useEffect: (effect: () => unknown) => {
      const mount = state.active;
      if (mount !== null && !mount.mounted) mount.effects.push(effect);
    },
  };
  return { ...actual, ...shim } as unknown as R;
}

/** Mounts `component` with fixed props; `render()` re-runs it and returns the tree it produced. */
export function mountShimmed<P, T>(component: (props: P) => T, props: P): { render: () => T; unmount: () => void } {
  const mount: Mount = { slots: [], cursor: 0, effects: [], cleanups: [], mounted: false };
  return {
    unmount: () => {
      for (const cleanup of mount.cleanups.splice(0)) cleanup();
    },
    render: () => {
      mount.cursor = 0;
      state.active = mount;
      let tree: T;
      try {
        tree = component(props);
      } finally {
        state.active = null;
      }
      if (!mount.mounted) {
        mount.mounted = true;
        for (const effect of mount.effects) {
          const cleanup = effect();
          if (typeof cleanup === "function") mount.cleanups.push(cleanup as () => void);
        }
      }
      return tree;
    },
  };
}

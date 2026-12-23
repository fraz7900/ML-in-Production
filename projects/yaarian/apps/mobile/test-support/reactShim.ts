/**
 * A minimal hook shim so a function component can be driven WITHOUT a renderer (none is declared): it keeps
 * hook state per mount, runs effects once after the first render, and `render()` simply calls the component
 * again and returns the element tree. Install it with
 * `jest.mock("react", () => jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react")))`.
 */
interface Mount {
  slots: unknown[];
  cursor: number;
  effects: { run: () => unknown; deps: readonly unknown[] | undefined }[];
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
    useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    useEffect: (effect: () => unknown, deps?: readonly unknown[]) => {
      state.active?.effects.push({ run: effect, deps });
    },
  };
  return { ...actual, ...shim } as unknown as R;
}

const changed = (before: readonly unknown[] | undefined, after: readonly unknown[] | undefined): boolean =>
  before === undefined || after === undefined || before.some((value, index) => !Object.is(value, after[index]));

/**
 * Mounts `component` with fixed props; `render()` re-runs it and returns the tree it produced; `unmount()` runs the
 * effects' cleanups in the order they were declared, as React does. Effects run after the first render only, unless
 * `rerunEffects`: then, as React does, also after a render in which their dependencies changed (old cleanup first).
 */
export function mountShimmed<P, T>(
  component: (props: P) => T,
  props: P,
  { rerunEffects = false }: { rerunEffects?: boolean } = {},
): { render: () => T; unmount: () => void } {
  const mount: Mount = { slots: [], cursor: 0, effects: [], mounted: false };
  const ran: { cleanup: unknown; deps: readonly unknown[] | undefined }[] = [];
  return {
    unmount: () => {
      for (const { cleanup } of ran.splice(0)) if (typeof cleanup === "function") cleanup();
    },
    render: () => {
      mount.cursor = 0;
      mount.effects = [];
      state.active = mount;
      let tree: T;
      try {
        tree = component(props);
      } finally {
        state.active = null;
      }
      if (!mount.mounted || rerunEffects) {
        mount.mounted = true;
        mount.effects.forEach(({ run, deps }, index) => {
          const last = ran[index];
          if (last !== undefined && !changed(last.deps, deps)) return;
          if (typeof last?.cleanup === "function") last.cleanup();
          ran[index] = { cleanup: run(), deps };
        });
      }
      return tree;
    },
  };
}

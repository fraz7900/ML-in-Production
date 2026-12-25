// A small deep renderer for the review of T-041 S7 P7/P8: none is installed. It expands the app's own components, keeps
// hook state by place, type and key as React does, runs effects when a dependency changes, and gives a tree of host views.
import type * as ReactTypes from "react";

interface Instance { type: unknown; hooks: any[]; cursor: number; seen: number }
export interface Host { name: string; props: Record<string, any>; children: (Host | string)[] }

let active: Instance | null = null;
let pending: (() => void)[] = [];
let dirty = false;
const hook = <T>(create: () => T): T => {
  const at = active!.cursor++;
  if (!(at in active!.hooks)) active!.hooks[at] = create();
  return active!.hooks[at] as T;
};
const changed = (a: unknown[] | undefined, b: unknown[] | undefined) => a === undefined || b === undefined || a.some((x, i) => !Object.is(x, b[i]));

export function miniReact(actual: typeof ReactTypes): object {
  return {
    ...actual,
    useState: (initial: any) => {
      const cell = hook(() => {
        const box: any = { value: typeof initial === "function" ? initial() : initial };
        box.set = (next: any) => {
          const value = typeof next === "function" ? next(box.value) : next;
          if (!Object.is(value, box.value)) { box.value = value; dirty = true; }
        };
        return box;
      });
      return [cell.value, cell.set];
    },
    useRef: (initial: any) => hook(() => ({ current: initial })),
    useMemo: (make: () => any, deps?: unknown[]) => {
      const cell = hook<any>(() => ({}));
      if (changed(cell.deps, deps)) { cell.value = make(); cell.deps = deps; }
      return cell.value;
    },
    useCallback: (callback: any, deps?: unknown[]) => {
      const cell = hook<any>(() => ({}));
      if (changed(cell.deps, deps)) { cell.value = callback; cell.deps = deps; }
      return cell.value;
    },
    useContext: (context: any) => context._currentValue,
    useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => { active!.cursor++; return get(); },
    useEffect: (effect: () => any, deps?: unknown[]) => {
      const cell = hook<any>(() => ({ effect: true }));
      if (!changed(cell.deps, deps)) return;
      cell.deps = deps;
      pending.push(() => { cell.cleanup?.(); const done = effect(); cell.cleanup = typeof done === "function" ? done : undefined; });
    },
  };
}

const nameOf = (type: any): string => (typeof type === "string" ? type : type?.displayName ?? type?.name ?? type?.render?.name ?? type?.type?.name ?? "?");

export function mount(element: any, hosts: readonly unknown[]) {
  const React = jest.requireActual("react");
  const instances = new Map<string, Instance>();
  let pass = 0;
  function walk(node: any, path: string): (Host | string)[] {
    if (node === null || node === undefined || typeof node === "boolean") return [];
    if (typeof node === "string" || typeof node === "number") return [String(node)];
    if (Array.isArray(node)) return node.flatMap((one, i) => walk(one, `${path}/${one?.key ?? i}`));
    const { type, props, key } = node;
    const here = `${path}<${key ?? ""}>`;
    if (type === React.Fragment) return walk(props.children, `${here}F`);
    if (type?.$$typeof === Symbol.for("react.context") || type?._context !== undefined) {
      const context = type._context ?? type;
      const before = context._currentValue;
      context._currentValue = props.value;
      const out = walk(props.children, `${here}C`);
      context._currentValue = before;
      return out;
    }
    if (typeof type === "function" && !hosts.includes(type)) {
      let instance = instances.get(here);
      if (instance !== undefined && instance.type !== type) { drop(here); instance = undefined; }
      if (instance === undefined) instances.set(here, (instance = { type, hooks: [], cursor: 0, seen: pass }));
      instance.seen = pass;
      instance.cursor = 0;
      active = instance;
      const out = type(props);
      active = null;
      return walk(out, `${here}${nameOf(type)}`);
    }
    return [{ name: nameOf(type), props, children: walk(props.children, `${here}h`) }];
  }
  function drop(path: string) {
    for (const [at, instance] of [...instances]) if (at.startsWith(path)) {
      for (const cell of instance.hooks) if (cell?.effect === true) cell.cleanup?.();
      instances.delete(at);
    }
  }
  const render = (): Host[] => {
    let tree: (Host | string)[] = [];
    for (let turn = 0; turn < 25; turn += 1) {
      dirty = false;
      pass += 1;
      tree = walk(element, "");
      for (const [at, instance] of [...instances]) if (instance.seen !== pass && instances.has(at)) drop(at);
      const run = pending;
      pending = [];
      for (const effect of run) effect();
      if (!dirty) return tree as Host[];
    }
    throw new Error("does not settle");
  };
  return { render, unmount: () => drop("") };
}

export const flat = (nodes: (Host | string)[]): Host[] => nodes.flatMap((n) => (typeof n === "string" ? [] : [n, ...flat(n.children)]));
export const textOf = (node: Host | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
const { StyleSheet } = jest.requireActual("react-native");
export const styleOf = (host: Host): Record<string, any> => StyleSheet.flatten(typeof host.props.style === "function" ? host.props.style({ pressed: false }) : host.props.style) ?? {};

/** What a screen reader can reach, in its order: hidden and undrawn parts are left out. */
export function reachable(nodes: (Host | string)[]): Host[] {
  return nodes.flatMap((n) => {
    if (typeof n === "string") return [];
    const hidden = n.props.accessibilityElementsHidden === true || n.props.importantForAccessibility === "no-hide-descendants" || styleOf(n).display === "none";
    return hidden ? [] : [n, ...reachable(n.children)];
  });
}
export const words = (hosts: Host[]): string[] => hosts.filter((h) => h.name === "Text").map(textOf).filter((t) => t.trim() !== "");
export const buttons = (hosts: Host[]): string[] => hosts.filter((h) => typeof h.props.onPress === "function").map(textOf);
/** The texts Android would read by themselves: a reachable live region. */
export const live = (hosts: Host[]): string[] => hosts.filter((h) => ["polite", "assertive"].includes(h.props.accessibilityLiveRegion)).map(textOf).filter((t) => t !== "");

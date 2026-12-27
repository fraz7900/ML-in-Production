// The real React (its reconciler, which the lockfile holds for jest-expo's test renderer) over the app, nothing native
// drawn. Every error of a drawing, effect or clean-up and every `console.error`/`warn` is kept in `problems`. Set up
// `jest.useFakeTimers()` before the first `mount`.
import * as React from "react";
import { format } from "util";

// Every module must see one React. React Native, loaded before any test, already holds the copy outside this workspace,
// so the app gets that one too. Import this file before the app.
jest.mock("react", () => jest.requireActual("../../../../node_modules/react"));

interface Fiber {
  type: unknown;
  memoizedProps: unknown;
  child: Fiber | null;
  sibling: Fiber | null;
}
interface Props {
  [name: string]: unknown;
  onClick?: (event: object) => void;
  onChangeText?: (value: string) => void;
  onChange?: (event: object) => void;
}
export interface Drawn {
  /** A string is a part that the phone draws; anything else is a component of ours or of React Native. */
  type: unknown;
  props: Props;
  words: string;
  /** How deep it lies in what is drawn: for a picture of the screen (T-054). */
  depth?: number;
  /** The component of the app's screens and parts that drew it. */
  owner: string;
  /** A finger gets there: nothing above takes the touches away. */
  touchable: boolean;
}

const nothing = (): void => undefined;
const node = (): object => ({});

function hostConfig(priority: number): object {
  return {
    supportsMutation: true, isPrimaryRenderer: true, supportsMicrotasks: true, noTimeout: -1,
    scheduleTimeout: setTimeout, cancelTimeout: clearTimeout, scheduleMicrotask: queueMicrotask,
    createInstance: node, createTextInstance: node, commitTextUpdate: nothing, commitUpdate: nothing, resetTextContent: nothing,
    hideInstance: nothing, unhideInstance: nothing, hideTextInstance: nothing, unhideTextInstance: nothing,
    appendInitialChild: nothing, appendChild: nothing, appendChildToContainer: nothing, insertBefore: nothing,
    insertInContainerBefore: nothing, removeChild: nothing, removeChildFromContainer: nothing, clearContainer: nothing,
    finalizeInitialChildren: () => false, shouldSetTextContent: () => false, getPublicInstance: (made: unknown) => made,
    getRootHostContext: node, getChildHostContext: (context: unknown) => context, prepareForCommit: () => null,
    resetAfterCommit: nothing, preparePortalMount: nothing, detachDeletedInstance: nothing,
    setCurrentUpdatePriority: nothing, getCurrentUpdatePriority: () => priority, resolveUpdatePriority: () => priority,
    resolveEventType: () => null, resolveEventTimeStamp: () => -1.1, trackSchedulerEvent: nothing,
    shouldAttemptEagerTransition: () => false, requestPostPaintCallback: nothing, maySuspendCommit: () => false,
    maySuspendCommitOnUpdate: () => false, maySuspendCommitInSyncRender: () => false, preloadInstance: () => true,
    startSuspendingCommit: nothing, suspendInstance: nothing, waitForCommitToBeReady: () => null,
    NotPendingTransition: null, HostTransitionContext: React.createContext(null), resetFormInstance: nothing,
    beforeActiveInstanceBlur: nothing, afterActiveInstanceBlur: nothing, getInstanceFromNode: () => null,
    prepareScopeUpdate: nothing, getInstanceFromScope: () => null,
  };
}

/** A part that is out of a person's reach: hidden from a screen reader of either system, or not to be seen. */
function unreachable(props: unknown): boolean {
  if (typeof props !== "object" || props === null) return false;
  const { accessibilityElementsHidden, importantForAccessibility, style } = props as { [name: string]: unknown };
  const styles = [style].flat(9) as ({ display?: string; opacity?: number; height?: number } | null | undefined)[];
  return (
    accessibilityElementsHidden === true ||
    importantForAccessibility === "no-hide-descendants" ||
    styles.some((one) => one?.display === "none" || one?.opacity === 0 || one?.height === 0)
  );
}

/** `owners`: the components that a part is named after. */
export function mount(element: React.ReactElement, owners: ReadonlySet<unknown> = new Set()) {
  const createReconciler = jest.requireActual("react-reconciler"); // late: after the mock of React above
  const { DefaultEventPriority } = jest.requireActual("react-reconciler/constants");
  const problems: string[] = [];
  const keep = (...said: unknown[]): void => void problems.push(format(...said));
  const spies = [jest.spyOn(console, "error").mockImplementation(keep), jest.spyOn(console, "warn").mockImplementation(keep)];
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; // the app's own timers drive it
  const reconciler = createReconciler(hostConfig(DefaultEventPriority));
  const failed = (error: unknown): void => keep("%s", error);
  const root = reconciler.createContainer({}, 1, null, false, null, "", failed, failed, failed, nothing, null);
  const flush = (): void => {
    reconciler.flushSyncWork();
    reconciler.flushPassiveEffects();
  };
  const render = (next: React.ReactElement | null): void => {
    reconciler.updateContainerSync(next, root, null, null);
    flush();
  };
  render(element);

  /** Lets `ms` of the app's time pass: timers, answers, and what React then draws. */
  const pass = async (ms = 0): Promise<void> => {
    for (let turn = 0; turn < 5; turn += 1) {
      await jest.advanceTimersByTimeAsync(turn === 0 ? ms : 0);
      flush();
    }
  };
  /** What can be reached now, each with the words it shows; `all` has the hidden parts too. */
  const drawn = (all = false): Drawn[] => {
    const found: Drawn[] = [];
    const walk = (fiber: Fiber | null, owner: string, inText: boolean, touchable: boolean, depth = 0): string => {
      let words = "";
      for (let at = fiber; at !== null; at = at.sibling) {
        if (typeof at.memoizedProps === "string") {
          // A phone refuses words that no Text holds, and a drawing without a phone would take them.
          if (!inText) problems.push(`words outside a Text: ${JSON.stringify(at.memoizedProps)}`);
          words += at.memoizedProps;
        } else if (all || !unreachable(at.memoizedProps)) {
          const props = (at.memoizedProps ?? {}) as Props;
          const name = owners.has(at.type) ? (at.type as { name: string }).name : owner;
          const one: Drawn = { type: at.type, props, words: "", owner: name, touchable: touchable && props["pointerEvents"] !== "none", depth };
          found.push(one);
          const text = typeof at.type === "string" ? /Text$/.test(at.type) : inText;
          one.words = walk(at.child, name, text, one.touchable, depth + 1);
          words += one.words;
        }
      }
      return words;
    };
    walk(root.current as Fiber, "", false, true);
    return found;
  };
  const text = (): string => drawn()[0]?.words ?? "";
  const find = (what: string, fits: (one: Drawn) => boolean): Drawn => {
    const one = drawn().find(fits);
    if (one === undefined) throw new Error(`no ${what} in: ${text()}\n${problems.join("\n")}`);
    return one;
  };
  const unmount = (): void => {
    render(null);
    for (const spy of spies) spy.mockRestore();
  };
  return { pass, drawn, text, find, problems, unmount };
}
export type Mounted = ReturnType<typeof mount>;

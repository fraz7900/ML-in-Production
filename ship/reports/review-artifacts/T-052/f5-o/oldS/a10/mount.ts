// Review only: React's own hooks and effects over plain objects (as in s9d-opus-r2/real.test.ts).
import * as React from "react";
import createReconciler from "react-reconciler";
import { DefaultEventPriority } from "react-reconciler/constants";

export interface Host { type: string; props: Record<string, any>; children: (Host | string)[]; id: number }
let ids = 0;
const nothing = () => undefined;
const config: Record<string, unknown> = {
  supportsMutation: true, supportsPersistence: false, supportsHydration: false, isPrimaryRenderer: true, noTimeout: -1,
  scheduleTimeout: setTimeout, cancelTimeout: clearTimeout, supportsMicrotasks: true, scheduleMicrotask: queueMicrotask,
  createInstance: (type: string, props: Record<string, any>): Host => ({ type, props, children: [], id: (ids += 1) }),
  createTextInstance: (text: string): Host => ({ type: "#text", props: { said: text }, children: [], id: (ids += 1) }),
  commitTextUpdate: (host: Host, _old: string, text: string) => void (host.props = { said: text }),
  resetTextContent: nothing, hideInstance: nothing, unhideInstance: nothing, hideTextInstance: nothing, unhideTextInstance: nothing,
  appendInitialChild: (parent: Host, child: Host) => void parent.children.push(child),
  appendChild: (parent: Host, child: Host) => void parent.children.push(child),
  appendChildToContainer: (parent: Host, child: Host) => void parent.children.push(child),
  insertBefore: (parent: Host, child: Host, before: Host) => void parent.children.splice(parent.children.indexOf(before), 0, child),
  insertInContainerBefore: (parent: Host, child: Host, before: Host) => { const at = parent.children.indexOf(child); if (at >= 0) parent.children.splice(at, 1); parent.children.splice(parent.children.indexOf(before), 0, child); },
  removeChild: (parent: Host, child: Host) => void parent.children.splice(parent.children.indexOf(child), 1),
  removeChildFromContainer: (parent: Host, child: Host) => void parent.children.splice(parent.children.indexOf(child), 1),
  commitUpdate: (host: Host, _type: string, _old: unknown, props: Record<string, any>) => void (host.props = props),
  finalizeInitialChildren: () => false, shouldSetTextContent: () => false, clearContainer: (host: Host) => void (host.children = []),
  getRootHostContext: () => ({}), getChildHostContext: (context: unknown) => context, getPublicInstance: (host: Host) => host,
  prepareForCommit: () => null, resetAfterCommit: nothing, preparePortalMount: nothing, detachDeletedInstance: nothing,
  setCurrentUpdatePriority: nothing, getCurrentUpdatePriority: () => DefaultEventPriority, resolveUpdatePriority: () => DefaultEventPriority,
  resolveEventType: () => null, resolveEventTimeStamp: () => -1.1, trackSchedulerEvent: nothing, shouldAttemptEagerTransition: () => false,
  requestPostPaintCallback: nothing, maySuspendCommit: () => false, maySuspendCommitOnUpdate: () => false, maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true, startSuspendingCommit: nothing, suspendInstance: nothing, waitForCommitToBeReady: () => null,
  NotPendingTransition: null, HostTransitionContext: React.createContext(null), resetFormInstance: nothing,
  beforeActiveInstanceBlur: nothing, afterActiveInstanceBlur: nothing, getInstanceFromNode: () => null, prepareScopeUpdate: nothing, getInstanceFromScope: () => null,
};
const reconciler = createReconciler(config as never) as any;

/** The look (T-054) put a letter before a name and capitals into the chips; "x*" is a beginning. */
const same = (shown: string, label: string) => { const a = shown.toLowerCase(), b = label.toLowerCase(); return b.endsWith("*") ? a.startsWith(b.slice(0, -1)) : a === b || a === b[0] + b; };
export function mount(element: React.ReactElement) {
  const root: Host = { type: "root", props: {}, children: [], id: 0 };
  const errors: unknown[] = [];
  const fail = (error: unknown) => void errors.push(error);
  const container = reconciler.createContainer(root, 1, null, false, null, "", fail, fail, fail, nothing, null);
  const render = (next: React.ReactElement | null) => {
    reconciler.updateContainerSync(next, container, null, null);
    reconciler.flushSyncWork();
    reconciler.flushPassiveEffects();
  };
  render(element);
  const all = (host: Host | string): Host[] => (typeof host === "string" ? [] : [host, ...host.children.flatMap(all)]);
  const words = (host: Host | string): string => (typeof host === "string" ? host : (host.props.said ?? host.children.map(words).join("")));
  const hosts = () => all(root);
  const button = (label: string) => hosts().find((host) => typeof (host.props.onClick ?? host.props.onPress) === "function" && same(words(host).trim(), label));
  /** A touch on what is drawn NOW, without waiting for React. */
  const tap = (label: string) => {
    const found = button(label);
    if (found === undefined) throw new Error(`no button "${label}" in: ${words(root)}`);
    (found.props.onClick ?? found.props.onPress)({ nativeEvent: {}, stopPropagation: nothing, preventDefault: nothing, persist: nothing });
    return found;
  };
  const field = (label: string) => hosts().find((host) => typeof host.props.onChangeText === "function" && host.props.accessibilityLabel === label);
  return { render, hosts, text: () => words(root), words, button, tap, field, errors };
}
export const turn = async () => {
  for (let n = 0; n < 6; n += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  reconciler.flushPassiveEffects();
};

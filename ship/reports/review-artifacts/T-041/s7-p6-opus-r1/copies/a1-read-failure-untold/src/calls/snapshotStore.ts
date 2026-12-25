import type { CallController } from "./CallController";
import type { CallSnapshot } from "./callTypes";

const sameSnapshot = (a: CallSnapshot, b: CallSnapshot): boolean =>
  (Object.keys(a) as (keyof CallSnapshot)[]).every((key) => a[key] === b[key]);

/**
 * `useSyncExternalStore` needs `getSnapshot` to return the same object until something changed, but the controller
 * builds a fresh snapshot on every read. This keeps the last one and replaces it only when a field differs.
 */
export function createSnapshotStore(controller: Pick<CallController, "snapshot" | "subscribe">) {
  let current = controller.snapshot();
  return {
    subscribe: (listener: () => void): (() => void) => controller.subscribe(() => listener()),
    getSnapshot: (): CallSnapshot => {
      const next = controller.snapshot();
      if (!sameSnapshot(current, next)) current = next;
      return current;
    },
  };
}

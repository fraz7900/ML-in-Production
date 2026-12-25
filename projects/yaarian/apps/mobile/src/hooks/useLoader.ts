import { useEffect, useRef, useSyncExternalStore } from "react";

import { onNoticeGone } from "../session/updateNotice";

import { LoaderStore, messageFor, type LoaderSnapshot, type Merge } from "./loaderStore";

export { messageFor };

export interface Loaded<T> extends LoaderSnapshot<T> {
  reload: () => void;
  /** Replace the data locally (a live event or a saved edit). It also clears any earlier load error. */
  set: (next: T | ((current: T | null) => T)) => void;
}

export interface LoaderOptions<T> {
  /**
   * How a fetched snapshot is combined with data a live event already put there while the request was in
   * flight (so a stale GET cannot erase newer state). Default: the snapshot replaces it.
   */
  merge?: Merge<T>;
}

/** Loads on mount and on `reload()`; the logic lives in `LoaderStore` so it is testable without rendering. */
export function useLoader<T>(load: () => Promise<T>, options: LoaderOptions<T> = {}): Loaded<T> {
  const ref = useRef<LoaderStore<T> | null>(null);
  if (ref.current === null) ref.current = new LoaderStore(load, options.merge);
  const store = ref.current;
  store.configure(load, options.merge);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.reload();
    const stop = onNoticeGone(store.reloadRefused);
    return () => {
      stop();
      store.dispose();
    };
  }, [store]);
  return { ...snapshot, reload: store.reload, set: store.set };
}

/** A return to the app and a connection that opens this close together are one refresh (F-T-052-290). */
export const RESYNC_JOIN_MS = 2_000;
/** How much longer a return waits for a connection that is not there yet; its opening brings the refresh at once. */
export const RESYNC_HOLD_MS = 5_000;

export interface JoinedRefresh {
  /** The connection opened: read now, and a return that is waiting is answered with it. */
  opened: () => void;
  /** The app came back: read soon, unless the connection's opening does it first or has just done it. */
  returned: () => void;
  stop: () => void;
}

export function createJoinedRefresh(run: () => void, online: () => boolean): JoinedRefresh {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let openedAt = Number.NEGATIVE_INFINITY;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const go = () => {
    stop();
    run();
  };
  const due = () => {
    if (online()) return go();
    timer = setTimeout(go, RESYNC_HOLD_MS);
  };
  return {
    opened: () => {
      openedAt = performance.now();
      go();
    },
    returned: () => {
      if (timer !== null || (online() && performance.now() - openedAt < RESYNC_JOIN_MS)) return;
      timer = setTimeout(due, RESYNC_JOIN_MS);
    },
    stop,
  };
}

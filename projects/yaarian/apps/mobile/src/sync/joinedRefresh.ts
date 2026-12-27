/** A return to the app and a connection that opens this close together are one refresh of what can wait (F-T-052-290). */
export const RESYNC_JOIN_MS = 2_000;
/** How much longer a return waits for a connection that is not there yet; its opening brings the refresh at once. */
export const RESYNC_HOLD_MS = 5_000;

export interface JoinedRefresh {
  /** The connection opened: read everything now, and a return that is waiting is answered with it. */
  opened: () => void;
  /**
   * The app came back: what a person would miss is read at once (D-533); the rest soon, unless the connection's opening
   * does it first or has just done it.
   */
  returned: () => void;
  stop: () => void;
}

/** `missed`: small, and seen at once when it is old. `rest`: what is big or can wait. */
export function createJoinedRefresh(missed: () => void, rest: () => void, online: () => boolean): JoinedRefresh {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let openedAt = Number.NEGATIVE_INFINITY;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const go = () => {
    stop();
    rest();
  };
  const due = () => {
    if (online()) return go();
    timer = setTimeout(go, RESYNC_HOLD_MS);
  };
  return {
    opened: () => {
      openedAt = performance.now();
      missed();
      go();
    },
    returned: () => {
      missed(); // every time: a phone that slept can have a dead connection that still counts as just opened (F-T-052-337)
      if(timer !== null || (online() && performance.now() - openedAt < RESYNC_JOIN_MS)) return;
      timer = setTimeout(due, RESYNC_JOIN_MS);
    },
    stop,
  };
}

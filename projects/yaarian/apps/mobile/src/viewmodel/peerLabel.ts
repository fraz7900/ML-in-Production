import { UNKNOWN_HANDLE } from "./handleBook";

/** Neutral fallback when the peer's handle is not in the friend list yet. */
export const UNKNOWN_FRIEND = "Your friend";
/** The same for a practice call, whose other person need not be a friend. */
export const UNKNOWN_PERSON = UNKNOWN_HANDLE;

export interface PeerLabel {
  readonly peerId: string;
  readonly name: string;
}

/**
 * Keeps the newest handle found for the currently shown peer across list removals and call end (where `gen` advances).
 * Keyed by `peerId`, cleared when the call screen is gone, and overwritten by any newer handle for the same peer.
 */
export function nextPeerLabel(
  kept: PeerLabel | null,
  peerId: string | null,
  found: string | undefined,
  shown: boolean,
): PeerLabel | null {
  if (!shown || peerId === null) return null;
  if (found !== undefined) return { peerId, name: found };
  return kept !== null && kept.peerId === peerId ? kept : null;
}

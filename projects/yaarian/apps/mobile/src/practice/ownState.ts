/**
 * Whether practice calls are open to me (`GET /v1/me/practice`, T-041 S7 P6b2), kept for the switch of P8. It is read at
 * the start, at each socket open, and when a create or an accept is refused with one of its two words.
 */
import type { PracticeOwnState } from "@yaarian/shared";

import { notify } from "../events/notify";
import { practiceFailure } from "./practiceApi";

export type OwnStateWord = PracticeOwnState["state"];

export interface OwnState {
  /** Null until one read has answered. A failed read keeps what there was. */
  get(): OwnStateWord | null;
  subscribe(listener: (state: OwnStateWord | null) => void): () => void;
  read(): void;
  /** Passes a create or an accept on unchanged, and reads again if its refusal is about my own state. */
  watching<T>(sent: Promise<T>): Promise<T>;
  close(): void;
}

export function createOwnState(ownState: () => Promise<OwnStateWord>): OwnState {
  let state: OwnStateWord | null = null;
  let listeners: readonly ((state: OwnStateWord | null) => void)[] = [];
  /** The newest good answer counts: an older one is dropped, and a failed newer read takes nothing away. */
  let asked = 0;
  let heard = 0;
  let closed = false;

  const set = (next: OwnStateWord | null): void => {
    if (next === state) return;
    state = next;
    // A screen that throws must not break off the sign-out, which sets null here (F-T-041-2463).
    notify(listeners, (listener) => listener(state));
  };
  const read = (): void => {
    if (closed) return;
    const mine = ++asked;
    void ownState().then(
      (next) => {
        if (mine < heard || closed) return;
        heard = mine;
        set(next);
      },
      () => undefined,
    );
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },
    read,
    watching: (sent) => {
      void sent.catch((error: unknown) => {
        const failure = practiceFailure(error);
        if (failure.kind === "refused" && (failure.word === "practice_off" || failure.word === "email_not_confirmed")) read();
      });
      return sent;
    },
    close: () => {
      closed = true;
      set(null);
      listeners = [];
    },
  };
}

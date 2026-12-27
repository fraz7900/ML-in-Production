/**
 * Whether practice calls are open to me and my switch "practice requests" (`/v1/me/practice`, T-041 S7 P6b2, P8c). It is
 * read at the start, at each socket open, at the front, when Settings is opened, and when a create or an accept is
 * refused with one of its two words.
 */
import type { PracticeOwnState } from "@yaarian/shared";

import { notify } from "../events/notify";
import { practiceFailure, type OwnReply } from "./practiceApi";

export type OwnStateWord = PracticeOwnState["state"];

export interface OwnState {
  /** Null until one read has answered. A failed read keeps what there was. */
  get(): OwnStateWord | null;
  /** The position of my switch, the new one while it is being saved. Null: unknown. */
  requestsOn(): boolean | null;
  /** A change of the switch is under way. */
  saving(): boolean;
  /** One change at a time. Null when it is saved or nothing was sent, else what stopped it. */
  setRequests(requestsOn: boolean): Promise<unknown>;
  subscribe(listener: (state: OwnStateWord | null) => void): () => void;
  read(): void;
  /** For the front and Settings: one read at a time; asked for while one is out, one more follows it. */
  refresh(): void;
  /** Passes a create or an accept on unchanged, and reads again if its refusal is about my own state. */
  watching<T>(sent: Promise<T>): Promise<T>;
  close(): void;
}

export function createOwnState(ownState: () => Promise<OwnReply>, save: (requestsOn: boolean) => Promise<OwnReply>): OwnState {
  let reply: OwnReply | null = null;
  /** The position that is being saved, null while nothing is. */
  let wanted: boolean | null = null;
  let listeners: readonly ((state: OwnStateWord | null) => void)[] = [];
  /** The newest good answer counts: an older one is dropped, and a failed newer read takes nothing away. */
  let asked = 0;
  let heard = 0;
  let closed = false;

  // A screen that throws must not break off the sign-out, which sets null here (F-T-041-2463).
  const tell = (): void => notify(listeners, (listener) => listener(reply?.state ?? null));
  const set = (next: OwnReply | null): void => {
    if (next?.state === reply?.state && next?.requestsOn === reply?.requestsOn) return;
    reply = next;
    tell();
  };
  const take = (number: number, next: OwnReply): void => {
    if (number < heard || closed) return;
    heard = number;
    set(next);
  };
  /** Reads that are out. `again`: a refresh came meanwhile, and one more read follows the last of them. */
  let out = 0;
  let again = false;
  const readNow = (): Promise<void> => {
    const mine = ++asked;
    out += 1;
    const done = (): void => {
      out -= 1;
      if (out > 0 || !again) return;
      again = false;
      read();
    };
    return ownState().then(
      (next) => {
        take(mine, next);
        done();
      },
      done,
    );
  };
  const read = (): void => {
    if (!closed) void readNow();
  };
  const refresh = (): void => {
    if (out > 0) again = true;
    else read();
  };

  return {
    get: () => reply?.state ?? null,
    requestsOn: () => wanted ?? reply?.requestsOn ?? null,
    saving: () => wanted !== null,
    setRequests: async (requestsOn) => {
      // Unknown also after the session: `close` forgets the reply.
      if (wanted !== null || (reply?.requestsOn ?? null) === null) return null;
      wanted = requestsOn;
      tell();
      try {
        // The reply to a change is newer than every read that was sent before it came.
        const next = await save(requestsOn);
        take(++asked, next);
        return null;
      } catch (error) {
        const { kind } = practiceFailure(error);
        if (kind !== "no_answer" && kind !== "unreadable" && kind !== "server") return error;
        // No usable answer, or a 5xx: it may be saved (F-T-041-2657). The server says.
        if (!closed) await readNow();
        return reply?.requestsOn === requestsOn ? null : error;
      } finally {
        wanted = null;
        tell();
      }
    },
    subscribe: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },
    read,
    refresh,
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

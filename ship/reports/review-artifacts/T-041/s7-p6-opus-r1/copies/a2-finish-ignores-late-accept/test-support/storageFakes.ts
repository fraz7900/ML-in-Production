import type { CallSettings } from "@yaarian/shared";

import type { SecretStorage, StoredSession } from "../src/session/sessionStore";
import { ME } from "./fixtures";

export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

export const tokenFor = (letter: string): string => `yr1_${letter.repeat(43)}`;
export const accountFor = (letter: string): string => `acct_${letter.repeat(22)}`;

export function sessionOf(letter: string, accountId: string = accountFor(letter)): StoredSession {
  return { sessionToken: tokenFor(letter), accountId, handle: "chai_lover", expiresAt: "2099-01-01T00:00:00.000Z" } as StoredSession;
}

export interface MemoryStorage extends SecretStorage {
  data: Map<string, string>;
  /** Operations in the order they STARTED, e.g. "delete yaarian.session". */
  log: string[];
  /** While set, the next matching operation waits for it. */
  gates: Map<string, Promise<void>>;
}

/** Secure storage in memory; `gates.set("delete yaarian.session", promise)` delays that one operation. */
export function memoryStorage(seed: Record<string, string> = {}): MemoryStorage {
  const data = new Map(Object.entries(seed));
  const log: string[] = [];
  const gates = new Map<string, Promise<void>>();
  const pass = async (label: string) => {
    log.push(label);
    const gate = gates.get(label);
    if (gate !== undefined) {
      gates.delete(label);
      await gate;
    }
  };
  return {
    data,
    log,
    gates,
    getItem: async (key) => (await pass(`get ${key}`), data.get(key) ?? null),
    setItem: async (key, value) => (await pass(`set ${key}`), void data.set(key, value)),
    deleteItem: async (key) => (await pass(`delete ${key}`), void data.delete(key)),
  };
}

/** A call-settings server that keeps state, like the real one. */
export function statefulServer(initial: CallSettings) {
  const state = { current: initial };
  const api = {
    getCallSettings: jest.fn(async () => state.current),
    setCallSettings: jest.fn(async (input: CallSettings) => {
      state.current = { ...input };
      return state.current;
    }),
  };
  return { state, api };
}

export { ME };

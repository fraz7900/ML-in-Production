import type { Call, ProfileCard } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { FRIEND, ME } from "./fixtures";

export const OWN_PROFILE: ProfileCard = { accountId: ME, handle: "chai_lover", interests: ["cricket"], languages: ["en"] };
export const CATALOG = { languages: ["en", "ur"], interests: ["cricket", "cooking"] };

export type FakeApi = { [K in keyof ApiClient]?: jest.Mock };

/** A fake ApiClient whose every read has a harmless default; tests override what they care about. */
export function makeApi(overrides: FakeApi = {}): ApiClient & Record<string, jest.Mock> {
  const notFound = async () => {
    throw new ApiError("not_found", 404);
  };
  const defaults: FakeApi = {
    listFriends: jest.fn(async () => ({ items: [] })),
    listFriendRequests: jest.fn(async () => ({ items: [] })),
    listMessages: jest.fn(async () => ({ items: [] })),
    getCatalog: jest.fn(async () => CATALOG),
    getMyProfile: jest.fn(async () => OWN_PROFILE),
    getProfile: jest.fn(notFound),
    getCallSettings: jest.fn(async () => ({ receiveCalls: true, quietHours: null })),
    getCallConsent: jest.fn(async () => ({ friendshipId: "fshp_CCCCCCCCCCCCCCCCCCCCCC", mine: false, mutual: false, warmedUp: false })),
    actOnCall: jest.fn(async (): Promise<Call> => {
      throw new ApiError("not_found", 404);
    }),
  };
  return { ...defaults, ...overrides } as unknown as ApiClient & Record<string, jest.Mock>;
}

export const FRIEND_PROFILE: ProfileCard = { accountId: FRIEND, handle: "chaiwala", interests: [], languages: ["ur"] };

/** A controllable WebSocket for the event stream. */
export class FakeSocket {
  static instances: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    FakeSocket.instances.push(this);
  }
  close() {}
  emit(event: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event }) });
  }
}

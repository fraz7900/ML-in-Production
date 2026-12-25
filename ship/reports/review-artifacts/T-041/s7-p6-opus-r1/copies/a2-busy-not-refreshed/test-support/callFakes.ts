import type { Call, ServerEvent } from "@yaarian/shared";

import { ApiError, type ApiErrorCode } from "../src/api/errors";
import type { CallActionName, CallApi, CallView, RoomToken } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import type { MediaJoin, MediaJoinRequest, MediaPort, MediaState } from "../src/calls/callTypes";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "./fixtures";
import { deferred } from "./storageFakes";

export const START_MS = Date.parse("2026-12-16T12:00:00.000Z");
export const OTHER = "acct_ZZZZZZZZZZZZZZZZZZZZZZ";
export const OTHER_FRIENDSHIP = "fshp_YYYYYYYYYYYYYYYYYYYYYY";
export const CALL_B = "call_EEEEEEEEEEEEEEEEEEEEEE";
export const CALL_C = "call_FFFFFFFFFFFFFFFFFFFFFF";
const EVENT_ID = "evt_HHHHHHHHHHHHHHHHHHHHHH";

/** A manual clock. `advance` fires due timers in order; `skip` moves time WITHOUT firing them (a delayed timer). */
export class FakeClock {
  private current = START_MS;
  private nextId = 0;
  private timers: { id: number; at: number; run: () => void }[] = [];
  readonly now = (): number => this.current;
  readonly setTimer = (run: () => void, delayMs: number): (() => void) => {
    const id = (this.nextId += 1);
    this.timers = [...this.timers, { id, at: this.current + delayMs, run }];
    return () => {
      this.timers = this.timers.filter((timer) => timer.id !== id);
    };
  };

  advance(ms: number): void {
    const target = this.current + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (due === undefined) break;
      this.timers = this.timers.filter((timer) => timer.id !== due.id);
      this.current = Math.max(this.current, due.at);
      due.run();
    }
    this.current = target;
  }

  skip(ms: number): void {
    this.current += ms;
  }

  pendingTimers(): number {
    return this.timers.length;
  }
}

export interface Pending<T> {
  op: string;
  args: readonly unknown[];
  signal: AbortSignal | undefined;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

/** A call API whose every request waits for the test to answer it. `log` records requests in start order. */
export class FakeApi implements CallApi {
  readonly requests: Pending<CallView>[] = [];
  readonly tokenRequests: Pending<RoomToken>[] = [];
  /** Every `fetchRoomToken` call by call id, in BOTH token modes (`tokenRequests` only records manual-mode requests). */
  readonly tokenCalls: string[] = [];
  /** `auto` answers every token request at once with a valid token; `manual` leaves each for the test to answer. */
  constructor(
    private readonly log: string[],
    private readonly tokens: { mode: "auto" | "manual"; now: () => number } = { mode: "manual", now: () => START_MS },
  ) {}

  private request(op: string, args: readonly unknown[], signal: AbortSignal | undefined): Promise<CallView> {
    const wait = deferred<CallView>();
    this.log.push(`api:${op}`);
    this.requests.push({ op, args, signal, resolve: wait.resolve, reject: wait.reject });
    return wait.promise;
  }

  createCall = (friendshipId: string, signal?: AbortSignal) => this.request("create", [friendshipId], signal);
  getCall = (callId: string, signal?: AbortSignal) => this.request("get", [callId], signal);
  act = (callId: string, action: CallActionName, signal?: AbortSignal) => this.request(action, [callId], signal);
  fetchRoomToken = (callId: string, signal?: AbortSignal): Promise<RoomToken> => {
    this.log.push("api:token");
    this.tokenCalls.push(callId);
    if (this.tokens.mode === "auto") return Promise.resolve(validToken(this.tokens.now()));
    const wait = deferred<RoomToken>();
    this.tokenRequests.push({ op: "token", args: [callId], signal, resolve: wait.resolve, reject: wait.reject });
    return wait.promise;
  };

  /** The requests of one kind, oldest first. */
  of(op: string): Pending<CallView>[] {
    return this.requests.filter((request) => request.op === op);
  }

  last(op: string): Pending<CallView> {
    const found = this.of(op).at(-1);
    if (found === undefined) throw new Error(`no ${op} request was sent`);
    return found;
  }
}

export const validToken = (nowMs: number, lifetimeMs = 30_000): RoomToken => ({
  token: "jwt-fake",
  serverUrl: "wss://rtc.example.test",
  expiresAtMs: nowMs + lifetimeMs,
});

export const CONNECTED_STATE: MediaState = {
  roomConnected: true,
  peerPresent: true,
  publication: { present: true, audio: true, owned: true, trackPresent: true, trackLive: true, trackEnabled: true, nativeMuted: false, sdkTrackMuted: false, publicationMuted: false },
};

/** A join handle whose media state the test drives. `change` notifies subscribers, like the room adapter does. */
export class FakeHandle implements MediaJoin {
  private current: MediaState;
  private listeners: (() => void)[] = [];
  released = 0;
  constructor(initial: MediaState = CONNECTED_STATE) {
    this.current = initial;
  }

  /** Test switches: an adapter whose unsubscribe does nothing, and one whose state read throws. */
  leakyUnsubscribe = false;
  throwOnState = false;

  release = (): void => {
    this.released += 1;
  };

  /** How often capture was started, and how many listeners were attached when it was. */
  captureBegins = 0;
  listenersAtCapture: number | null = null;
  beginCapture = (): void => {
    this.captureBegins += 1;
    this.listenersAtCapture = this.listeners.length;
  };

  state = (): MediaState => {
    if (this.throwOnState) throw new Error("native");
    return this.current;
  };
  subscribe = (listener: () => void): (() => void) => {
    this.listeners = [...this.listeners, listener];
    return () => {
      if (!this.leakyUnsubscribe) this.listeners = this.listeners.filter((item) => item !== listener);
    };
  };

  /** Replaces the state and notifies (the adapter's room, publication, mute and track-end listeners). */
  change(next: MediaState): void {
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  /** Replaces the state WITHOUT notifying: a change that happens during the handoff, before a listener exists. */
  setSilently(next: MediaState): void {
    this.current = next;
  }

  listenerCount(): number {
    return this.listeners.length;
  }
}

export class FakeMedia implements MediaPort {
  readonly joins: { callId: string; gen: number; signal: AbortSignal; token: MediaJoinRequest["token"]; resolve: (join: MediaJoin) => void; reject: (error: unknown) => void }[] = [];
  releases: string[] = [];
  constructor(private readonly log: string[]) {}

  join: MediaPort["join"] = (request) => {
    const wait = deferred<MediaJoin>();
    const index = this.joins.length;
    this.log.push("media:join");
    this.joins.push({ ...request, resolve: wait.resolve, reject: wait.reject });
    return wait.promise.then((join) => ({
      release: () => {
        this.log.push("media:release");
        this.releases.push(`${request.callId}#${index}`);
        join.release();
      },
      state: () => join.state(),
      subscribe: (listener: () => void) => join.subscribe(listener),
      beginCapture: () => join.beginCapture(),
    }));
  };

  /** A join handle the test can resolve with (connected, owned audio publication by default). */
  handle(initial: MediaState = CONNECTED_STATE): FakeHandle {
    return new FakeHandle(initial);
  }
}

export interface Harness {
  controller: CallController;
  clock: FakeClock;
  api: FakeApi;
  media: FakeMedia;
  log: string[];
  blocks: { peer: string; resolve: () => void; reject: (error: unknown) => void }[];
}

export function makeHarness(options: { acceptEnabled?: boolean; selfId?: string; manualTokens?: boolean } = {}): Harness {
  const log: string[] = [];
  const clock = new FakeClock();
  const api = new FakeApi(log, { mode: options.manualTokens === true ? "manual" : "auto", now: clock.now });
  const media = new FakeMedia(log);
  const blocks: Harness["blocks"] = [];
  const controller = new CallController({
    api,
    selfId: options.selfId ?? ME,
    now: clock.now,
    setTimer: clock.setTimer,
    media,
    acceptEnabled: options.acceptEnabled ?? true,
    blockPeer: (peer) => {
      const wait = deferred();
      log.push("api:block");
      blocks.push({ peer, resolve: () => wait.resolve(), reject: wait.reject });
      return wait.promise;
    },
  });
  return { controller, clock, api, media, log, blocks };
}

export const iso = (ms: number): string => new Date(ms).toISOString();

/** A call row relative to the fake clock: ringing for `ringMs` from now (default 60 s). */
export function callAt(clock: FakeClock, overrides: Partial<Call> = {}, ringMs = 60_000): Call {
  return makeCall({ createdAt: iso(clock.now()), ringExpiresAt: iso(clock.now() + ringMs), ...overrides });
}

/** A call where the local account is the callee (the friend is calling). */
export const incoming = (clock: FakeClock, overrides: Partial<Call> = {}): Call =>
  callAt(clock, { caller: FRIEND, callee: ME, ...overrides });

export const view = (call: Call, acceptedByThisSession?: boolean): CallView => ({ call, acceptedByThisSession });

export const ringing = (call: Call): ServerEvent => ({ v: 1, eventId: EVENT_ID, type: "call.ringing", call } as ServerEvent);
export const callEvent = (type: "call.accepted" | "call.declined" | "call.expired" | "call.cancelled", callId: string = CALL_ID): ServerEvent =>
  ({ v: 1, eventId: EVENT_ID, type, callId }) as ServerEvent;
export const endedEvent = (callId: string = CALL_ID): ServerEvent =>
  ({ v: 1, eventId: EVENT_ID, type: "call.ended", callId, reason: "hangup" }) as ServerEvent;
export const blockEvent = (accountId: string): ServerEvent => ({ v: 1, eventId: EVENT_ID, type: "block.applied", accountId }) as ServerEvent;

export const apiError = (code: ApiErrorCode, status: number): ApiError => new ApiError(code, status);

/** Moves the clock in one second steps, letting promise continuations run after each step (no timer is jumped over). */
export async function elapse(clock: FakeClock, ms: number): Promise<void> {
  for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
    clock.advance(Math.min(1000, ms - elapsed));
    await settle();
  }
}

/** Let queued promise continuations run. */
export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
};

/** Drives an incoming call to `incomingRinging`, accepted through the gate to `accepting`. */
export async function acceptingCall(harness: Harness, overrides: Partial<Call> = {}) {
  const call = incoming(harness.clock, overrides);
  harness.controller.handleEvent(ringing(call));
  const ring = harness.controller.snapshot();
  harness.controller.accept(ring.gen, call.id);
  await settle();
  return { call, snapshot: harness.controller.snapshot() };
}

/** Drives an outgoing call to `outgoingRinging` (reply bound). */
export async function ringingOutgoing(harness: Harness, overrides: Partial<Call> = {}, ringMs = 60_000) {
  harness.controller.start(FRIENDSHIP, FRIEND);
  const call = callAt(harness.clock, overrides, ringMs);
  harness.api.last("create").resolve(view(call));
  await settle();
  return { call, snapshot: harness.controller.snapshot() };
}

export { CALL_ID, FRIEND, FRIENDSHIP, ME };

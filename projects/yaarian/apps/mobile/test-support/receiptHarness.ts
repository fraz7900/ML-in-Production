/**
 * T-028 slice 3b: a fake consent server and API that issue DISTINCT receipts from a realistic history (D-106).
 * - The server keeps the viewer's last confirmed projection, its revision and a private generation. An offer is
 *   issued at the generation the server had when the request was handled (the request's send time for a GET or PUT,
 *   the event's own time for an event); a confirmation succeeds only while that generation is current, and every
 *   success rotates it. A second offer at the same base therefore conflicts (one of two competing offers wins).
 * - `answer.resolve(state)` answers a GET or PUT with an offer for `state` issued at the REQUEST's generation, so a
 *   late answer is a stale base. `answer.resolve(offer)` passes an already issued offer through (an echo shares it).
 * - Confirmations complete on settle (a microtask) unless the test holds them; each POST is recorded in `posts`.
 */
import type { CallConsentOffer, CallConsentState } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { ConsentSyncV2, type ConsentOfferApi } from "../src/viewmodel/consentSyncV2";
import { FRIENDSHIP } from "./fixtures";
import { deferred } from "./storageFakes";

export const state = (mine: boolean, mutual = false, warmedUp = true): CallConsentState => ({ friendshipId: FRIENDSHIP, warmedUp, mine, mutual }) as CallConsentState;
export const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A well-formed `cr1_` receipt (346 characters) that is unique per `n`. */
export const makeReceipt = (n: number): string => `cr1_${n.toString(36).padStart(341, "A")}A`;

type Projection = Pick<CallConsentState, "mine" | "mutual" | "warmedUp">;
const projectionOf = ({ mine, mutual, warmedUp }: Projection): Projection => ({ mine, mutual, warmedUp });
const sameProjection = (a: Projection, b: Projection) => a.mine === b.mine && a.mutual === b.mutual && a.warmedUp === b.warmedUp;

export class ReceiptServer {
  confirmed: Projection | null = null;
  revision = 0;
  generation = 0;
  private issuedCount = 0;
  private readonly issued = new Map<string, { generation: number; projection: Projection; expired: boolean }>();

  issue(value: CallConsentState, generation: number = this.generation): CallConsentOffer {
    this.issuedCount += 1;
    const receipt = makeReceipt(this.issuedCount);
    this.issued.set(receipt, { generation, projection: projectionOf(value), expired: false });
    return { ...value, receipt } as CallConsentOffer;
  }

  expire(offer: CallConsentOffer): void {
    this.issued.get(offer.receipt)!.expired = true;
  }

  /** The server's side of `POST confirm`: the revision after recording the OFFERED projection, or the HTTP error. */
  confirm(receipt: string): number {
    const record = this.issued.get(receipt);
    if (record === undefined) throw new ApiError("conflict", 409);
    if (record.expired) throw new ApiError("receipt_expired", 410);
    if (record.generation !== this.generation) throw new ApiError("conflict", 409);
    const changed = this.confirmed === null || !sameProjection(this.confirmed, record.projection);
    this.revision = this.confirmed === null ? 1 : this.revision + (changed ? 1 : 0);
    this.confirmed = record.projection;
    this.generation += 1; // rotated on EVERY success, including equality
    return this.revision;
  }
}

export interface Answer {
  resolve(value: CallConsentState | CallConsentOffer): void;
  reject(reason: unknown): void;
}

export interface Post {
  receipt: string;
  /** Runs the server's side (the write is durable) without answering the client. */
  commit(): number;
  /** Answers the client with the committed revision. */
  reply(): void;
  /** commit then reply. */
  confirm(): number;
  /** The client sees this failure (a lost reply after `commit`, or a refusal). */
  fail(reason: unknown): void;
  settled: boolean;
  /** The failure the client saw, if any. */
  error: unknown;
}

export interface HarnessOptions {
  /** Hold every POST until the test settles it. */
  hold?: boolean;
  /** Share one server between two sessions of the same viewer. */
  server?: ReceiptServer;
  schedule?: (run: () => void, delayMs: number) => () => void;
  events?: { subscribe(listener: (event: never) => void): () => void };
}

/** The fake server and offer API alone (no sync), for tests that build the sync through a session scope. */
export function receiptApi(options: Pick<HarnessOptions, "hold" | "server"> = {}) {
  const server = options.server ?? new ReceiptServer();
  const puts: { enabled: boolean; answer: Answer }[] = [];
  const gets: { answer: Answer }[] = [];
  const posts: Post[] = [];
  let held = options.hold ?? false;

  const answerFor = (answered: ReturnType<typeof deferred<CallConsentOffer>>, generation: number): Answer => ({
    resolve: (value) => answered.resolve("receipt" in value ? value : server.issue(value, generation)),
    reject: answered.reject,
  });

  const settleAuto = (post: Post) => void Promise.resolve().then(() => !post.settled && post.confirm());

  const mocks = {
    getCallConsentOffer: jest.fn(() => {
      const answered = deferred<CallConsentOffer>();
      gets.push({ answer: answerFor(answered, server.generation) });
      return answered.promise;
    }),
    setCallConsentOffer: jest.fn((input: { enabled: boolean }) => {
      const answered = deferred<CallConsentOffer>();
      puts.push({ enabled: input.enabled, answer: answerFor(answered, server.generation) });
      return answered.promise;
    }),
    confirmCallConsent: jest.fn((_friendship: string, receipt: string) => {
      const answered = deferred<{ revision: number }>();
      let revision: number | null = null;
      const post: Post = {
        receipt,
        settled: false,
        error: null,
        commit: () => (revision ??= server.confirm(receipt)),
        reply: () => {
          post.settled = true;
          answered.resolve({ revision: revision! });
        },
        confirm: () => {
          try {
            post.commit();
          } catch (error) {
            post.fail(error); // the server's refusal (conflict, receipt_expired) reaches the client
            return -1;
          }
          post.reply();
          return revision!;
        },
        fail: (reason) => {
          post.settled = true;
          post.error = reason;
          answered.reject(reason);
        },
      };
      posts.push(post);
      if (!held) settleAuto(post);
      return answered.promise;
    }),
  };
  // The names the v1 tests use for counting, so an unlisted `toHaveBeenCalledTimes` line reads the same.
  const api = { ...mocks, getCallConsent: mocks.getCallConsentOffer, setCallConsent: mocks.setCallConsentOffer };

  return {
    api,
    /** What the scope or sync is given as its API. */
    offerApi: mocks as unknown as ConsentOfferApi,
    server,
    puts,
    gets,
    posts,
    /** From now on POSTs wait for the test. */
    hold: () => void (held = true),
    /** Settles every POST that is waiting and lets later ones complete on settle. */
    release: () => {
      held = false;
      for (const post of posts.filter((item) => !item.settled)) settleAuto(post);
    },
  };
}

export function receiptHarness(options: HarnessOptions = {}) {
  const fake = receiptApi(options);
  const sync = new ConsentSyncV2(fake.offerApi, FRIENDSHIP, options.events as never, { schedule: options.schedule });
  return {
    ...fake,
    sync,
    /** A live consent.updated event for the viewer: an offer issued now, delivered to the sync. */
    event: (value: CallConsentState | CallConsentOffer): CallConsentOffer => {
      const offer = "receipt" in value ? value : fake.server.issue(value);
      sync.onEvent(offer);
      return offer;
    },
  };
}

export type ReceiptHarness = ReturnType<typeof receiptHarness>;

/** The initial load: the first GET answers `initial`, which is confirmed as revision 1. */
export async function loadedHarness(initial: CallConsentState, options: HarnessOptions = {}): Promise<ReceiptHarness> {
  const t = receiptHarness(options);
  const loading = t.sync.load();
  t.gets[0]!.answer.resolve(initial);
  await loading;
  return t;
}

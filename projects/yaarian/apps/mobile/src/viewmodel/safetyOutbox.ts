/**
 * Blocks and reports that failed where nobody could see it (F-T-033-541, D-351). They belong to the signed-in session,
 * not to a screen: the session scope owns this, so sign-out and an ended sign-in empty it. In memory only, never on the
 * phone's storage and never in a log. Nothing is sent again by itself.
 *
 * A failure here does not mean that the server did nothing: the answer may be lost after the request was stored, so the
 * words say "may not" (F-T-033-581). The server's own `block.applied` counts as a success.
 */
import type { AccountId, Report } from "@yaarian/shared";

import type { ApiClient } from "../api/client";
import type { CallController } from "../calls/CallController";
import type { EventBus } from "../events/bus";
import type { ScopeOwned, SessionScope } from "../sync/sessionScope";

export type SafetyRequest = { kind: "block"; accountId: AccountId } | { kind: "report"; report: Report };

export interface UnsentPerson {
  accountId: AccountId;
  /** Null where the app does not know the person's handle; an id is never shown. */
  name: string | null;
  requests: readonly SafetyRequest[];
  /** "Try again" is under way. */
  sending: boolean;
}

/** A failed Block that the ended call of generation `gen` is saying on its own screen. */
export interface SaidOnCall {
  accountId: AccountId;
  gen: number;
}

/** The call controller's Block, which stops a call with that person before it sends. */
export type BlockPeer = (accountId: AccountId) => Promise<"ok" | "failed">;

/** `unseen`: no screen is acting on this success itself, so whoever shows the person now should. */
export type SentListener = (request: SafetyRequest, unseen: boolean) => void;

export const personOf = (request: SafetyRequest): AccountId =>
  request.kind === "block" ? request.accountId : request.report.targetAccountId;

/** The same request: a block of the same person, or a report with every field equal. */
export const keyOf = (request: SafetyRequest): string =>
  request.kind === "block" ? `block ${request.accountId}` : `report ${JSON.stringify(request.report, Object.keys(request.report).sort())}`;

/** One line for each kind of request that is still unsent. */
export function unsentText({ name, requests }: UnsentPerson): string {
  const lines = [
    requests.some((request) => request.kind === "block") ? `${name ?? "This person"} may not be blocked. Try again.` : null,
    requests.some((request) => request.kind === "report") ? `Your report about ${name ?? "this person"} may not have been sent. Try again.` : null,
  ];
  return lines.filter((line) => line !== null).join("\n");
}

export class SafetyOutbox implements ScopeOwned {
  /** The newest failure is last. */
  private people: readonly UnsentPerson[] = [];
  private onCall: SaidOnCall | null = null;
  private stopWatchingCall: () => void = () => undefined;
  /** Orders attempts and successes: a success speaks only for attempts that started before it (F-T-033-583). */
  private clock = 0;
  /** When the server last accepted each request. A report with words of the person's own is not remembered. */
  private readonly delivered = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly sentListeners = new Set<SentListener>();
  private readonly stopEvents: () => void;
  private closed = false;

  constructor(
    private readonly api: Pick<ApiClient, "block" | "report">,
    events: Pick<EventBus, "subscribe">,
  ) {
    this.stopEvents = events.subscribe((event) => {
      if (event.type === "block.applied") this.sent({ kind: "block", accountId: event.accountId });
    });
  }

  getSnapshot = (): readonly UnsentPerson[] => this.people;

  getSaidOnCall = (): SaidOnCall | null => this.onCall;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Told of every success, so that a screen can drop its old failure. */
  onSent = (listener: SentListener): (() => void) => {
    this.sentListeners.add(listener);
    return () => void this.sentListeners.delete(listener);
  };

  /** Call when a request starts; give the number back if it fails. */
  started(): number {
    return ++this.clock;
  }

  /** A request that started at `since` failed and its screen could not say so. */
  keep(request: SafetyRequest, name: string | null, since = 0): void {
    const key = keyOf(request);
    if (this.closed || this.deliveredAfter(key, since)) return;
    const accountId = personOf(request);
    const old = this.find(accountId);
    const requests = [...(old?.requests ?? []).filter((item) => keyOf(item) !== key), request];
    const person = { accountId, name: name ?? old?.name ?? null, requests, sending: old?.sending ?? false };
    this.publish([...this.people.filter((item) => item.accountId !== accountId), person]);
  }

  /**
   * A Block made on a call failed. While the ended call of generation `gen` is there, its screen says so, also after the
   * screen is built again (F-T-033-582). If another call replaces it before the person closed it, the box takes over.
   */
  failedOnCall(
    request: SafetyRequest & { kind: "block" },
    name: string | null,
    since: number,
    gen: number,
    calls: Pick<CallController, "snapshot" | "subscribe">,
  ): void {
    if (this.closed || this.deliveredAfter(keyOf(request), since)) return;
    if (calls.snapshot().gen !== gen) return this.keep(request, name, since);
    this.forgetCall();
    this.onCall = { accountId: request.accountId, gen };
    this.stopWatchingCall = calls.subscribe((snapshot) => {
      if (snapshot.gen === gen) return;
      this.forgetCall();
      this.keep(request, name, since);
    });
    this.publish(this.people);
  }

  /** The person closed the ended call: they have read what it said. */
  readOnCall(gen: number): void {
    if (this.onCall?.gen !== gen) return;
    this.forgetCall();
    this.publish(this.people);
  }

  /** The server has accepted this request, whoever sent it. */
  sent(request: SafetyRequest, unseen = false): void {
    if (this.closed) return;
    const key = keyOf(request);
    if (request.kind === "block" || request.report.text === undefined) this.delivered.set(key, ++this.clock);
    if (request.kind === "block" && this.onCall?.accountId === request.accountId) this.forgetCall();
    this.publish(
      this.people
        .map((person) => ({ ...person, requests: person.requests.filter((item) => keyOf(item) !== key) }))
        .filter((person) => person.requests.length > 0),
    );
    for (const listener of [...this.sentListeners]) listener(request, unseen);
  }

  /** "Try again": each held request about this person once. What fails again stays, or comes back. */
  async retry(accountId: AccountId, blockPeer?: BlockPeer): Promise<void> {
    const person = this.find(accountId);
    if (person === undefined || person.sending) return;
    this.setSending(accountId, true);
    await Promise.all(person.requests.map((request) => this.sendAgain(request, person.name, blockPeer)));
    this.setSending(accountId, false);
  }

  /** "Close": the person has seen it. */
  dismiss(accountId: AccountId): void {
    this.publish(this.people.filter((person) => person.accountId !== accountId));
  }

  finish(): Promise<void> {
    this.close();
    return Promise.resolve();
  }

  close(): void {
    this.closed = true;
    this.stopEvents();
    this.forgetCall();
    this.delivered.clear();
    this.sentListeners.clear();
    this.publish([]);
    this.listeners.clear();
  }

  private async sendAgain(request: SafetyRequest, name: string | null, blockPeer: BlockPeer | undefined): Promise<void> {
    const since = this.started();
    let accepted = true;
    try {
      if (request.kind === "report") await this.api.report(request.report);
      else if (blockPeer === undefined) await this.api.block({ accountId: request.accountId });
      else accepted = (await blockPeer(request.accountId)) === "ok";
    } catch {
      accepted = false;
    }
    // `block.applied` can arrive although the answer says otherwise.
    if (accepted || this.deliveredAfter(keyOf(request), since)) return this.sent(request, true);
    // "Close" while this was under way meant "tell me if it fails again" (F-T-033-584).
    if (!this.find(personOf(request))?.requests.some((item) => keyOf(item) === keyOf(request))) this.keep(request, name, since);
  }

  private deliveredAfter(key: string, since: number): boolean {
    return (this.delivered.get(key) ?? 0) > since;
  }

  private forgetCall(): void {
    this.stopWatchingCall();
    this.stopWatchingCall = () => undefined;
    this.onCall = null;
  }

  private find(accountId: AccountId): UnsentPerson | undefined {
    return this.people.find((person) => person.accountId === accountId);
  }

  private setSending(accountId: AccountId, sending: boolean): void {
    this.publish(this.people.map((person) => (person.accountId === accountId ? { ...person, sending } : person)));
  }

  private publish(people: readonly UnsentPerson[]): void {
    this.people = people;
    for (const listener of [...this.listeners]) listener();
  }
}

/** The session's one box; null once the scope drains or is closed. */
export function safetyOutboxFor(scope: SessionScope): SafetyOutbox | null {
  return scope.owned("safety", ({ api, bus }) => new SafetyOutbox(api, bus));
}

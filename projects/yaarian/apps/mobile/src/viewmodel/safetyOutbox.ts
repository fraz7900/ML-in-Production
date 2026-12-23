/**
 * Blocks and reports that failed where nobody could see it (F-T-033-541, D-351). They belong to the signed-in session,
 * not to a screen: the session scope owns this, so sign-out and an ended sign-in empty it. In memory only, never on the
 * phone's storage and never in a log. Nothing is sent again by itself.
 */
import type { AccountId, Report } from "@yaarian/shared";

import type { ApiClient } from "../api/client";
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

/** The call controller's Block, which stops a call with that person before it sends. */
export type BlockPeer = (accountId: AccountId) => Promise<"ok" | "failed">;

export const personOf = (request: SafetyRequest): AccountId =>
  request.kind === "block" ? request.accountId : request.report.targetAccountId;

/** The same request: a block of the same person, or a report with every field equal. */
const keyOf = (request: SafetyRequest): string =>
  request.kind === "block" ? `block ${request.accountId}` : `report ${JSON.stringify(request.report, Object.keys(request.report).sort())}`;

/** One line for each kind of request that is still unsent. */
export function unsentText({ name, requests }: UnsentPerson): string {
  const who = name ?? "this person";
  const lines = [
    requests.some((request) => request.kind === "block") ? `Couldn't block ${who}. Try again.` : null,
    requests.some((request) => request.kind === "report") ? `Couldn't send your report about ${who}. Try again.` : null,
  ];
  return lines.filter((line) => line !== null).join("\n");
}

export class SafetyOutbox implements ScopeOwned {
  /** The newest failure is last. */
  private people: readonly UnsentPerson[] = [];
  /**
   * What the server has accepted, so that a late failure of an earlier attempt does not claim otherwise. A report with
   * words of the person's own is not remembered: its text is not kept once it is sent.
   */
  private readonly delivered = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly blockListeners = new Set<(accountId: AccountId) => void>();
  private closed = false;

  constructor(private readonly api: Pick<ApiClient, "block" | "report">) {}

  getSnapshot = (): readonly UnsentPerson[] => this.people;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Told when a block that was sent again from the box succeeded: a screen's own block it handles itself. */
  onRetriedBlock = (listener: (accountId: AccountId) => void): (() => void) => {
    this.blockListeners.add(listener);
    return () => void this.blockListeners.delete(listener);
  };

  /** A request failed and its screen could not say so. */
  keep(request: SafetyRequest, name: string | null): void {
    const key = keyOf(request);
    if (this.closed || this.delivered.has(key)) return;
    const accountId = personOf(request);
    const old = this.find(accountId);
    const requests = [...(old?.requests ?? []).filter((item) => keyOf(item) !== key), request];
    const person = { accountId, name: name ?? old?.name ?? null, requests, sending: old?.sending ?? false };
    this.publish([...this.people.filter((item) => item.accountId !== accountId), person]);
  }

  /** The server has accepted this request, whoever sent it. */
  sent(request: SafetyRequest): void {
    if (this.closed) return;
    const key = keyOf(request);
    if (request.kind === "block" || request.report.text === undefined) this.delivered.add(key);
    this.publish(
      this.people
        .map((person) => ({ ...person, requests: person.requests.filter((item) => keyOf(item) !== key) }))
        .filter((person) => person.requests.length > 0),
    );
  }

  /** "Try again": each held request about this person once. What fails again stays. */
  async retry(accountId: AccountId, blockPeer?: BlockPeer): Promise<void> {
    const person = this.find(accountId);
    if (person === undefined || person.sending) return;
    this.setSending(accountId, true);
    await Promise.all(person.requests.map((request) => this.sendAgain(request, blockPeer)));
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
    this.delivered.clear();
    this.blockListeners.clear();
    this.publish([]);
    this.listeners.clear();
  }

  private async sendAgain(request: SafetyRequest, blockPeer: BlockPeer | undefined): Promise<void> {
    try {
      if (request.kind === "report") await this.api.report(request.report);
      else if (blockPeer === undefined) await this.api.block({ accountId: request.accountId });
      else if ((await blockPeer(request.accountId)) === "failed") return;
    } catch {
      return; // it stays in the box, which is what says so
    }
    this.sent(request);
    if (request.kind === "block") for (const listener of [...this.blockListeners]) listener(request.accountId);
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
  return scope.owned("safety", ({ api }) => new SafetyOutbox(api));
}

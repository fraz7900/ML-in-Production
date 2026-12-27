/**
 * Blocks and reports that failed where nobody could see it (F-T-033-541, D-351). They belong to the signed-in session,
 * not to a screen: the session scope owns this, so sign-out and an ended sign-in empty it. In memory only, never on the
 * phone's storage and never in a log. Nothing is sent again by itself.
 *
 * A failure here does not mean that the server did nothing: the answer may be lost after the request was stored, so the
 * words claim neither (F-T-033-581). The server's own `block.applied` counts as a success, and so does a late answer.
 *
 * The one rule for a failure that a screen says (F-T-033-621, 641): it is held until the same request has arrived or the
 * person closes it (the box, or the ended call). Going back is not reading (D-360): a screen that goes away, whoever
 * took it away, hands it to the box. Only one report of the session is on its way at a time (D-466).
 *
 * One more way out (F-T-053-43): when a newer report about the same person from the same place was sent, an older one
 * that was clearly refused goes, and an older one of unknown fate stays and is said to be an earlier version.
 */
import { REPORT_TEXT_MAX_LENGTH, type AccountId, type Report, type ReportContext } from "@yaarian/shared";

import type { ApiClient, SafetyRequest } from "../api/client";
import { ApiError } from "../api/errors";
import type { CallController } from "../calls/CallController";
import type { EventBus } from "../events/bus";
import type { ScopeOwned, SessionScope } from "../sync/sessionScope";

export type { SafetyRequest };

export interface UnsentPerson {
  accountId: AccountId;
  /** Null where the app does not know the person's handle; an id is never shown. */
  name: string | null;
  requests: readonly SafetyRequest[];
  /** "Try again" is under way. */
  sending: boolean;
  /** The report shown is an older version of one that was sent (F-T-053-43). */
  earlier?: boolean | undefined;
}

/** A failure that a screen is saying and that the person has not yet done anything with. */
export interface Said {
  request: SafetyRequest;
  name: string | null;
  since: number;
  screen: ReportContext;
  /** Set for a Block made on a call: the session holds it, and the ended call of this generation says it. */
  gen?: number;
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

export const reportsOf = ({ requests }: UnsentPerson) => requests.filter((request) => request.kind === "report");

/** One line for each kind of request that is still unsent. */
export function unsentText({ name, requests, earlier }: UnsentPerson): string {
  const who = name ?? "this person";
  const report =
    earlier === true
      ? `Your report about ${who} was sent. An earlier version may not have been sent. Try again.`
      : `Your report about ${who} may not have been sent. Try again.`;
  const lines = [
    requests.some((request) => request.kind === "block") ? `We don't know if ${who} is blocked. Try again.` : null,
    requests.some((request) => request.kind === "report") ? report : null,
  ];
  return lines.filter((line) => line !== null).join("\n");
}

/** The app's own check refuses these words before anything is sent. */
export const wordsTooLong = (request: SafetyRequest): boolean =>
  request.kind === "report" && (request.report.text?.length ?? 0) > REPORT_TEXT_MAX_LENGTH;

/** A clear "no" to the request as it is: the server does not have it, and would not take it again. */
export const refusedAsItIs = (request: SafetyRequest, error: unknown): boolean =>
  error instanceof ApiError ? error.code === "invalid_request" || error.code === "bad_request" : wordsTooLong(request);

/** The place of a report: from where, and about what there. */
const placeOfReport = (request: SafetyRequest): string =>
  request.kind === "block" ? "" : `${personOf(request)} ${request.report.context} ${request.report.messageId} ${request.report.callId}`;

const draftKeyOf = (report: Report): string =>
  `${report.targetAccountId}\0${report.context}\0${report.messageId ?? ""}`;

/** The places whose own "Close" may give up words that were typed or shown there (F-T-053-41). */
export const callPlace = (call: string | number): string => `call ${call}`; // the call's id, once it has one
export const cardPlace = (requestId: string): string => `card ${requestId}`;

export class SafetyOutbox implements ScopeOwned {
  /** The newest failure is last. */
  private people: readonly UnsentPerson[] = [];
  private said: readonly Said[] = [];
  private stopWatchingCall: () => void = () => undefined;
  /** Orders attempts and successes: a success speaks only for attempts that started before it (F-T-033-583). */
  private clock = 0;
  /** When the server last accepted each request. A report with words of the person's own is not remembered. */
  private readonly delivered = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly sentListeners = new Map<SentListener, boolean>();
  private readonly stopEvents: () => void;
  private readonly stopLate: () => void;
  private closed = false;
  private reportOnWay = false;
  /** Whether the current `sent()` receipt's thanks has already been claimed by a listener. */
  private thanksClaimed = false;
  /** Single waiting late-report thanks for this sign-in (number and said flag only, no words or person). */
  private thanksSeq = 0;
  private waitingThanks: { id: number; said: boolean } | null = null;
  /** Message ids with a report currently on the way (attempt -> id) or already accepted (ids only, never words). */
  private readonly reportingMessageIds = new Map<number, string>();
  private readonly reportedMessageIds = new Set<string>();
  /** Words for a report that the server does not have yet, by person (T-053 S9). In memory only, like all here. */
  private readonly drafts = new Map<AccountId, { words: string }>();
  /** Per-form drafts keyed by person, place, and message (F-T-048-579). */
  private readonly scopedDrafts = new Map<string, { words: string }>();
  /** Draft shown when the form last submitted this report, including an inherited fallback. */
  private readonly submittedDrafts = new Map<string, { words: string }>();
  /** Exact draft shown at each place, so Close drops only that form's text (F-T-048-579). */
  private readonly placeDraft = new Map<string, { scopedKey?: string; draft: { words: string } }>();
  /** Which message's report form is currently showing the person's draft (579). */
  private readonly openMessageForm = new Map<AccountId, string>();
  /** Every open report form (with or without a messageId), by instance token (661). */
  private readonly openForms = new Set<object>();
  /** For each report: when it was last sent from a form, and whether every answer to it was a clear refusal. */
  private readonly written = new Map<string, number>();
  private readonly refused = new Map<string, boolean>();
  /** Unsent reports of which a newer version was sent: they are said as such. */
  private readonly older = new Set<string>();
  /** Reports with words that are on their way, and those attempts whose equal has arrived meanwhile (F-T-053-62). */
  private readonly flying = new Map<number, string>();
  private readonly arrived = new Set<number>();

  constructor(
    private readonly api: Pick<ApiClient, "block" | "report"> & Partial<Pick<ApiClient, "lateSuccess">>,
    events: Pick<EventBus, "subscribe">,
  ) {
    this.stopEvents = events.subscribe((event) => {
      if (event.type === "block.applied") this.sent({ kind: "block", accountId: event.accountId });
    });
    const late = (request: SafetyRequest) => this.sent(request, true); // no screen acts on it itself (643)
    api.lateSuccess?.add(late);
    this.stopLate = () => void api.lateSuccess?.delete(late);
  }

  getSnapshot = (): readonly UnsentPerson[] => this.people;

  /** The failed Block that an ended call is saying, if any. */
  getSaidOnCall = (): Said | null => this.said.find((item) => item.gen !== undefined) ?? null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Told of every success, so that a screen can drop its old failure. Fallback listeners run after panels. */
  onSent = (listener: SentListener, options?: { fallback?: boolean }): (() => void) => {
    this.sentListeners.set(listener, options?.fallback === true);
    return () => void this.sentListeners.delete(listener);
  };

  /** Claims the thanks for the receipt currently being delivered; true only for the first caller. */
  claimThanks = (): boolean => {
    if (this.thanksClaimed) return false;
    this.thanksClaimed = true;
    return true;
  };

  getWaitingThanks = (): { id: number; said: boolean } | null => this.waitingThanks;

  /** Stores a report thanks that no screen claimed. */
  queueThanks(): void {
    if (this.closed) return;
    this.waitingThanks = { id: ++this.thanksSeq, said: false };
    this.publish(this.people);
  }

  /** Marks receipt `id` as said once it has actually stood uncovered. */
  markThanksSaid(id: number): boolean {
    if (this.closed || this.waitingThanks === null || this.waitingThanks.id !== id || this.waitingThanks.said) return false;
    this.waitingThanks = { id, said: true };
    this.publish(this.people);
    return true;
  }

  /** Clears a waiting thanks that has already been said; silent no-op if none or still unsaid. */
  clearThanksIfSaid(): void {
    if (this.closed || this.waitingThanks === null || !this.waitingThanks.said) return;
    this.waitingThanks = null;
    this.publish(this.people);
  }

  getReportOnWay = (): boolean => this.reportOnWay;

  messageReported = (messageId: string): boolean =>
    this.reportedMessageIds.has(messageId) || [...this.reportingMessageIds.values()].includes(messageId);

  draft = (accountId: AccountId): string => this.drafts.get(accountId)?.words ?? "";

  draftFor = (accountId: AccountId, scopeKey: string): string => {
    const key = `${accountId}\0${scopeKey}`;
    return this.scopedDrafts.get(key)?.words ?? this.draft(accountId);
  };

  setDraftFor(accountId: AccountId, scopeKey: string, words: string): void {
    if (this.closed) return;
    const key = `${accountId}\0${scopeKey}`;
    const draft = { words };
    this.scopedDrafts.set(key, draft);
    if (words === "") this.forgetDraft(accountId);
    else this.drafts.set(accountId, draft);
    this.publish(this.people);
  }

  /** Empty words are no draft. */
  setDraft(accountId: AccountId, words: string): void {
    if (this.closed) return;
    if (words === "") this.forgetDraft(accountId);
    else this.drafts.set(accountId, { words });
    this.publish(this.people);
  }

  /** A form at `place` shows the words about this person, or they were typed there. */
  draftShownAt(accountId: AccountId, place: string, scopeKey?: string): void {
    const key = `${accountId}\0${place}`;
    const scopedKey = scopeKey === undefined ? undefined : `${accountId}\0${scopeKey}`;
    const draft = (scopedKey === undefined ? undefined : this.scopedDrafts.get(scopedKey)) ?? this.drafts.get(accountId);
    if (!draft?.words) this.placeDraft.delete(key);
    else this.placeDraft.set(key, { ...(scopedKey === undefined ? {} : { scopedKey }), draft });
  }

  /** "Close" at `place`: it gives up only words that were typed or shown there (F-T-048-579). */
  giveUpDraft(accountId: AccountId, place: string): void {
    const key = `${accountId}\0${place}`;
    const held = this.placeDraft.get(key);
    if (held === undefined) return;
    this.placeDraft.delete(key);
    if (held.scopedKey !== undefined && this.scopedDrafts.get(held.scopedKey) === held.draft) this.scopedDrafts.set(held.scopedKey, { words: "" });
    if (this.drafts.get(accountId) === held.draft) this.setDraft(accountId, "");
    else this.publish(this.people);
  }

  /** Tracks which message's report form is currently open for `accountId` (579). */
  setOpenMessageForm(accountId: AccountId, messageId: string | null): void {
    if (messageId === null) this.openMessageForm.delete(accountId);
    else this.openMessageForm.set(accountId, messageId);
    this.publish(this.people);
  }

  hasOpenMessageForm = (): boolean => this.openMessageForm.size > 0;

  setFormOpen(token: object, open: boolean): void {
    if (open) this.openForms.add(token);
    else this.openForms.delete(token);
    this.publish(this.people);
  }

  hasOpenForm = (): boolean => this.openForms.size > 0;

  private forgetDraft(accountId: AccountId): void {
    this.drafts.delete(accountId);
  }

  /** The words that were sent are done with; others that were typed since, or belonging to another form (579), stay. */
  private forgetDraftOf(request: SafetyRequest, sent = false): void {
    if (request.kind !== "report" || request.report.text === undefined) return;
    const key = keyOf(request);
    const draft = this.submittedDrafts.get(key);
    this.submittedDrafts.delete(key);
    const scopeKey = draftKeyOf(request.report);
    const current = this.scopedDrafts.get(scopeKey);
    const person = request.report.targetAccountId;
    const fallback = this.drafts.get(person);
    // An empty scoped entry keeps an accepted form from inheriting the same words again.
    const clearScoped = sent
      ? (current ?? fallback)?.words.trim() === request.report.text
      : draft !== undefined && current === draft;
    if (clearScoped) this.scopedDrafts.set(scopeKey, { words: "" });
    const shownMsg = this.openMessageForm.get(person);
    if (shownMsg !== undefined && request.report.messageId !== undefined && shownMsg !== request.report.messageId) return;
    if (fallback !== undefined && (fallback === draft || (sent && clearScoped && fallback === current))) this.forgetDraft(person);
  }

  /** An attempt failed. Once an answer left the fate of a request open, it stays open. */
  failed(request: SafetyRequest, error: unknown): void {
    if (this.closed) return;
    const key = keyOf(request);
    this.refused.set(key, this.refused.get(key) !== false && refusedAsItIs(request, error));
  }

  /**
   * A report was sent (F-T-053-43). Of the older unsent ones about the same person from the same place, those that were
   * clearly refused are gone with it; the others stay and are said to be earlier versions.
   */
  private supersede(request: SafetyRequest): void {
    const at = this.written.get(keyOf(request));
    if (request.kind !== "report" || at === undefined) return;
    const older = (item: SafetyRequest) =>
      placeOfReport(item) === placeOfReport(request) && (this.written.get(keyOf(item)) ?? at) < at;
    for (const item of this.people.flatMap(reportsOf).filter(older)) this.older.add(keyOf(item));
    const dropped = (item: SafetyRequest) => older(item) && this.refused.get(keyOf(item)) === true;
    const gone: readonly SafetyRequest[] = this.people.flatMap(reportsOf).filter(dropped);
    this.people = this.people
      .map((person) => ({ ...person, requests: person.requests.filter((item) => !gone.includes(item)) }))
      .filter((person) => person.requests.length > 0);
    for (const item of gone) this.unmark(keyOf(item));
  }

  /** Takes (true) or gives back the session's one place for a report (D-466). False: it is taken, send nothing. */
  reportUnderWay(onWay: boolean): boolean {
    if (onWay && this.reportOnWay) return false;
    this.reportOnWay = onWay;
    this.publish(this.people);
    return true;
  }

  /** Call when a screen starts a request; give the number back if it fails. */
  started(request: SafetyRequest): number {
    if (this.closed) return 0;
    const key = keyOf(request);
    if (request.kind === "report" && request.report.text !== undefined) {
      const draft = this.scopedDrafts.get(draftKeyOf(request.report)) ?? this.drafts.get(personOf(request));
      if (draft?.words.trim() === request.report.text) this.submittedDrafts.set(key, draft);
      else this.submittedDrafts.delete(key);
    }
    // A new report takes the panel's line: another report's failure that a screen was saying goes to the box (821, 841).
    if (request.kind === "report") this.toBox((item) => item.request.kind === "report" && keyOf(item.request) !== key);
    // A call's own message stays until the result: its Report and Block are shown only while it stands.
    else this.said = this.said.filter((item) => item.gen !== undefined || keyOf(item.request) !== key);
    if (this.closed) return 0;
    this.older.delete(key);
    this.written.set(key, this.clock + 1);
    return this.attempt(request);
  }

  /** A screen's attempt has had its answer, or no more is waited for. */
  settled(since: number): void {
    this.flying.delete(since);
    if (this.reportingMessageIds.delete(since)) this.publish(this.people);
  }

  private attempt(request: SafetyRequest): number {
    const since = ++this.clock;
    if (request.kind === "report" && request.report.text !== undefined) this.flying.set(since, keyOf(request));
    if (request.kind === "report" && request.report.messageId !== undefined) {
      this.reportingMessageIds.set(since, request.report.messageId);
      this.publish(this.people);
    }
    return since;
  }

  /** Nothing is kept by the text of a report that was sent, dropped or closed: it holds the words (F-T-053-61). */
  private unmark(key: string): void {
    this.submittedDrafts.delete(key);
    this.written.delete(key);
    this.refused.delete(key);
    this.older.delete(key);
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

  /** A screen says this failure now. */
  show(request: SafetyRequest, name: string | null, since: number, screen: ReportContext): void {
    const key = keyOf(request);
    if (this.closed || this.deliveredAfter(key, since)) return;
    this.said = [...this.said.filter((item) => keyOf(item.request) !== key), { request, name, since, screen }];
  }

  /** The person closed `screen`: they have had what it said. */
  read(screen: ReportContext): void {
    const dropped = this.said.filter((item) => item.screen === screen);
    this.said = this.said.filter((item) => item.screen !== screen);
    // Also the marks of what the box does not hold go: they are kept by the words (F-T-053-107).
    for (const { request } of dropped) {
      const key = keyOf(request);
      if (!this.find(personOf(request))?.requests.some((item) => keyOf(item) === key)) this.unmark(key);
    }
    this.publish(this.people);
  }

  /** `screen` went away without that: the box says what it was saying. An ended call is the session's and stays. */
  gone(screen: ReportContext): void {
    this.toBox((item) => item.screen === screen && item.gen === undefined);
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
    const shown = calls.snapshot();
    if (shown.gen !== gen || shown.phase !== "ended") return this.keep(request, name, since); // no ended screen to say it
    const others = this.said.filter((item) => item.gen === undefined);
    this.said = [...others, { request, name, since, screen: "call", gen }];
    this.stopWatchingCall();
    this.stopWatchingCall = calls.subscribe((snapshot) => {
      if (snapshot.gen === gen) return;
      this.stopWatchingCall();
      this.toBox((item) => item.gen === gen);
    });
    this.publish(this.people);
  }

  /** The server has accepted this request, whoever sent it. */
  sent(request: SafetyRequest, unseen = false): void {
    if (this.closed) return;
    const key = keyOf(request);
    if (request.kind === "report" && request.report.messageId !== undefined) this.reportedMessageIds.add(request.report.messageId);
    if (request.kind === "block" || request.report.text === undefined) this.delivered.set(key, ++this.clock);
    this.said = this.said.filter((item) => keyOf(item.request) !== key);
    this.forgetDraftOf(request, true);
    this.supersede(request);
    this.unmark(key);
    // Attempts of the same that are still out have arrived with it: their failure says nothing any more.
    for (const [since, flying] of this.flying) {
      if (flying !== key) continue;
      this.arrived.add(since);
      this.flying.delete(since);
    }
    this.publish(
      this.people
        .map((person) => ({ ...person, requests: person.requests.filter((item) => keyOf(item) !== key) }))
        .filter((person) => person.requests.length > 0),
    );
    const previousThanksClaimed = this.thanksClaimed;
    this.thanksClaimed = false;
    try {
      const entries = [...this.sentListeners.entries()];
      for (const [listener, fallback] of entries) if (!fallback) listener(request, unseen);
      for (const [listener, fallback] of entries) if (fallback) listener(request, unseen);
      if (unseen && request.kind === "report" && this.claimThanks()) this.queueThanks();
    } finally {
      // A listener can deliver another receipt synchronously. Restore the enclosing receipt's claim.
      this.thanksClaimed = previousThanksClaimed;
    }
  }

  /**
   * "Try again" sends what is shown: the Block, and the newest report unless one is on its way (D-466). What fails
   * again stays, or comes back. A report never holds up the Block.
   */
  async retry(accountId: AccountId, blockPeer?: BlockPeer): Promise<void> {
    const person = this.find(accountId);
    if (person === undefined) return;
    const block = person.sending ? undefined : person.requests.find((request) => request.kind === "block");
    const report = reportsOf(person).at(-1);
    if (block !== undefined) this.setSending(accountId, true);
    await Promise.all([
      block && this.sendAgain(block, person.name, blockPeer).then(() => this.setSending(accountId, false)),
      !this.closed && report && this.reportUnderWay(true) ? this.sendAgain(report, person.name, blockPeer).finally(() => this.reportUnderWay(false)) : undefined,
    ]);
  }

  /** "Close": the person has seen what is shown. An older report about them is shown next. */
  dismiss(accountId: AccountId): void {
    const shown = this.find(accountId);
    const report = shown === undefined ? undefined : reportsOf(shown).at(-1);
    // A screen that says the same report must not hand it back when it goes away (F-T-033-864).
    if (report !== undefined) this.said = this.said.filter((item) => keyOf(item.request) !== keyOf(report));
    if (report !== undefined) this.forgetDraftOf(report);
    if (report !== undefined) this.unmark(keyOf(report));
    const people = this.people.map((person) => (person.accountId === accountId ? { ...person, requests: reportsOf(person).slice(0, -1) } : person));
    this.publish(people.filter((person) => person.requests.length > 0));
  }

  /** A suspension takes every screen away: what one was saying, an ended call's too, waits in the box. */
  hold(): void {
    this.stopWatchingCall();
    this.toBox(() => true);
  }

  finish(): Promise<void> {
    this.close();
    return Promise.resolve();
  }

  close(): void {
    this.closed = true;
    this.stopEvents();
    this.stopLate();
    this.stopWatchingCall();
    this.said = [];
    this.thanksSeq = 0;
    this.waitingThanks = null;
    for (const held of [this.drafts, this.scopedDrafts, this.submittedDrafts, this.placeDraft, this.openMessageForm, this.openForms, this.reportingMessageIds, this.reportedMessageIds, this.written, this.refused, this.older, this.flying, this.arrived, this.delivered]) held.clear();
    this.sentListeners.clear();
    this.publish([]);
    this.listeners.clear();
  }

  private async sendAgain(request: SafetyRequest, name: string | null, blockPeer: BlockPeer | undefined): Promise<void> {
    // The retry notices publish synchronously and a listener can close the box.
    if (this.closed) return;
    const since = this.attempt(request);
    if (this.closed) return;
    const key = keyOf(request);
    const marks = { at: this.written.get(key), open: this.refused.get(key) === false };
    let accepted = true;
    try {
      if (request.kind === "report") await this.api.report(request.report);
      else if (blockPeer === undefined) await this.api.block({ accountId: request.accountId });
      else accepted = (await blockPeer(request.accountId)) === "ok";
    } catch (error) {
      accepted = false;
      this.failed(request, error);
    }
    this.settled(since);
    if (this.closed) return;
    // `block.applied`, or a late success of an equal report, can arrive although this answer says otherwise.
    // A failed report retry that was already accepted earlier tidies up without emitting a second receipt; blocks always keep `unseen = true`.
    if (accepted || this.deliveredAfter(key, since)) return this.sent(request, accepted || request.kind === "block");
    // A "Close" meanwhile took the marks; what comes back keeps its order, and a fate left open stays so (F-T-053-108).
    if (marks.at !== undefined) this.written.set(key, marks.at);
    if (marks.open) this.refused.set(key, false);
    // "Close" while this was under way meant "tell me if it fails again" (F-T-033-584).
    if (!this.find(personOf(request))?.requests.some((item) => keyOf(item) === keyOf(request))) this.keep(request, name, since);
    if (request.kind === "report") this.putBehind(request);
  }

  /** A report that failed again goes behind the person's others, so that those can be reached (F-T-033-865). */
  private putBehind(request: SafetyRequest): void {
    const others = (person: UnsentPerson) => person.requests.filter((item) => keyOf(item) !== keyOf(request));
    this.publish(this.people.map((person) => (person.accountId === personOf(request) ? { ...person, requests: [request, ...others(person)] } : person)));
  }

  deliveredAfter(key: string, since: number): boolean {
    return this.arrived.has(since) || (this.delivered.get(key) ?? 0) > since;
  }

  private toBox(which: (item: Said) => boolean): void {
    const moved = this.said.filter(which);
    this.said = this.said.filter((item) => !which(item));
    for (const item of moved) this.keep(item.request, item.name, item.since);
    this.publish(this.people);
  }

  private find(accountId: AccountId): UnsentPerson | undefined {
    return this.people.find((person) => person.accountId === accountId);
  }

  private setSending(accountId: AccountId, sending: boolean): void {
    this.publish(this.people.map((person) => (person.accountId === accountId ? { ...person, sending } : person)));
  }

  private publish(people: readonly UnsentPerson[]): void {
    this.people = people.map((person) => {
      const shown = reportsOf(person).at(-1);
      return { ...person, earlier: (shown !== undefined && this.older.has(keyOf(shown))) || undefined };
    });
    for (const listener of [...this.listeners]) listener();
  }
}

/** The session's one box; null once the scope drains or is closed. */
export function safetyOutboxFor(scope: SessionScope): SafetyOutbox | null {
  return scope.owned("safety", ({ lasting, bus }) => new SafetyOutbox(lasting, bus));
}

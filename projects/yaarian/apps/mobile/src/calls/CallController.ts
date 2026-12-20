import { utcMillis, type AccountId, type Call, type FriendshipId, type ServerEvent } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import type { CallApi, CallView } from "./callApi";

type Phase = "idle" | "outgoingStarting" | "outgoingRinging" | "incomingRinging" | "accepting" | "joining" | "active" | "ending" | "ended";
type Action = Parameters<CallApi["action"]>[1];
export type CallMediaView = { connected: boolean; muted: boolean; speaker: boolean; speaking: boolean };
export interface CallMediaSession {
  start(callbacks: {
    activate: () => boolean;
    update: (view: CallMediaView) => void;
    failed: (reason: string) => void;
  }): void;
  stop(): void;
  mute(muted: boolean): void;
  speaker(enabled: boolean): void;
}

type Snapshot = {
  phase: Phase;
  gen: number;
  peer: AccountId | null;
  call: Call | null;
  reason: string | null;
  media: CallMediaView;
};
type Options = {
  me: AccountId;
  api: Pick<CallApi, "create" | "get" | "action" | "block">;
  makeMedia: (call: Call) => CallMediaSession;
  acceptEnabled?: boolean;
};

const NO_MEDIA: CallMediaView = { connected: false, muted: false, speaker: false, speaking: false };
const START_MS = 10_000;
const READ_MS = 5_000;
const POLL_MS = 2_000;
const EVENT_LIMIT = 32;

type StatusEvent = Extract<ServerEvent, { callId: string }>;
type Intent = { status: "pending" | "consumed" | "abandoned" };
type Read = { abort: AbortController; timer: ReturnType<typeof setTimeout> };

function matches(call: Call, expected: Call): boolean {
  return call.id === expected.id && call.caller === expected.caller &&
    call.callee === expected.callee && call.friendshipId === expected.friendshipId;
}

const terminal = (call: Call) => call.state !== "accepted" && call.state !== "ringing";
const errorCode = (error: unknown) => error instanceof ApiError ? error.code : "internal";

export class CallController {
  private snapshot: Snapshot = { phase: "idle", gen: 0, peer: null, call: null, reason: null, media: NO_MEDIA };
  private readonly listeners = new Set<() => void>();
  private readonly rings = new Map<string, number>();
  private readonly ends = new Set<string>();
  private events: StatusEvent[] = [];
  private overflow = false;
  private closed = false;
  private owned = false;
  private accepted = false;
  private deadline = Infinity;
  private expire: ReturnType<typeof setTimeout> | undefined;
  private poll: ReturnType<typeof setTimeout> | undefined;
  private acceptTimer: ReturnType<typeof setTimeout> | undefined;
  private read: Read | undefined;
  private owed = false;
  private acceptSettled = false;
  private intent: Intent | undefined;
  private media: CallMediaSession | undefined;

  constructor(private readonly options: Options) {}

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private emit() { for (const listener of this.listeners) listener(); }

  private current(slot: Snapshot) {
    return !this.closed && slot.gen === this.snapshot.gen && slot.call?.id === this.snapshot.call?.id;
  }

  private clearRead() {
    if (this.read === undefined) return;
    const { abort, timer } = this.read;
    this.read = undefined;
    clearTimeout(timer);
    abort.abort();
  }

  private transition(phase: Phase, patch: Partial<Snapshot> = {}) {
    clearTimeout(this.expire);
    clearTimeout(this.poll);
    clearTimeout(this.acceptTimer);
    this.clearRead();
    this.owed = false;
    this.snapshot = { ...this.snapshot, ...patch, phase, gen: this.snapshot.gen + 1 };
    const slot = this.snapshot;
    if (Number.isFinite(this.deadline)) {
      this.expire = setTimeout(() => { if (this.current(slot)) this.expired(); }, Math.max(0, this.deadline - Date.now()));
    }
    this.schedulePoll(slot);
    this.emit();
  }

  private expired() {
    if (Date.now() < this.deadline) return false;
    this.retire("expired");
    return true;
  }

  private ready(peer: AccountId) {
    if (this.closed || (this.snapshot.phase !== "idle" && this.snapshot.phase !== "ended")) return false;
    if (this.snapshot.phase === "ended") this.transition("idle", { call: null, peer: null, reason: null });
    this.owned = this.accepted = this.acceptSettled = this.overflow = false;
    this.events = [];
    this.snapshot = { ...this.snapshot, peer };
    return true;
  }

  start(peer: AccountId, friendshipId: FriendshipId) {
    if (peer === this.options.me || !this.ready(peer)) return;
    this.deadline = Date.now() + START_MS;
    this.transition("outgoingStarting");
    const slot = this.snapshot;
    void this.options.api.create(friendshipId).then((call) => {
      const matched = call.caller === this.options.me && call.callee === peer && call.friendshipId === friendshipId;
      if (!this.current(slot) || this.expired()) {
        if (matched && !terminal(call)) this.send(call, call.state === "accepted" ? "end" : "cancel");
        return;
      }
      if (!matched) { this.retire("invalid_response"); return; }
      this.owned = true;
      const events = this.events.filter((event) => event.callId === call.id);
      this.events = [];
      this.deadline = utcMillis(call.ringExpiresAt);
      const view = { ...call };
      delete view.acceptedByThisSession;
      this.transition("outgoingRinging", { call: view });
      if (terminal(call)) { this.retire(call.state); return; }
      const ended = events.find((event) => event.type !== "call.accepted");
      if (ended) { this.status(ended); return; }
      if (this.expired()) return;
      this.accepted = call.state === "accepted" || events.length > 0;
      if (this.overflow) this.refresh();
      else if (this.accepted) this.join(call);
    }, (error: unknown) => {
      if (this.current(slot) && !this.expired()) this.retire(errorCode(error));
    });
  }

  private ring(call: Call) {
    const end = utcMillis(call.ringExpiresAt);
    if (call.callee !== this.options.me || Date.now() >= end || this.snapshot.call?.id === call.id) return;
    for (const [id, expiry] of this.rings) if (Date.now() >= expiry) this.rings.delete(id);
    if (this.rings.has(call.id)) return;
    this.rings.set(call.id, end);
    if (!this.ready(call.caller)) { this.send(call, "decline"); return; }
    this.deadline = end;
    this.transition("incomingRinging", { call });
  }

  event = (event: ServerEvent) => {
    if (this.closed) return;
    if (event.type === "call.ringing") { this.ring(event.call); return; }
    if (event.type === "block.applied") {
      if (event.accountId === this.snapshot.peer && this.live()) this.retire("blocked");
      return;
    }
    if (!("callId" in event)) return;
    if (this.snapshot.phase === "outgoingStarting") {
      if (this.events.some((item) => item.callId === event.callId && item.type === event.type)) return;
      if (this.events.length < EVENT_LIMIT) this.events.push(event);
      else this.overflow = true;
    } else this.status(event);
  };

  private status(event: StatusEvent) {
    const { call, phase } = this.snapshot;
    if (!call || call.id !== event.callId || !this.live()) return;
    if (event.type !== "call.accepted") {
      this.retire(event.type === "call.ended" ? event.reason : event.type.slice(5));
    } else if (!this.expired()) {
      this.accepted = true;
      if (phase === "outgoingRinging" && !this.overflow) this.join(call);
      else if (phase === "incomingRinging") this.retire("answeredElsewhere");
      else if (phase === "accepting") this.requireRead();
    }
  }

  accept(gen: number) {
    const { phase, call } = this.snapshot;
    if (!this.options.acceptEnabled || this.closed || this.snapshot.gen !== gen ||
        phase !== "incomingRinging" || !call || this.expired()) return;
    const intent: Intent = { status: "pending" };
    this.intent = intent;
    this.transition("accepting");
    const slot = this.snapshot;
    this.acceptTimer = setTimeout(() => { if (this.current(slot)) this.recoverAccept(); }, READ_MS);
    void this.options.api.action(call.id, "accept").then((reply) => {
      const positive = matches(reply, call) && reply.state === "accepted" && reply.acceptedByThisSession === true;
      if (!this.current(slot) || this.expired()) {
        if (intent.status === "abandoned" && positive) this.send(call, "end");
      } else if (!matches(reply, call) || reply.state !== "accepted") {
        this.retire(terminal(reply) && matches(reply, call) ? reply.state : "invalid_response");
      } else if (positive) this.join(reply);
      else this.retire("answeredElsewhere");
    }, (error: unknown) => {
      if (!this.current(slot) || this.expired()) return;
      clearTimeout(this.acceptTimer);
      if (error instanceof ApiError && (error.status === 0 || error.status >= 500 ||
          (error.status === 409 && (error.code === "conflict" || error.code === "ring_expired")))) this.recoverAccept();
      else this.retire(errorCode(error));
    });
  }

  private recoverAccept() {
    this.acceptSettled = true;
    this.requireRead();
  }

  private requireRead() {
    this.owed = this.read !== undefined;
    this.refresh();
  }

  private live() { return !["idle", "ending", "ended"].includes(this.snapshot.phase); }

  private schedulePoll(slot: Snapshot) {
    clearTimeout(this.poll);
    if (slot.phase === "accepting" || slot.phase === "outgoingRinging") {
      this.poll = setTimeout(() => { if (this.current(slot)) this.refresh(); }, POLL_MS);
    }
  }

  refresh = () => {
    if (this.closed || !this.live() || this.expired() || this.read !== undefined) return;
    const slot = this.snapshot;
    if (!slot.call) return;
    clearTimeout(this.poll);
    const abort = new AbortController();
    const settle = (reply?: CallView) => {
      if (!this.current(slot) || this.read !== read || this.expired()) return;
      this.clearRead();
      if (this.owed) { this.owed = false; this.refresh(); return; }
      if (reply) this.observed(reply, slot.call!);
      if (this.current(slot)) this.schedulePoll(slot);
    };
    const read = { abort, timer: setTimeout(settle, Math.min(READ_MS, this.deadline - Date.now())) };
    this.read = read;
    void this.options.api.get(slot.call.id, abort.signal).then(settle, () => settle());
  };

  private observed(reply: CallView, expected: Call) {
    if (!matches(reply, expected)) { this.retire("invalid_response"); return; }
    if (terminal(reply)) { this.retire(reply.state); return; }
    if (reply.state !== "accepted") return;
    this.accepted = true;
    const phase = this.snapshot.phase;
    if (phase === "outgoingRinging" || (phase === "accepting" && reply.acceptedByThisSession === true)) this.join(reply);
    else if (phase === "incomingRinging" || (phase === "accepting" && this.acceptSettled)) this.retire("answeredElsewhere");
  }

  private join(view: CallView) {
    if (this.intent) this.intent.status = "consumed";
    this.accepted = this.owned = true;
    this.deadline = Infinity;
    // The public snapshot uses the base Call shape. The viewer proof stays with the operation.
    const call: CallView = { ...view, state: "accepted" };
    delete call.acceptedByThisSession;
    this.transition("joining", { call });
    let slot = this.snapshot;
    try {
      this.media = this.options.makeMedia(call);
      this.media.start({
        activate: () => {
          if (!this.current(slot) || slot.phase !== "joining") return false;
          this.transition("active");
          slot = this.snapshot;
          return true;
        },
        update: (media) => {
          if (this.current(slot) && slot.phase === "active") { this.snapshot = { ...this.snapshot, media }; this.emit(); }
        },
        failed: (reason) => { if (this.current(slot)) this.retire(reason, "end"); },
      });
    } catch {
      if (this.current(slot)) this.retire("connection_lost", "end");
    }
  }

  mute(gen: number, muted: boolean) {
    if (this.snapshot.gen === gen && this.snapshot.phase === "active") this.media?.mute(muted);
  }

  speaker(gen: number, enabled: boolean) {
    if (this.snapshot.gen === gen && this.snapshot.phase === "active") this.media?.speaker(enabled);
  }

  private retire(reason: string, action?: Action) {
    const { call } = this.snapshot;
    if (this.intent?.status === "pending") this.intent.status = "abandoned";
    this.intent = undefined;
    const media = this.media;
    this.media = undefined;
    this.deadline = Infinity;
    this.transition("ending", { media: NO_MEDIA });
    try { media?.stop(); } catch { /* detached media owns its remaining cleanup */ }
    this.transition("ended", { reason });
    if (call && action && (action !== "end" || this.owned)) this.send(call, action, true);
  }

  hangUp(gen: number) {
    if (this.closed || this.snapshot.gen !== gen) return;
    if (this.snapshot.phase === "ended") {
      this.transition("idle", { call: null, peer: null, reason: null });
    } else if (this.live() && !this.expired()) {
      const call = this.snapshot.call;
      const action = !call ? undefined : this.accepted ? "end" : call.caller === this.options.me ? "cancel" : "decline";
      this.retire("closed", action);
    }
  }

  async block(peer: AccountId, gen?: number) {
    if (this.closed || (gen !== undefined && this.snapshot.gen !== gen)) return false;
    if (peer === this.snapshot.peer && this.live()) this.retire("blocked");
    const slot = this.snapshot;
    try { await this.options.api.block(peer); }
    catch (error) { if (this.current(slot)) throw error; return false; }
    return this.current(slot);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.live()) this.retire("closed");
    this.listeners.clear();
  }

  private send(call: Call, action: Action, correct = false) {
    if (this.closed || (action === "end" && this.ends.has(call.id))) return;
    if (action === "end") this.ends.add(call.id);
    void this.options.api.action(call.id, action).catch(async (error: unknown) => {
      if (this.closed || !correct || action === "end" || !(error instanceof ApiError) || error.code !== "conflict") return;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), READ_MS);
      try {
        const reply = await this.options.api.get(call.id, abort.signal);
        if (!abort.signal.aborted && matches(reply, call) && reply.state === "accepted" &&
            (action === "cancel" || reply.acceptedByThisSession === true)) this.send(call, "end");
      } catch { /* best-effort action on the retired call */ }
      finally { clearTimeout(timer); }
    });
  }
}

/**
 * The session scope (design: docs/client-sync.md sections 1 and 6). It opens when a session becomes signed in and
 * closes when it ends. `AppRoot` owns it (through `ScopeOwner`), NOT the `SignedInApp` tree, so unmounting a screen
 * cancels nothing. It holds the session-pinned `ApiClient`, the `EventBus`, one object per synced thing (created lazily
 * through `owned`, kept until the scope closes), and a generation that guards late completions.
 */
import type { ApiClient } from "../api/client";
import { EventBus } from "../events/bus";
import type { SessionHooks } from "../session/authController";
import type { StoredSession } from "../session/sessionStore";
import { defaultSchedule } from "./resource";

/** How long the sign-out drain may take before it is abandoned (section 6). */
export const SIGN_OUT_DRAIN_MS = 5_000;

/** A synced object the scope owns: `finish` is the sign-out drain, `close` is terminal. */
export interface ScopeOwned {
  finish(): Promise<void>;
  close(): void;
  /** The socket re-opened or the app came back to the foreground: an event may have been dropped (design section 5). */
  resync?(): void;
}

/** The consent protocol this session speaks. 1 is the default; 2 is the explicit opt-in to receipt-confirmed offers (T-028). */
export type ConsentProtocol = 1 | 2;

export interface ScopeContext {
  api: ApiClient;
  bus: EventBus;
  schedule: Schedule;
  consentProtocol: ConsentProtocol;
}

export type ScopeState = "open" | "draining" | "closed";
type Schedule = (run: () => void, delayMs: number) => () => void;

export interface SessionScopeOptions {
  api: ApiClient;
  bus: EventBus;
  schedule?: Schedule | undefined;
  consentProtocol?: ConsentProtocol | undefined;
  /** Called once when the scope closes, so its owner can let go of it. */
  onClose?: (() => void) | undefined;
}

export class SessionScope {
  readonly api: ApiClient;
  readonly bus: EventBus;
  readonly consentProtocol: ConsentProtocol;
  private phase: ScopeState = "open";
  private count = 1;
  private readonly objects = new Map<string, ScopeOwned>();
  private draining: Promise<void> | null = null;
  private readonly schedule: Schedule;
  private readonly onClose: (() => void) | undefined;

  constructor({ api, bus, schedule, onClose, consentProtocol }: SessionScopeOptions) {
    this.api = api;
    this.bus = bus;
    this.consentProtocol = consentProtocol ?? 1;
    this.schedule = schedule ?? defaultSchedule;
    this.onClose = onClose;
  }

  get state(): ScopeState {
    return this.phase;
  }

  /** Increases when the scope opens, starts draining and closes. */
  get generation(): number {
    return this.count;
  }

  /** Runs `apply` only if `generation` is still current (the scope has not started draining or closed since). */
  guard<T>(generation: number, apply: () => T): T | undefined {
    return generation === this.count && this.phase !== "closed" ? apply() : undefined;
  }

  /** The one object for `key`, created on first use. Null once the scope is draining or closed (never throws). */
  owned<T extends ScopeOwned>(key: string, create: (context: ScopeContext) => T): T | null {
    if (this.phase !== "open") return null;
    const existing = this.objects.get(key);
    if (existing !== undefined) return existing as T;
    const created = create({ api: this.api, bus: this.bus, schedule: this.schedule, consentProtocol: this.consentProtocol });
    this.objects.set(key, created);
    return created;
  }

  /** A reconnect or a return to the foreground: every owned object re-reads what an event may have missed. */
  resync(): void {
    if (this.phase !== "open") return;
    for (const item of this.objects.values()) item.resync?.();
  }

  /** Sign-out: each owned object finishes its queue, bounded by SIGN_OUT_DRAIN_MS; then the scope closes. */
  drain(): Promise<void> {
    this.draining ??= this.runDrain();
    return this.draining;
  }

  private async runDrain(): Promise<void> {
    if (this.phase !== "open") return;
    this.phase = "draining";
    this.count += 1;
    let stop: () => void = () => undefined;
    const timeout = new Promise<void>((resolve) => {
      stop = this.schedule(resolve, SIGN_OUT_DRAIN_MS);
    });
    try {
      await Promise.race([Promise.allSettled([...this.objects.values()].map((item) => item.finish())), timeout]);
    } finally {
      stop();
      this.close();
    }
  }

  /** Terminal and synchronous: nothing owned sends or applies anything afterwards. */
  close(): void {
    if (this.phase === "closed") return;
    this.phase = "closed";
    this.count += 1;
    for (const item of this.objects.values()) item.close();
    this.objects.clear(); // nothing is kept alive by a closed scope
    this.onClose?.();
  }
}

/**
 * Opens the scope for `session`. Its pinned client reports a 401 to the scope BEFORE the reply reaches a resource, so
 * the scope is closed before any further pending entry is sent (section 6); then `onRejected` tells the controller.
 */
export function openScope(options: {
  rootApi: ApiClient;
  session: StoredSession;
  onRejected: (token: string) => void;
  schedule?: Schedule | undefined;
  onClose?: (() => void) | undefined;
  consentProtocol?: ConsentProtocol | undefined;
}): SessionScope {
  let scope: SessionScope | null = null;
  const api = options.rootApi.forSession(options.session.sessionToken, {
    onUnauthorized: (token) => {
      scope?.close();
      options.onRejected(token);
    },
  });
  scope = new SessionScope({ api, bus: new EventBus(), schedule: options.schedule, onClose: options.onClose, consentProtocol: options.consentProtocol });
  return scope;
}

/** What `AppRoot` keeps next to the `AuthController`: at most one scope that is not closed. */
export class ScopeOwner implements SessionHooks {
  private scope: SessionScope | null = null;

  constructor(
    private readonly rootApi: ApiClient,
    private readonly onRejected: (token: string) => void,
    private readonly schedule?: Schedule,
    private readonly options: { consentProtocol?: ConsentProtocol } = {},
  ) {}

  current(): SessionScope | null {
    return this.scope;
  }

  opened(session: StoredSession): void {
    this.scope?.close();
    const opened: SessionScope = openScope({
      rootApi: this.rootApi,
      session,
      onRejected: this.onRejected,
      schedule: this.schedule,
      consentProtocol: this.options.consentProtocol,
      onClose: () => {
        if (this.scope === opened) this.scope = null; // let go of the closed scope and its pinned client (F-T-023-309)
      },
    });
    this.scope = opened;
  }

  /** A rejection closes the scope synchronously (no drain: the token is dead); a sign-out drains it. */
  ending(_session: StoredSession, reason: "signOut" | "rejected"): Promise<void> {
    if (reason === "rejected") {
      this.scope?.close();
      return Promise.resolve();
    }
    return this.scope?.drain() ?? Promise.resolve();
  }
}

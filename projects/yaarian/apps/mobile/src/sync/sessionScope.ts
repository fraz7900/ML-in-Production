/**
 * The session scope (design: docs/client-sync.md sections 1 and 6). It opens when a session becomes signed in and
 * closes when it ends. The app's owner holds it (`session/appOwner.ts`, through `ScopeOwner`), NOT a screen, so
 * unmounting a screen cancels nothing. It holds the session-pinned `ApiClient`, the `EventBus`, one object per synced thing (created lazily
 * through `owned`, kept until the scope closes), and a generation that guards late completions.
 */
import type { ApiClient, ApiClientOptions } from "../api/client";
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
  /** Only what outlives a suspension has it (T-053): called as the rest is closed. */
  hold?(): void;
}

export interface ScopeContext {
  api: ApiClient;
  /** For what outlives a suspension: silent while one lasts and once the scope is closed, and usable again after it. */
  lasting: ApiClient;
  bus: EventBus;
}

export type ScopeState = "open" | "draining" | "closed";
type Schedule = (run: () => void, delayMs: number) => () => void;
type Live = NonNullable<ApiClientOptions["live"]>;

export interface SessionScopeOptions {
  api: ApiClient;
  bus: EventBus;
  /** A client of this session that sends only while `live` says so. Without it `api` is used as it is. */
  pin?: ((live: Live) => ApiClient) | undefined;
  schedule?: Schedule | undefined;
  /** Called once when the scope closes, so its owner can let go of it. */
  onClose?: (() => void) | undefined;
}

export class SessionScope {
  readonly bus: EventBus;
  private readonly pin: (live: Live) => ApiClient;
  private readonly lasting: ApiClient;
  private client: ApiClient;
  /** Increases at each suspension: a client made before one stays silent for good (F-T-053-351). */
  private era = 0;
  private phase: ScopeState = "open";
  private count = 1;
  private suspended = false;
  private readonly objects = new Map<string, ScopeOwned>();
  private draining: Promise<void> | null = null;
  private readonly schedule: Schedule;
  private readonly onClose: (() => void) | undefined;

  constructor({ api, bus, pin, schedule, onClose }: SessionScopeOptions) {
    this.bus = bus;
    this.schedule = schedule ?? defaultSchedule;
    this.onClose = onClose;
    this.pin = pin ?? (() => api);
    this.lasting = this.pin(() => this.mayAsk());
    this.client = this.pinned();
  }

  /** The session's client of this moment. What a screen or an object took before a suspension sends nothing after it. */
  get api(): ApiClient {
    return this.client;
  }

  private mayAsk(): boolean {
    return this.phase !== "closed" && !this.suspended;
  }

  private pinned(): ApiClient {
    const born = this.era;
    // While a sign-out drains nothing new is read (F-T-048-466); what has to leave (a hang-up, a report) still leaves.
    return this.pin((method) => born === this.era && this.mayAsk() && (method !== "GET" || this.phase !== "draining"));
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
    if (this.suspended) return null;
    const created = create({ api: this.api, lasting: this.lasting, bus: this.bus });
    this.objects.set(key, created);
    return created;
  }

  /**
   * A suspension (T-053): everything that runs is closed now, but what holds, and nothing new is made. When it is over
   * the next use makes new objects.
   */
  suspend(on: boolean): void {
    if (this.phase !== "open") return;
    this.suspended = on;
    if (!on) return;
    this.count += 1;
    this.era += 1; // before anything is closed
    this.client = this.pinned();
    for (const item of this.objects.values()) item.hold?.(); // first: it lets go of what is closed next
    for (const [key, item] of [...this.objects]) {
      if (item.hold !== undefined) continue;
      this.objects.delete(key);
      item.close();
    }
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
 * Opens the scope for `session`. Its pinned client reports our server's 401 to the scope BEFORE the reply reaches a resource, so
 * the scope is closed before any further pending entry is sent (section 6); then `onRejected` tells the controller.
 */
export function openScope(options: {
  rootApi: ApiClient;
  session: StoredSession;
  onRejected: (token: string) => void;
  schedule?: Schedule | undefined;
  onClose?: (() => void) | undefined;
}): SessionScope {
  let scope: SessionScope | null = null;
  const handlers = {
    onUnauthorized: (token: string) => {
      scope?.close();
      options.onRejected(token);
    },
  };
  const lateSuccess: ApiClient["lateSuccess"] = new Set();
  const pin = (live: Live) =>options.rootApi.forSession(options.session.sessionToken, handlers, { live, lateSuccess });
  scope = new SessionScope({ api: options.rootApi, pin, bus: new EventBus(), schedule: options.schedule, onClose: options.onClose });
  return scope;
}

/** What the app's owner keeps next to the `AuthController`: at most one scope that is not closed. */
export class ScopeOwner implements SessionHooks {
  private scope: SessionScope | null = null;

  constructor(
    private readonly rootApi: ApiClient,
    private readonly onRejected: (token: string) => void,
    private readonly schedule?: Schedule,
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
      onClose: () => {
        if (this.scope === opened) this.scope = null; // let go of the closed scope and its pinned client (F-T-023-309)
      },
    });
    this.scope = opened;
  }

  suspend(on: boolean): void {
    this.scope?.suspend(on);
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

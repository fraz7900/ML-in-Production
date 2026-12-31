import {
  AccountId as AccountIdSchema,
  type AccountId,
  AccountDeleted,
  Block,
  CallConsentConfirm,
  CallConsentConfirmed,
  CallConsentConfirmError,
  CallConsentOffer,
  CallSettingsState,
  CallSettingsUpdate,
  CallConsentUpdate,
  CLIENT_VERSION_HEADER,
  CLOSE_ACCOUNT_HEADER,
  EXISTING_ACCOUNT_HEADER,
  ExistingAccountValue,
  DiscoveryQuery,
  FriendRequestAction,
  FriendRequestCreate,
  INVITATION_HEADER,
  InvitationCode,
  RegisterRequest,
  RegisterResponse,
  RenewSessionResponse,
  Report,
  SendChatMessage,
  ChatMessage,
  CallConsentState,
  type AccountStatusView,
  type ConsentReceipt,
  type DiscoveryPage,
  type DiscoveryQueryInput,
  type FriendshipId,
  type ProfileCard,
} from "@yaarian/shared";
import { z } from "zod";

import { ApiError, ErrorBody, ExistingAccountError, RetryAfterApiError, errorCodeFromBody, wordOf, type ErrorBodySchema } from "./errors";
import { Catalog, ProfileUpdate } from "../catalog";
import {
  AccountStatusReply,
  DiscoveryPageReply,
  FriendRequestList,
  FriendshipList,
  MessageList,
  PATHS,
  ProfileCardReply,
  ReadableFriendRequest,
  ReadableFriendRequestAnswer,
} from "./endpoints";
import { APP_VERSION } from "../config";
import { MAX_REPLY_CHARS, parseJsonText, parseServerData } from "../serverData";

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the session token, or null before registration. Read on every call. */
  getToken: () => string | null;
  fetchImpl?: typeof fetch;
  /**
   * Called when our server answers 401 (its own error body) to a signed-in request, with the token THAT request
   * carried, so the owner can tell a rejection of the current session from a late answer to an earlier account's request.
   */
  onUnauthorized?: (rejectedToken: string) => void;
  /** Called for any other 401 to a signed-in request: it proves nothing, so the owner can ask our server itself. */
  onForeignUnauthorized?: (rejectedToken: string) => void;
  /** Current status-question number at request send, passed back to `onSuspended` (F-T-048-565). */
  getAsked?: () => number;
  /**
   * Called when our server answers 403 `suspended`: the sign-in holds and its account is suspended or banned (T-053).
   * As above, with the token of that request, the question number when it was sent, and before the caller hears anything.
   */
  onSuspended?: (token: string, asked?: number) => void;
  /** Called when our server answers 403 `client_too_old` to any request, signed in or not (T-051 H12b). */
  onTooOld?: () => void;
  /** Asked before every request: once it says no, nothing is sent and the request fails as unreachable (F-T-053-351). */
  live?: (method: RequestSpec<unknown>["method"]) => boolean;
  /** Shared by the clients of one session, so that a listener hears a late success whichever of them sent. */
  lateSuccess?: Set<LateListener>;
}

type UnauthorizedHandlers = Pick<ApiClientOptions, "onUnauthorized" | "onForeignUnauthorized">;

type QueryValue = string | readonly string[];

export interface RequestSpec<T> {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  /** Already validated with the shared request schema. */
  body?: unknown;
  query?: Readonly<Record<string, QueryValue>>;
  /** Strict response schema, applied after unknown keys are dropped; null means 204 No Content (anything else is invalid). */
  response: z.ZodType<T> | null;
  /** Require this exact HTTP status on a 2xx reply (e.g. 200 for session renewal). */
  expectedStatus?: number;
  /** Decide from the HTTP status (204 resolves, anything else throws); only a 401's body is read, for its code. */
  statusOnly?: boolean;
  authenticated?: boolean;
  /** Extra request headers (a call adapter's `Call-View`); never overrides Accept, Content-Type or Authorization. */
  headers?: Readonly<Record<string, string>>;
  /** Cancels the request in `fetch`; an abort surfaces as the `network` error. */
  signal?: AbortSignal;
  /** Asked past every cache. The app's own `fetch` ignores this field, so the caller sends the header too. */
  cache?: "no-store";
  /** Copy the raw `Retry-After` header onto the error of a failed reply (the room-token adapter validates it). */
  exposeRetryAfter?: boolean;
  /** A 409 that names the phone's account in `Existing-Account` fails as `ExistingAccountError`. */
  exposeExistingAccount?: boolean;
  /** Strict schema for this endpoint's error body when it is narrower than the generic one. */
  errorBody?: ErrorBodySchema;
}

const NO_CONTENT = 204;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
/** Exactly our own word; a proxy's 403 is something else. */
const isOurWord = (body: unknown, word: "suspended" | "client_too_old"): boolean => ErrorBody.safeParse(body).data?.error === word;
/** How long a 401 or a 403 may keep its request open while the body is read. */
const UNAUTHORIZED_BODY_LIMIT_MS = 10_000;
/** How long a block or a report is waited for; then it fails as if the connection were lost (F-T-033-623). */
export const SAFETY_ANSWER_LIMIT_MS = 30_000;

export type SafetyRequest = { kind: "block"; accountId: AccountId } | { kind: "report"; report: Report };
type LateListener = (request: SafetyRequest) => void;

/** Waits for a block or a report only so long. The request itself runs on, so that a late success is still heard. */
function answeredInTime(sending: Promise<void>, onLate: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let givenUp = false;
    const timer = setTimeout(() => {
      givenUp = true;
      reject(new ApiError("network", 0));
    }, SAFETY_ANSWER_LIMIT_MS);
    sending.then(
      () => {
        clearTimeout(timer);
        if (givenUp) onLate();
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Headers the client itself pins; a caller's header of the same name, in any letter case, is dropped. */
const PINNED_HEADERS: ReadonlySet<string> = new Set(["accept", "content-type", "authorization", CLIENT_VERSION_HEADER.toLowerCase()]);

/** The caller's extra headers without pinned names, one value per case-insensitive name (the last wins). */
function extraHeaders(headers: Readonly<Record<string, string>> | undefined): Record<string, string> {
  const byName = new Map<string, [string, string]>();
  for (const [name, value] of Object.entries(headers ?? {})) {
    const key = name.toLowerCase();
    if (!PINNED_HEADERS.has(key)) byName.set(key, [name, value]);
  }
  return Object.fromEntries(byName.values());
}

function withQuery(path: string, query: Readonly<Record<string, QueryValue>> | undefined): string {
  if (query === undefined) return path;
  const pairs = Object.entries(query).flatMap(([key, value]) => {
    const encodedKey = encodeURIComponent(key);
    const values = typeof value === "string" ? [value] : value;
    return values.map((item) => `${encodedKey}=${encodeURIComponent(item)}`);
  });
  return pairs.length === 0 ? path : `${path}?${pairs.join("&")}`;
}

const offerFor = (friendshipId: FriendshipId) => CallConsentOffer.refine((offer) => offer.friendshipId === friendshipId);

/**
 * `MAX_REPLY_CHARS` bounds what is parsed and checked, not the download or memory: `text()` loads the whole
 * body before its length is known. Within the limit, unknown keys are dropped from every item of a list before
 * the schema refuses an over-long list.
 */
async function readJson(response: Response): Promise<unknown> {
  try {
    return parseJsonText(await response.text(), MAX_REPLY_CHARS);
  } catch {
    return undefined;
  }
}

const NO_BODY_IN_TIME = Symbol("no body in time");

/** The body, or `NO_BODY_IN_TIME`: no request, the end of a call included, hangs on it. */
function readJsonWithin(response: Response, limitMs: number): Promise<unknown> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(NO_BODY_IN_TIME), limitMs);
    void readJson(response).then((body) => {
      clearTimeout(timer);
      resolve(body);
    });
  });
}

/**
 * A 401 to a signed-in request (F-T-033-384). Only our server's own body is the server's word: the owner hears it
 * before the caller does. Any other 401 (a proxy's page, a network's login page, no body in time) signs nobody out:
 * the request fails as unreachable.
 */
async function rejectedRequest(response: Response, token: string, handlers: UnauthorizedHandlers): Promise<never> {
  const code = errorCodeFromBody(await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS));
  if (code !== "unauthorized") {
    handlers.onForeignUnauthorized?.(token);
    throw new ApiError("network", 0);
  }
  handlers.onUnauthorized?.(token);
  throw new ApiError(code, HTTP_UNAUTHORIZED);
}

/**
 * Typed REST client. Request bodies are validated with the shared (strict) schemas BEFORE they are sent,
 * so the app cannot send an unknown key; response bodies are validated AFTER (unknown keys dropped first,
 * `serverData.ts`), and anything that fails the schema is rejected as `invalid_response` instead of reaching
 * the UI. Nothing is logged.
 */
export class ApiClient {
  private readonly options: ApiClientOptions;
  /** Told when a block or a report that was given up on has been accepted after all. */
  readonly lateSuccess: Set<LateListener>;

  constructor(options: ApiClientOptions) {
    this.options = options;
    this.lateSuccess = options.lateSuccess ?? new Set();
  }

  /**
   * A client pinned to one session token. Work started for an account keeps using that account's token even
   * if the app signs in as someone else before it finishes, so it can never read or write the new account.
   * A handler given here replaces the root client's: the session scope hears our 401 before the reply reaches its resources.
   */
  forSession(token: string, handlers: UnauthorizedHandlers = {}, bounds: Pick<ApiClientOptions, "live" | "lateSuccess"> = {}): ApiClient {
    return new ApiClient({ ...this.options, getToken: () => token, ...handlers, ...bounds });
  }

  private async request<T>(spec: RequestSpec<T>): Promise<T> {
    if (this.options.live?.(spec.method) === false) throw new ApiError("network", 0);
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const headers: Record<string, string> = { ...extraHeaders(spec.headers), Accept: "application/json", [CLIENT_VERSION_HEADER]: APP_VERSION };
    if (spec.body !== undefined) headers["Content-Type"] = "application/json";
    const token = this.options.getToken();
    const asked = this.options.getAsked?.();
    if (spec.authenticated !== false) {
      if (token === null) throw new ApiError("unauthorized", 401);
      headers.Authorization = `Bearer ${token}`;
    }
    let response: Response;
    try {
      response = await fetchImpl(`${this.options.baseUrl}${withQuery(spec.path, spec.query)}`, {
        method: spec.method,
        headers,
        ...(spec.body === undefined ? {} : { body: JSON.stringify(spec.body) }),
        ...(spec.signal === undefined ? {} : { signal: spec.signal }),
        ...(spec.cache === undefined ? {} : { cache: spec.cache }),
      });
    } catch {
      throw new ApiError("network", 0);
    }
    if (response.status === HTTP_UNAUTHORIZED && spec.authenticated !== false && token !== null) {
      return await rejectedRequest(response, token, this.options);
    }
    // One place for every method, before any reading of its own (statuses, narrower error lists). Read once.
    const forbidden = response.status === HTTP_FORBIDDEN;
    const refusal = forbidden ? await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS) : undefined;
    if (forbidden && spec.authenticated !== false && token !== null && isOurWord(refusal, "suspended")) {
      this.options.onSuspended?.(token, asked);
      throw new ApiError("suspended", HTTP_FORBIDDEN);
    }
    if (forbidden && isOurWord(refusal, "client_too_old")) {
      this.options.onTooOld?.();
      throw new ApiError("client_too_old", HTTP_FORBIDDEN);
    }
    if (spec.statusOnly === true) {
      if (response.status === NO_CONTENT) return undefined as T;
      throw new ApiError("invalid_response", response.status);
    }
    if (!response.ok) {
      const retryAfter = spec.exposeRetryAfter === true ? response.headers.get("Retry-After") : null;
      // A 401 to a request nobody is signed in for gets the same limit, and fails like a lost connection (F-T-033-562).
      const body = forbidden
        ? refusal
        : response.status === HTTP_UNAUTHORIZED
          ? await readJsonWithin(response, UNAUTHORIZED_BODY_LIMIT_MS)
          : await readJson(response);
      if (body === NO_BODY_IN_TIME) throw new ApiError("network", 0);
      const word = errorCodeFromBody(body, spec.errorBody);
      // A word counts with the statuses that the server sends it with (F-T-051-246, 359).
      const code = wordOf(new ApiError(word, response.status));
      // Malformed or absent: an ordinary 409.
      if (spec.exposeExistingAccount === true && response.status === HTTP_CONFLICT && code === "conflict") {
        const existing = ExistingAccountValue.safeParse(response.headers.get(EXISTING_ACCOUNT_HEADER));
        if (existing.success) throw new ExistingAccountError(existing.data);
      }
      throw retryAfter === null ? new ApiError(code, response.status) : new RetryAfterApiError(code, response.status, retryAfter);
    }
    if (spec.expectedStatus !== undefined && response.status !== spec.expectedStatus) {
      throw new ApiError("invalid_response", response.status);
    }
    if (spec.response === null) {
      if (response.status !== NO_CONTENT) throw new ApiError("invalid_response", response.status);
      return undefined as T;
    }
    const parsed = parseServerData(spec.response, await readJson(response));
    if (!parsed.ok) throw new ApiError("invalid_response", response.status);
    return parsed.data;
  }

  /** The generic pinned transport for adapters that own their own paths and schemas (the call adapter). */
  async send<T>(spec: RequestSpec<T>): Promise<T> {
    return await this.request(spec);
  }

  /**
   * `closeAccount`: the value of an earlier `Existing-Account`, only after the person said yes to closing it.
   * `invitation`: the code of an invitation, in its one form (T-051 H11).
   */
  async register(
    input: unknown,
    closeAccount?: ExistingAccountValue,
    invitation?: InvitationCode,
    signal?: AbortSignal,
  ): Promise<RegisterResponse> {
    const headers = {
      ...(closeAccount === undefined ? {} : { [CLOSE_ACCOUNT_HEADER]: ExistingAccountValue.parse(closeAccount) }),
      ...(invitation === undefined ? {} : { [INVITATION_HEADER]: InvitationCode.parse(invitation) }),
    };
    return await this.request({
      method: "POST",
      path: PATHS.accounts,
      body: RegisterRequest.parse(input),
      response: RegisterResponse,
      authenticated: false,
      exposeExistingAccount: true,
      headers,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  /** Bodyless `POST /v1/session/renew`: moves expiry forward for the current token without rotating it (200 only). */
  async renewSession(signal?: AbortSignal): Promise<RenewSessionResponse> {
    return await this.request({
      method: "POST",
      path: PATHS.sessionRenew,
      response: RenewSessionResponse,
      expectedStatus: 200,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  /** Bodyless `DELETE /v1/session`: ends the current session on the server (decides from status alone, 204 expected). */
  async deleteSession(signal?: AbortSignal): Promise<void> {
    return await this.request({
      method: "DELETE",
      path: PATHS.session,
      response: null,
      statusOnly: true,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  /** Bodyless `DELETE /v1/account` (T-052): the account is closed for good only with the 200 and its answer. */
  async deleteAccount(signal?: AbortSignal): Promise<AccountDeleted> {
    return await this.request({
      method: "DELETE",
      path: PATHS.account,
      response: AccountDeleted,
      expectedStatus: 200,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  async getAccountStatus(signal?: AbortSignal): Promise<AccountStatusView> {
    return await this.request({
      method: "GET",
      path: PATHS.accountStatus,
      response: AccountStatusReply,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  async discover(input: DiscoveryQueryInput): Promise<DiscoveryPage> {
    const query = DiscoveryQuery.parse(input);
    return await this.request({
      method: "GET",
      path: PATHS.discovery,
      query: {
        ...(query.interests.length > 0 ? { interests: query.interests } : {}),
        ...(query.languages.length > 0 ? { languages: query.languages } : {}),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        limit: String(query.limit),
      },
      response: DiscoveryPageReply,
    });
  }

  async getCatalog(): Promise<Catalog> {
    // Its answer says whether this app is still too old: a kept one would say what held before (F-T-051-237).
    const past = { cache: "no-store", headers: { "Cache-Control": "no-cache, no-store" } } as const;
    return await this.request({ method: "GET", path: PATHS.catalog, response: Catalog, authenticated: false, ...past });
  }

  /** 404 `not_found` until the profile is set up. */
  async getMyProfile(): Promise<ProfileCard> {
    return await this.request({ method: "GET", path: PATHS.myProfile, response: ProfileCardReply });
  }

  /** Another account's card; 404 `not_found` if unknown, blocked or without a profile. */
  async getProfile(accountId: AccountId): Promise<ProfileCard> {
    return await this.request({ method: "GET", path: PATHS.profile(AccountIdSchema.parse(accountId)), response: ProfileCardReply });
  }

  async saveMyProfile(input: unknown): Promise<ProfileCard> {
    return await this.request({
      method: "PUT",
      path: PATHS.myProfile,
      body: ProfileUpdate.parse(input),
      response: ProfileCardReply,
    });
  }

  async sendFriendRequest(input: unknown): Promise<ReadableFriendRequest> {
    return await this.request({
      method: "POST",
      path: PATHS.friendRequests,
      body: FriendRequestCreate.parse(input),
      response: ReadableFriendRequest,
    });
  }

  async listFriendRequests(): Promise<FriendRequestList> {
    return await this.request({ method: "GET", path: PATHS.friendRequests, response: FriendRequestList });
  }

  async actOnFriendRequest(input: unknown): Promise<ReadableFriendRequestAnswer> {
    const action = FriendRequestAction.parse(input);
    return await this.request({
      method: "POST",
      path: PATHS.friendRequestAction(action.requestId),
      body: action,
      response: ReadableFriendRequestAnswer,
    });
  }

  async listFriends(): Promise<FriendshipList> {
    return await this.request({ method: "GET", path: PATHS.friendships, response: FriendshipList });
  }

  /** Waited for only as long as a Block; `onLate` hears a success that comes after that. */
  async unfriend(friendshipId: FriendshipId, onLate: () => void): Promise<void> {
    const sending = this.request<void>({ method: "DELETE", path: PATHS.friendship(friendshipId), response: null });
    return await answeredInTime(sending, onLate);
  }

  async listMessages(friendshipId: FriendshipId): Promise<MessageList> {
    return await this.request({ method: "GET", path: PATHS.messages(friendshipId), response: MessageList });
  }

  async sendMessage(input: unknown): Promise<ChatMessage> {
    const message = SendChatMessage.parse(input);
    return await this.request({
      method: "POST",
      path: PATHS.messages(message.friendshipId),
      body: message,
      response: ChatMessage,
    });
  }

  async getCallConsent(friendshipId: FriendshipId): Promise<CallConsentState> {
    return await this.request({ method: "GET", path: PATHS.callConsent(friendshipId), response: CallConsentState });
  }

  async setCallConsent(input: unknown): Promise<CallConsentState> {
    const update = CallConsentUpdate.parse(input);
    return await this.request({
      method: "PUT",
      path: PATHS.callConsent(update.friendshipId),
      body: update,
      response: CallConsentState,
    });
  }

  /** v2 consent read: an unconfirmed offer for THIS friendship (another friendship's offer is `invalid_response`). */
  async getCallConsentOffer(friendshipId: FriendshipId): Promise<CallConsentOffer> {
    return await this.request({ method: "GET", path: PATHS.callConsentOffer(friendshipId), response: offerFor(friendshipId) });
  }

  /** v2 consent write: the reply is an offer, not a confirmation. */
  async setCallConsentOffer(input: unknown): Promise<CallConsentOffer> {
    const update = CallConsentUpdate.parse(input);
    return await this.request({
      method: "PUT",
      path: PATHS.callConsentOffer(update.friendshipId),
      body: update,
      response: offerFor(update.friendshipId),
    });
  }

  /** Returns the receipt of an offer over REST (never in a URL); the revision is the confirmation. */
  async confirmCallConsent(friendshipId: FriendshipId, receipt: ConsentReceipt): Promise<CallConsentConfirmed> {
    return await this.request({
      method: "POST",
      path: PATHS.callConsentConfirm(friendshipId),
      body: CallConsentConfirm.parse({ receipt }),
      response: CallConsentConfirmed,
      errorBody: CallConsentConfirmError,
    });
  }

  async getCallSettings(): Promise<CallSettingsState> {
    return await this.request({ method: "GET", path: PATHS.callSettings, response: CallSettingsState });
  }

  async setCallSettings(input: unknown): Promise<CallSettingsState> {
    return await this.request({
      method: "PUT",
      path: PATHS.callSettings,
      body: CallSettingsUpdate.parse(input),
      response: CallSettingsState,
    });
  }

  async block(input: unknown): Promise<void> {
    const body = Block.parse(input);
    const sending = this.request<void>({ method: "POST", path: PATHS.blocks, body, response: null });
    const request = { kind: "block", accountId: body.accountId } as const;
    return await answeredInTime(sending, () => this.lateSuccess.forEach((listener) => listener(request)));
  }

  async report(input: unknown): Promise<void> {
    const report = Report.parse(input);
    const sending = this.request<void>({ method: "POST", path: PATHS.reports, body: report, response: null });
    return await answeredInTime(sending, () => this.lateSuccess.forEach((listener) => listener({ kind: "report", report })));
  }
}

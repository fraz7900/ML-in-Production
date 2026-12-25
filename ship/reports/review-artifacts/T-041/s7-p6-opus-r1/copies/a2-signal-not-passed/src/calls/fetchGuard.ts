/**
 * D-113: the pinned `livekit-client` 2.26.3 can send the room JWT over HTTP(S) (the `/rtc/v1/validate?access_token=`
 * fallback after a failed WebSocket upgrade, and the bearer-token `/settings/regions` lookup). The room JWT may travel
 * only in the `wss://` signaling upgrade, so a process-wide wrapper over the global `fetch` refuses any HTTP(S)
 * request that could carry it, before native fetch is reached. It is installed once and never removed.
 */

/** A protected token stays protected this long past its own expiry, covering delayed SDK work after teardown. */
const PROTECTED_GRACE_MS = 10 * 60 * 1000;
const TOKEN_PARAMETER = "access_token";
const SDK_CREDENTIAL_PATHS = [/\/rtc(\/v\d+)?\/validate\/?$/i, /\/settings\/regions\/?$/i];
const RELATIVE_BASE = "http://relative.invalid";

/** Fixed code only: never carries the URL, a header or the token. */
export class CredentialEgressRefused extends Error {
  constructor() {
    super("credential_egress_refused");
    this.name = "CredentialEgressRefused";
  }
}

export interface FetchGuard {
  /** Registers a room JWT: any HTTP(S) request that contains it anywhere is refused until `untilMs` plus a grace window. */
  protect(token: string, untilMs: number): void;
  /** True while this guard's wrapper is still the target's `fetch`. */
  isInstalled(): boolean;
}

export interface FetchGuardOptions {
  target?: { fetch: typeof fetch };
  now?: () => number;
}

type FetchInput = Parameters<typeof fetch>[0];

interface Described {
  url: string;
  /** Header values, then any string or URLSearchParams request body (F-T-015-713): other body kinds cannot be read synchronously. */
  headerValues: string[];
}

const guards = new WeakMap<object, FetchGuard>();

function headerValuesOf(headers: unknown): string[] {
  if (headers === undefined || headers === null) return [];
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    const values: string[] = [];
    headers.forEach((value) => values.push(value));
    return values;
  }
  // A plain record, or a tuple array whose stringified pairs (name and value) are scanned as a whole.
  return Object.values(headers as Record<string, unknown>).map(String);
}

function bodyTextsOf(body: unknown): string[] {
  if (typeof body === "string") return [body];
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return [body.toString()];
  return [];
}

function describe(input: FetchInput, init: RequestInit | undefined): Described {
  const isRequest = typeof Request !== "undefined" && input instanceof Request;
  const url = isRequest ? input.url : String(input);
  const fromRequest = isRequest ? headerValuesOf(input.headers) : [];
  return { url, headerValues: [...fromRequest, ...headerValuesOf(init?.headers), ...bodyTextsOf(init?.body)] };
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function usesHttpScheme(url: string): { http: boolean; parsed: URL | null } {
  try {
    const parsed = new URL(url, RELATIVE_BASE);
    return { http: parsed.protocol === "http:" || parsed.protocol === "https:", parsed };
  } catch {
    return { http: true, parsed: null }; // unparseable: judge conservatively as network egress
  }
}

function namesTokenParameter(url: string, parsed: URL | null): boolean {
  if (parsed !== null) {
    for (const key of parsed.searchParams.keys()) if (key.toLowerCase() === TOKEN_PARAMETER) return true;
    return false;
  }
  return new RegExp(`[?&]${TOKEN_PARAMETER}(=|&|$)`, "i").test(url);
}

function refuses(description: Described, tokens: readonly string[]): boolean {
  const { http, parsed } = usesHttpScheme(description.url);
  if (!http) return false;
  if (namesTokenParameter(description.url, parsed)) return true;
  const path = parsed !== null ? parsed.pathname : (description.url.split(/[?#]/)[0] as string);
  if (SDK_CREDENTIAL_PATHS.some((pattern) => pattern.test(path))) return true;
  const haystacks = [description.url, decoded(description.url), ...description.headerValues, ...description.headerValues.map(decoded)];
  return tokens.some((token) => haystacks.some((text) => text.includes(token)));
}

/**
 * Wraps `target.fetch` once. A second install over the same wrapper returns the same guard; if something replaced
 * `fetch` since, the new function is wrapped and a new guard (with an empty protected set) takes over.
 */
export function installFetchGuard(options: FetchGuardOptions = {}): FetchGuard {
  const target = options.target ?? (globalThis as unknown as { fetch: typeof fetch });
  const now = options.now ?? Date.now;
  const existing = guards.get(target.fetch);
  if (existing !== undefined) return existing;

  const original = target.fetch;
  let protectedTokens: { token: string; untilMs: number }[] = [];
  const wrapper = ((input: FetchInput, init?: RequestInit): Promise<Response> => {
    protectedTokens = protectedTokens.filter((entry) => entry.untilMs > now());
    if (refuses(describe(input, init), protectedTokens.map((entry) => entry.token))) return Promise.reject(new CredentialEgressRefused());
    return Reflect.apply(original, target, [input, init]) as Promise<Response>;
  }) as typeof fetch;
  const guard: FetchGuard = {
    protect: (token, untilMs) => {
      protectedTokens = [...protectedTokens.filter((entry) => entry.token !== token), { token, untilMs: untilMs + PROTECTED_GRACE_MS }];
    },
    isInstalled: () => target.fetch === wrapper,
  };
  target.fetch = wrapper;
  guards.set(wrapper, guard);
  return guard;
}

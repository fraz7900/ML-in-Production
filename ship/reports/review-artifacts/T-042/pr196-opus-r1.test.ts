import { inspect } from "node:util";
import { Call, CallView as Shared } from "@yaarian/shared";
import { ApiClient } from "../src/api/client";
import { createCallApi } from "../src/calls/callApi";
import { makeCall } from "../test-support/fixtures";

// Old parser, copied from 0364e938.
const MARKER_KEY = "acceptedByThisSession";
function oldParse(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const { [MARKER_KEY]: marker, ...rest } = raw as Record<string, unknown>;
  if (MARKER_KEY in raw && typeof marker !== "boolean") return null;
  const call = Call.safeParse(rest);
  if (!call.success) return null;
  if (!(MARKER_KEY in raw)) return { call: call.data, acceptedByThisSession: undefined };
  return call.data.state === "accepted" ? { call: call.data, acceptedByThisSession: marker as boolean } : null;
}
const KNOWN = ["id", "friendshipId", "caller", "callee", "state", "createdAt", "ringExpiresAt", MARKER_KEY];
let seed = 196;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const STATES = ["ringing", "accepted", "declined", "expired", "cancelled", "ended"];
const JUNK = ["null", "1", "0", "true", "false", '"true"', '"accepted"', "[]", "{}", '[true]', '{"acceptedByThisSession":true}', '""', '"x"'];
const EXTRA = ["__proto__", "constructor", "prototype", "hasOwnProperty", "toString", "AcceptedByThisSession", "acceptedByThisSession ", "acceptedByThisSessionId", "session", "kind", "email", "state ", "marker", "valueOf", "toJSON"];
const base = makeCall() as unknown as Record<string, unknown>;

function gen(): string {
  const parts: [string, string][] = KNOWN.slice(0, 7).map((k) => [k, JSON.stringify(k === "state" ? pick(STATES) : base[k])]);
  if (rnd() < 0.5) parts[4] = ["state", '"accepted"'];
  const m = rnd();
  if (m < 0.35) parts.push([MARKER_KEY, "true"]); else if (m < 0.6) parts.push([MARKER_KEY, "false"]); else if (m < 0.75) parts.push([MARKER_KEY, pick(JUNK)]);
  if (rnd() < 0.3) { const i = Math.floor(rnd() * 7); const r = rnd();
    if (r < 0.3) parts.splice(i, 1);
    else if (r < 0.7) parts[i] = [parts[i]![0], pick(JUNK)];
    else if (r < 0.8) parts[3] = ["callee", parts[2]![1]];
    else if (r < 0.9) parts[6] = ["ringExpiresAt", parts[5]![1]];
    else parts[6] = ["ringExpiresAt", '"2099-01-01T00:00:00.000Z"']; }
  const n = Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) parts.splice(Math.floor(rnd() * (parts.length + 1)), 0, [pick(EXTRA), pick(JUNK)]);
  if (rnd() < 0.05) parts.push([MARKER_KEY, pick(["true", "false", "null"])]); // duplicate key: last wins
  const text = `{${parts.map(([k, v]) => `${JSON.stringify(k)}:${v}`).join(",")}}`;
  return rnd() < 0.02 ? pick([`[${text}]`, "null", "7", '"s"', "[]", "{}"]) : text;
}
const client = (text: string) => new ApiClient({ baseUrl: "https://x.invalid", getToken: () => "t".repeat(43), fetchImpl: (async () => new Response(text, { status: 200 })) as typeof fetch });
const apiOf = (text: string) => createCallApi(client(text), { environment: "production", now: () => Date.parse("2026-12-16T12:00:00.000Z") });

test("old on input without unknown keys == new on input", async () => {
  const count = { total: 0, ok: 0, okTrue: 0, okFalse: 0, okNone: 0, refused: 0, onlyDrop: 0 };
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).length;
  for (let i = 0; i < 40000; i++) {
    const text = gen(); const raw = JSON.parse(text);
    const cleaned = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([k]) => KNOWN.includes(k))) : raw;
    const want = oldParse(cleaned) as any; const wantRaw = oldParse(raw);
    const api = apiOf(text); const run = [() => api.createCall(base.friendshipId as string), () => api.getCall(base.id as string), () => api.act(base.id as string, "accept")][i % 3]!;
    let got: any = null; let err: any;
    try { got = await run(); } catch (e) { err = e; }
    count.total++;
    try {
      if (want === null) { expect(got).toBeNull(); expect(err.code).toBe("invalid_response"); count.refused++; }
      else { expect(got).toStrictEqual(want); expect(Object.keys(got)).toEqual(Object.keys(want)); expect(Object.keys(got.call)).toEqual(Object.keys(want.call)); expect(Object.getPrototypeOf(got.call)).toBe(Object.prototype);
        count.ok++; if (wantRaw === null) count.onlyDrop++; else expect(got).toStrictEqual(wantRaw);
        if (want.acceptedByThisSession === true) count.okTrue++; else if (want.acceptedByThisSession === false) count.okFalse++; else count.okNone++; }
    } catch (e) { throw new Error(`${text}\n${(e as Error).message}`); }
  }
  expect(Object.getOwnPropertyNames(Object.prototype).length).toBe(protoBefore);
  process.stdout.write(`DIFF ${JSON.stringify(count)}\n`);
}, 120000);

test("only difference on non-JSON input", () => {
  const v = { ...makeCall({ state: "accepted" }), acceptedByThisSession: undefined };
  process.stdout.write(`UNDEF old=${JSON.stringify(oldParse(v))} new=${Shared.safeParse(v).success}\n`);
});

test("refused token replies: nothing carries the token", async () => {
  const spies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
  const good: any = { token: "SECRETH.SECRETP.SECRETS", serverUrl: "wss://lk.example.invalid", expiresAt: "2026-12-16T12:00:30.000Z" };
  const bad: any[] = [{ ...good, serverUrl: "ws://lk.example.invalid" }, { ...good, serverUrl: 7 }, { ...good, serverUrl: undefined }, { ...good, serverUrl: "wss://SECRETH.example.invalid/x" }, { ...good, expiresAt: "soon" }, { ...good, expiresAt: undefined }, { ...good, expiresAt: null },
    { ...good, expiresAt: "2026-12-16T12:05:00.000Z" }, { ...good, expiresAt: "2026-12-16T11:59:00.000Z" }, { ...good, token: "SECRETH.SECRETP" }, { ...good, token: ["SECRETH.SECRETP.SECRETS"] }, { ...good, token: undefined, Token: good.token }, [good], { data: good }, { ...good, serverUrl: "wss://127.0.0.1" }];
  const kinds: string[] = [];
  for (const body of bad) for (const extra of [{}, { SECRETextra: "SECRETv", identity: "SECRETid" }]) {
    const text = JSON.stringify(Array.isArray(body) ? body : { ...body, ...extra });
    const e: any = await apiOf(text).fetchRoomToken(base.id as string).then(() => "RESOLVED", (x: unknown) => x);
    expect(e).not.toBe("RESOLVED"); kinds.push(e.kind);
    expect(`${inspect(e, { showHidden: true, depth: 20 })}${e.stack}${e.cause}`).not.toMatch(/SECRET/);
  }
  const okd = await apiOf(JSON.stringify({ ...good, SECRETextra: 1, identity: "SECRETid" })).fetchRoomToken(base.id as string);
  expect(Object.keys(okd).sort()).toEqual(["expiresAtMs", "serverUrl", "token"]);
  for (const s of spies) expect(s).not.toHaveBeenCalled();
  jest.restoreAllMocks();
  process.stdout.write(`TOKEN ${kinds.length} refused ${[...new Set(kinds)]}\n`);
});

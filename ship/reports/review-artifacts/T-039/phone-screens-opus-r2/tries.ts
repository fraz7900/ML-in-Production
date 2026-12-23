/**
 * Review tries, round 2, without a server: pairing (1062, 1082, 1083, 1084, the second refusal) and the statistics.
 * Run from projects/yaarian: node_modules/.bin/tsx ../../data/phone-screens-opus-r2/tries.ts
 */
import { setTimeout as delay } from "node:timers/promises";

import { readSample } from "../../projects/yaarian/apps/mobile/dev/harnessStats";
import { pairPhones, type PairingApi, type PairingOptions } from "../../projects/yaarian/apps/mobile/dev/pairing";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";

(globalThis as { __DEV__?: boolean }).__DEV__ = true;
const say = (label: string, value: unknown) => console.log(`${label}: ${JSON.stringify(value)}`);
process.on("unhandledRejection", () => say("UNHANDLED REJECTION", "a reading that failed was handled by nobody"));

const ME = "acct_AAAAAAAAAAAAAAAAAAAAAA";
const PEER = "acct_BBBBBBBBBBBBBBBBBBBBBB";
const THIRD = "acct_CCCCCCCCCCCCCCCCCCCCCC";

/** A server that already holds one friend with everything allowed, unless a method is replaced. */
function server(replaced: Partial<Record<keyof PairingApi, () => Promise<unknown>>> = {}) {
  const writes: string[] = [];
  const write = (name: string) => async () => void writes.push(name);
  const api = {
    getCatalog: async () => ({ interests: ["chess"], languages: ["ur"] }),
    saveMyProfile: async () => ({}),
    discover: async () => ({ items: [{ accountId: PEER }], nextCursor: null }),
    listFriends: async () => ({ items: [{ id: "f", friend: PEER, friendHandle: "x", since: "" }] }),
    listFriendRequests: async () => ({ items: [] }),
    sendFriendRequest: write("request"),
    actOnFriendRequest: write("act"),
    listMessages: async () => ({ items: [{ from: ME }] }),
    sendMessage: write("message"),
    getCallConsent: async () => ({ friendshipId: "f", mine: true, mutual: true, warmedUp: true }),
    setCallConsent: write("consent"),
    ...replaced,
  } as unknown as PairingApi;
  return { api, writes };
}
const run = (api: PairingApi, extra: Partial<PairingOptions> = {}) =>
  pairPhones({ api, me: ME as never, requestMicrophone: async () => "granted", pollMs: 5, stepLimitMs: 400, ...extra });

async function main() {
  say("control: everything there", (await run(server().api)).ok);

  let first = true;
  const lost = server({ getCatalog: async () => (first ? ((first = false), new Promise(() => undefined)) : { interests: ["chess"], languages: ["ur"] }) });
  const began = performance.now();
  const after = await run(lost.api, { pollMs: 3_000, stepLimitMs: 300_000 });
  say("1062 one reply that never comes, app's own times", { ok: after.ok, seconds: Math.round((performance.now() - began) / 1_000) });

  say("1082 one friend and a third account", await run(server({ discover: async () => ({ items: [{ accountId: PEER }, { accountId: THIRD }], nextCursor: null }) }).api));
  say("1083 a microphone question without an answer", await run(server().api, { stepLimitMs: 100, requestMicrophone: () => new Promise(() => undefined) }));

  let release: (value: unknown) => void = () => undefined;
  let asked = 0;
  const state = { friendshipId: "f", mine: false, mutual: false, warmedUp: true };
  const late = server({ getCallConsent: () => (++asked === 1 ? Promise.resolve(state) : new Promise((resolve) => (release = resolve))) });
  const stopped = await run(late.api, { stepLimitMs: 60 });
  release(state);
  await delay(50);
  say("1084 a late answer after the limit", { stopped, writes: late.writes });

  for (const [code, status] of [["suspended", 403], ["not_found", 404], ["conflict", 409], ["rate_limited", 429], ["internal", 500]] as const) {
    let times = 0;
    const refusing = server({ saveMyProfile: async () => { times += 1; throw new ApiError(code as never, status); } });
    say(`refusal ${status} that stays`, { result: await run(refusing.api, { stepLimitMs: 100 }), stoppedAtTheSecond: times === 2 });
  }

  const reading = async (label: string, publisher: unknown) => {
    try {
      say(`reading, ${label}`, await readSample({ room: { engine: { pcManager: { publisher } } } as never, track: null }));
    } catch (error) {
      say(`reading, ${label}: REJECTS`, error instanceof Error ? error.constructor.name : "unknown");
    }
  };
  await reading("getStats throws at once", { getStats: () => { throw new Error("10.0.0.7"); } });
  await reading("no answer", { getStats: () => new Promise(() => undefined) });
  await reading("a report without forEach", { getStats: async () => ({}) });
  await reading("an entry that is null", { getStats: async () => new Map([["x", null]]) });
}

void main();

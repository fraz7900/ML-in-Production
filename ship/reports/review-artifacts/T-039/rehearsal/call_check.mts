/**
 * One real call through the running backend of the rehearsal, with the repo's own media peers on the phone test's
 * LiveKit. Usage, from projects/yaarian: npx tsx ../../data/rehearsal/call_check.mts <backend origin>
 * Prints no token, id or handle. The accounts live in the run's own database, which the command drops.
 */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client.js";
import { pairPhones } from "../../projects/yaarian/apps/mobile/dev/pairing.js";
import { Call, roomTokenResponseSchema } from "../../projects/yaarian/packages/shared/src/index.js";
import { HttpClient, success } from "../../projects/yaarian/scripts/e2e-client.js";
import { inspectToken } from "../../projects/yaarian/scripts/e2e-token.js";

const base = new URL(process.argv[2]!);
const roomToken = roomTokenResponseSchema({ allowLocalDev: true });

async function phone(handle: string) {
  const root = new ApiClient({ baseUrl: base.origin, getToken: () => null });
  const account = await root.register({
    installId: randomUUID(), clientVersion: "1.0.0", handle, declaredAdult: true, acceptedTermsVersion: "2026-12-01",
  });
  const api = root.forSession(account.sessionToken);
  const pair = () =>
    pairPhones({ api, me: account.accountId, requestMicrophone: async () => "granted", pollMs: 500, stepLimitMs: 30_000 });
  return { account, handle, pair, http: new HttpClient(base, account.sessionToken) };
}

const caller = await phone("TesterCharlie");
const callee = await phone("TesterDelta");
const [paired, other] = await Promise.all([caller.pair(), callee.pair()]);
assert(paired.ok && other.ok, "pairing failed");

const rung = success(
  await caller.http.request({ method: "POST", path: "/v1/calls", body: { friendshipId: paired.friendship.id } }, Call),
  "ring",
);
console.log("PASS ring");
const act = (who: typeof caller, action: "accept" | "end") =>
  who.http.request({ method: "POST", path: `/v1/calls/${rung.id}/actions`, body: { callId: rung.id, action } }, Call);
success(await act(callee, "accept"), "accept");
console.log("PASS accept");

const accountIds = [caller.account.accountId, callee.account.accountId];
const peers = [];
for (const who of [caller, callee]) {
  // Not through HttpClient: its privacy check refuses any IP literal, and the phone test's LiveKit is one.
  const answer = await fetch(new URL(`/v1/calls/${rung.id}/token`, base), {
    method: "POST", headers: { Authorization: `Bearer ${who.account.sessionToken}` }, signal: AbortSignal.timeout(5_000),
  });
  assert(answer.ok, `token: HTTP ${answer.status}`);
  const access = roomToken.parse(await answer.json());
  const address = Object.values(access).find((value) => typeof value === "string" && /^wss?:/.test(value));
  console.log(`PASS room token; the phone is sent to ${String(address)}`);
  peers.push(inspectToken(access, rung.id, who.handle as never, accountIds));
}

const media = fork(fileURLToPath(new URL("../../projects/yaarian/scripts/e2e-media.ts", import.meta.url)), {
  env: { TMPDIR: process.env.TMPDIR, E2E_LIVEKIT_ORIGIN: "ws://127.0.0.1:17880", E2E_EXPECT_TCP_PORT: "17881" },
  execArgv: ["--import", "tsx"],
  stdio: ["ignore", "pipe", "pipe", "ipc"],
});
for (const stream of [media.stdout!, media.stderr!]) {
  stream.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split("\n").filter((text) => text && !text.includes("eyJ"))) {
      console.log(`  media: ${line.slice(0, 200)}`);
    }
  });
}
const exited = once(media, "exit");
const timer = setTimeout(() => media.kill("SIGKILL"), 45_000);
media.send({ callId: rung.id, peers });
const [code] = await exited;
clearTimeout(timer);
console.log(code === 0 ? "PASS audio both ways over TCP port 17881" : `FAIL media peers ended with ${code}`);

success(await act(caller, "end"), "end");
const after = await callee.http.request({ method: "POST", path: `/v1/calls/${rung.id}/token` }, roomToken);
console.log(after.ok ? "FAIL a token after End" : `PASS End: a token afterwards is refused (${after.status} ${after.error})`);
process.exitCode = code === 0 && !after.ok ? 0 : 1;

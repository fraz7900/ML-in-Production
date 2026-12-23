// Builds instrumented variants of accept-marker.test.ts (base and head) in the scratch copy of the backend.
// The only server-side interference: the answer of the ring push's own eligibility read is held AFTER Postgres answered
// ("still ringing"), before the push job continues. That is a legal order (a slow reply or a busy event loop).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const here = import.meta.dirname;
const src = `${here}/yaarian/services/backend/src`;
const rel = "projects/yaarian/services/backend/src/accept-marker.test.ts";
const base = execFileSync("git", ["show", `8b8ba26e:${rel}`], { encoding: "utf8", cwd: `${here}/../..` });
const head = readFileSync(`${here}/../../${rel}`, "utf8");

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`anchor not unique: ${from}`);
  return text.replace(from, () => to);
}

function instrument(text) {
  let out = once(text, "    db = await isolatedDatabase();\n", `    db = await isolatedDatabase();
    const realQuery = db.pool.query.bind(db.pool) as (...args: unknown[]) => Promise<unknown>;
    (db.pool as unknown as { query: unknown }).query = async (...args: unknown[]) => {
      const isRingRead = typeof args[0] === "string" && args[0].includes('AS "checkedAt", a.handle AS "callerHandle"');
      const answer = await realQuery(...args);
      if (isRingRead) await afterRingRead((args[1] as string[])[0]!);
      return answer;
    };
`);
  out = once(out, "  const sockets = new Set<WebSocket>();\n", `  const sockets = new Set<WebSocket>();
  let afterRingRead: (callId: string) => Promise<void> = async () => undefined;
  let duringRinging: () => Promise<void> = async () => undefined;
  let afterAccept: () => Promise<void> = async () => undefined;
  const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  void [pause, () => { afterRingRead = async () => undefined; duringRinging = async () => undefined; afterAccept = async () => undefined; }];
`);
  out = once(out, "    const friendshipId = await callEnabled(caller, s1);\n",
    "    const friendshipId = await callEnabled(caller, s1);\n    await duringRinging();\n");
  return once(out, "      const winnerReply = await accept(winner, scenario.callId);\n",
    "      const winnerReply = await accept(winner, scenario.callId);\n      await afterAccept();\n");
}

const describeA4 = '  describe("A4 privacy", () => {\n';

// An earlier test's call whose push was decided while ringing, but reaches the provider during a later test.
const earlier = (releaseIn) => describeA4 + `    it("EARLIER CALL: accepted while its push is between the read and the provider", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      let reached = false;
      let heldId: string | undefined;
      afterRingRead = async (callId) => { if (!heldId) { heldId = callId; reached = true; await held; } };
      const old = await ringing();
      await expect.poll(() => reached).toBe(true);
      expect((await accept(old.s1, old.callId)).status).toBe(200);
      expect(heldId).toBe(old.callId);
      expect(voip.some((push) => push.payload.callId === old.callId)).toBe(false);
      const letGo = async () => {
        release();
        await expect.poll(() => voip.some((push) => push.payload.callId === old.callId)).toBe(true);
        ${releaseIn} = async () => undefined;
      };
      ${releaseIn} = letGo;
    });

`;

// Every ring push takes this long between the read and the provider.
const slow = (ms) => describeA4 + `    beforeAll(() => { afterRingRead = () => pause(${ms}); });\n`;

const accountFilter = (text) => once(text, "voip: [...voip], logs:",
  "voip: voip.filter((push) => [scenario.caller.accountId, scenario.s1.accountId].includes(push.account)), logs:");

const variants = {
  "plain": (t) => t,
  "earlier-ringing": (t) => once(t, describeA4, earlier("duringRinging")),
  "earlier-accept": (t) => once(t, describeA4, earlier("afterAccept")),
  "slow-300": (t) => once(t, describeA4, slow(300)),
  "slow-900": (t) => once(t, describeA4, slow(900)),
  "slow-1200": (t) => once(t, describeA4, slow(1200)),
};
for (const [side, text] of [["base", base], ["head", head]]) {
  for (const [name, apply] of Object.entries(variants)) {
    writeFileSync(`${src}/r2-${name}-${side}.test.ts`, apply(instrument(text)));
  }
}
for (const name of ["plain", "earlier-ringing", "earlier-accept"]) {
  writeFileSync(`${src}/r2-${name}-filter.test.ts`, variants[name](instrument(accountFilter(head))));
}

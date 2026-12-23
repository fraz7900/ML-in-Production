// T-047 S1 round 3 (fresh Opus). Builds a scratch copy of the backend with instrumented copies of accept-marker.test.ts.
// Run: node data/t047-s1-opus-r3/build.mjs   (from the worktree root). Writes only below this folder.
// Sides: base = 8b8ba26e, r2 = a46b520c, head = 6923a63b.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";

const here = import.meta.dirname;
const root = `${here}/../..`;
const yaarian = `${root}/projects/yaarian`;
const copy = `${here}/yaarian`;
const backend = `${copy}/services/backend`;
const rel = "projects/yaarian/services/backend/src/accept-marker.test.ts";

mkdirSync(`${copy}/services`, { recursive: true });
cpSync(`${yaarian}/services/backend`, backend, { recursive: true, filter: (path) => !/\/(node_modules|dist)$/.test(path) });
cpSync(`${yaarian}/tsconfig.base.json`, `${copy}/tsconfig.base.json`);
if (!existsSync(`${copy}/node_modules`)) symlinkSync(`${yaarian}/node_modules`, `${copy}/node_modules`);

const show = (commit) => execFileSync("git", ["show", `${commit}:${rel}`], { encoding: "utf8", cwd: root });
const sides = { base: show("8b8ba26e"), r2: show("a46b520c"), head: show("6923a63b") };

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`anchor not unique: ${from}`);
  return text.replace(from, () => to);
}

// The only interference with the server: the answer of the ring push's own read is held AFTER Postgres answered.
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
  let afterRinging: () => Promise<void> = async () => undefined;
  let afterAccept: () => Promise<void> = async () => undefined;
  const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  void [pause, () => { afterRingRead = async () => undefined; duringRinging = async () => undefined;
    afterRinging = async () => undefined; afterAccept = async () => undefined; }];
`);
  out = once(out, "    const friendshipId = await callEnabled(caller, s1);\n",
    "    const friendshipId = await callEnabled(caller, s1);\n    await duringRinging();\n");
  out = once(out, "      const scenario = await ringing();\n",
    "      const scenario = await ringing();\n      const replied = Date.now();\n      await afterRinging();\n");
  out = once(out, "      const events = await watch(scenario.caller);\n      standard.length = 0;\n",
    "      const waited = Date.now();\n      const events = await watch(scenario.caller);\n      standard.length = 0;\n");
  return once(out, "      const winnerReply = await accept(winner, scenario.callId);\n", `      const winnerReply = await accept(winner, scenario.callId);
      const row = (await db.pool.query("SELECT created_at, accepted_at, state FROM calls WHERE id = $1", [scenario.callId])).rows[0];
      const born = row.created_at.getTime();
      console.log("R3AGE", JSON.stringify({ reply: replied - born, pushSeen: waited - born,
        acceptDecided: row.accepted_at ? row.accepted_at.getTime() - born : null, status: winnerReply.status }));
      await afterAccept();
`);
}

const describeA4 = '  describe("A4 privacy", () => {\n';

// An earlier call, accepted while its push is between the read and the provider; the push arrives at the named moment.
const earlier = (moment) => describeA4 + `    it("EARLIER CALL held", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      let heldId: string | undefined;
      afterRingRead = async (callId) => { if (!heldId) { heldId = callId; await held; } };
      const old = await ringing();
      await expect.poll(() => heldId).toBe(old.callId);
      expect((await accept(old.s1, old.callId)).status).toBe(200);
      expect(voip.some((push) => push.payload.callId === old.callId)).toBe(false);
      ${moment} = async () => {
        ${moment} = async () => undefined;
        release();
        await expect.poll(() => voip.some((push) => push.payload.callId === old.callId)).toBe(true);
        console.log("R3HELD released in ${moment}");
      };
    });

`;

// The same earlier push never arrives; the server's own 1.5 s limit writes its warning line after the lists were emptied.
const lateWarning = describeA4 + `    it("EARLIER CALL dropped", async () => {
      let heldId: string | undefined;
      afterRingRead = async (callId) => { if (!heldId) { heldId = callId; await pause(4_000); } };
      const old = await ringing();
      await expect.poll(() => heldId).toBe(old.callId);
      expect((await accept(old.s1, old.callId)).status).toBe(200);
      afterAccept = async () => {
        afterAccept = async () => undefined;
        await expect.poll(() => logLines.some((line) => line.includes("delivery")), { timeout: 2_000 }).toBe(true);
        console.log("R3WARN", logLines.filter((line) => line.includes("delivery")).join(" "));
      };
    });

`;

const slow = (ms) => describeA4 + `    beforeAll(() => { afterRingRead = () => pause(${ms}); });\n`;

const variants = {
  plain: (t) => t,
  "earlier-duringRinging": (t) => once(t, describeA4, earlier("duringRinging")),
  "earlier-afterRinging": (t) => once(t, describeA4, earlier("afterRinging")),
  "earlier-afterAccept": (t) => once(t, describeA4, earlier("afterAccept")),
  warning: (t) => once(t, describeA4, lateWarning),
  "slow-1200": (t) => once(t, describeA4, slow(1200)),
  "slow-1400": (t) => once(t, describeA4, slow(1400)),
  "slow-1480": (t) => once(t, describeA4, slow(1480)),
  "slow-1600": (t) => once(t, describeA4, slow(1600)),
};
for (const [side, text] of Object.entries(sides)) {
  for (const [name, apply] of Object.entries(variants)) {
    writeFileSync(`${backend}/src/r3-${name}-${side}.test.ts`, apply(instrument(text)));
  }
}

// Server faults, chosen by R3_MUTANT: when the SECOND session accepts, one push too many: to the caller, a doubled one to the
// callee, or one that names another (new) call.
const routes = readFileSync(`${backend}/src/calls/routes.ts`, "utf8");
writeFileSync(`${backend}/src/calls/routes.ts`, once(routes, '      if (next !== "accepted") {\n', `      if (next === "accepted" && process.env.R3_MUTANT) {
        const row = await one<{ second: boolean }>(db,
          "SELECT expires_at < clock_timestamp() + interval '2 days' AS second FROM sessions WHERE token_hash = $1", [session.tokenHash]);
        const target = process.env.R3_MUTANT === "caller" ? call.caller : call.callee;
        const named = process.env.R3_MUTANT === "unknown" ? newOpaqueId("call") : id;
        if (row?.second) deliver([target], () => services.delivery.voip(target, async () => ({
          kind: "call.ringing", callId: named, friendshipId: call.friendship_id, ringExpiresAt: call.ring_expires_at.toISOString(),
          callerHandle: "marker_owl_1",
        })));
      }
      if (next !== "accepted") {
`));
console.log("built");

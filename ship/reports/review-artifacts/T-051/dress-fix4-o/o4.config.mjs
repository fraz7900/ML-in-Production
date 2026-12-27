// In memory only. FILE = new (the head), b07 (b07e5ae7), faa (faa74ed4, upgrade only). FAULT = one planted product fault.
// STALL/AT: the process stands still in the case "the answer never goes out". HOLD: somebody outside the test holds the
// key (0, 0) for HOLD ms, from just before the first try of "a yes beside a closing" on.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { FAULT = "none", FILE = "new", STALL = "", AT = "0", HOLD = "" } = process.env;
const here = fileURLToPath(new URL(".", import.meta.url));
const ran = (name) => `process.stderr.write("fault_ran=${name}\\n");`;
const KEY = "4242, hashtext($1)";
const shortWait = (id) => `
      const other = await services.pool.connect();
      await other.query("BEGIN");
      await other.query("SELECT pg_advisory_xact_lock(${KEY})", [${id}]);
      setTimeout(() => { void other.query("ROLLBACK").finally(() => other.release()); }, 150);
      ${ran(FAULT)}
      await db.query("SELECT pg_advisory_lock(${KEY})", [${id}]);
      await db.query("SELECT pg_advisory_unlock(${KEY})", [${id}]);`;
const ROW = `  const row = await one<TalkRow>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);`;
const LIMIT = "  limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS);";
const cutAfterFirst = (ms) => `latest.set(socket, response);
    if (!(socket as { seen?: boolean }).seen) { (socket as { seen?: boolean }).seen = true;
      response.once("finish", () => { setTimeout(() => { process.stderr.write("fault_ran=${FAULT} gone=" + socket.destroyed + "\\n");
        socket.destroy(); }, ${ms}); }); }`;
const FAULTS = {
  none: [],
  // A create, or a yes, first waits 150 ms for a key of its own and lets go of it again: nothing is left behind.
  short_clean: ["talk/routes.ts", `    (db, deliver) => askWithinKeys(db, deliver, ask, services), Math`,
    `    async (db, deliver) => {${shortWait("ask.idempotencyKey")}
      return askWithinKeys(db, deliver, ask, services);
    }, Math`],
  short_yes: ["talk/accept.ts", `  await lockPairKeys(db, [requester, me], "shared");`,
    `${shortWait("id")}\n  await lockPairKeys(db, [requester, me], "shared");`],
  accept_no_keys: ["talk/accept.ts", `  await lockPairKeys(db, [requester, me], "shared");`, `  ${ran("accept_no_keys")}`],
  ask_no_pair_key: ["talk/routes.ts", `  await lockPairKeys(db, [ask.me, ask.to], "shared");`, `  ${ran("ask_no_pair_key")}`],
  ask_no_talk_keys: ["talk/routes.ts", `  await lockTalkKeys(db, ask.me, ask.to);`, `  ${ran("ask_no_talk_keys")}`],
  end_row_first: ["talk/end.ts", `  await lockPairKeys(db, [two.requester, two.recipient], "shared");\n${ROW}`,
    `  ${ran("end_row_first")}\n${ROW}\n  await lockPairKeys(db, [two.requester, two.recipient], "shared");`],
  // The connection is cut 500 ms after its FIRST answer, whatever was asked.
  first500: ["app.ts", "latest.set(socket, response);", cutAfterFirst(500)],
  // The server lets go of a request without an answer too early.
  early2300: ["app.ts", LIMIT, `  ${ran("early2300")}\n  limitConnections(app, 2_300);`],
  early450: ["app.ts", LIMIT, `  ${ran("early450")}\n  limitConnections(app, 450);`],
};
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift: ${from}`);
  return source.replace(from, () => to);
};

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dressfix4-o", enforce: "pre",
    transform(source, id) {
      const test = /\/src\/(?:talk\/)?(upgrade|accept-beside|block-closing|routes|end)\.test\.ts$/.exec(id)?.[1];
      if (test) {
        process.stderr.write(`file_loaded=${test}:${FILE}\n`);
        let text = FILE === "new" || test === "end" ? source : readFileSync(`${here}old/${test}-${FILE}.test.ts`, "utf8");
        if (test === "upgrade" && STALL) {
          const line = `client(await startServer(app, 0), upgradeRequest("/v1/test-stuck"), false);`;
          text = swap(text, line, `${line} setTimeout(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${Number(STALL)});
            process.stderr.write("stalled=${Number(STALL)}\\n"); }, ${Number(AT)});`);
          const after = "    expect(after).toBeGreaterThan(TEST_UPGRADE_LIMIT_MS - 1_000);";
          text = swap(text, after, `    process.stderr.write(\`after=\${Math.round(after ?? -1)}\\n\`);\n${after}`);
        }
        if (test === "accept-beside" && HOLD) {
          text = swap(text, "        const ab = await stored(a!, b!);\n", `        const ab = await stored(a!, b!);
        const gate = globalThis as { outside?: string };
        if (gate.outside !== who) {
          gate.outside = who;
          const other = await suite.pool.connect();
          await other.query("BEGIN");
          await other.query("SELECT pg_advisory_xact_lock(0, 0)");
          process.stderr.write("outside_holds\\n");
          setTimeout(() => { void other.query("ROLLBACK").finally(() => { process.stderr.write("outside_let_go\\n"); other.release(); }); }, ${Number(HOLD)});
        } else process.stderr.write("tried_again\\n");
`);
        }
        return text;
      }
      if (FAULT === "none") return;
      const [file, from, to] = FAULTS[FAULT];
      if (!id.endsWith(`/backend/src/${file}`)) return;
      process.stderr.write(`fault_loaded=${FAULT}\n`);
      return swap(source, from, to);
    },
  }],
};

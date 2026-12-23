/** The recorder's real database client beside the real server while the e2e flow makes calls and blocks. */
import { performance } from "node:perf_hooks";

import { openRunDatabase } from "../../projects/yaarian/scripts/phone-record-io.js";
import { recordCall, type RecordDeps } from "../../projects/yaarian/scripts/phone-recorder.js";
import { exercise, withBackend } from "./flow.js";

let database = "";
let last = "";
const flowSays = console.log;
console.log = () => {};
await withBackend(async (base) => {
  const db = await openRunDatabase(database);
  for (const sql of ["DELETE FROM calls", "CREATE TABLE x (a int)", "UPDATE accounts SET handle = 'x'"]) {
    flowSays("write tried:", sql, "->", await db.query(sql).then(() => "WENT THROUGH", (error: Error) => error.message));
  }
  await db.end();
  const stop = new AbortController();
  const never = { ok: false, stdout: "", stderr: "", code: 1 };
  const deps: RecordDeps = {
    now: () => performance.now(), wallMs: () => Date.now(),
    sleep: (ms, signal) => new Promise((done) => {
      if (signal.aborted) return done();
      const timer = setTimeout(done, Math.min(ms, 200));
      signal.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true });
    }),
    follow: () => ({ done: Promise.resolve(), stop: () => {} }),
    openDatabase: openRunDatabase, write: (_path, text) => { last = text; }, dir: "/x", commit: () => "x",
  };
  const recording = recordCall({
    proof: "b", adb: "adb", execAdb: async () => never, backendBase: base, signal: stop.signal, database,
    launched: new Map(), phones: [], say: (line) => flowSays("say:", line),
  }, deps);
  try {
    await exercise(base);
  } finally {
    await new Promise((done) => setTimeout(done, 500));
    stop.abort();
    const asked = performance.now();
    await recording;
    flowSays(`returned ${Math.round(performance.now() - asked)} ms after Ctrl-C`);
  }
}, { onDatabasePlanned: (name) => { database = name; } });
flowSays("the database was dropped without an error");
const { server } = JSON.parse(last);
for (const change of server.changes) flowSays(JSON.stringify(change));
flowSays(JSON.stringify({ asked: server.asked, lastRead: server.lastRead, namesTheDatabase: last.includes(database) }));

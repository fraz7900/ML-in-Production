// Doubles only. Every combination of run, stop and drop failing: what does the caller of withBackend get?
import { EventEmitter } from "node:events";
import type { spawn } from "node:child_process";

import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.js";

globalThis.fetch = (async () => Response.json({ ok: true })) as typeof fetch;

const PID = 4242;
const once = async (runFails: unknown[], stopFails: boolean, dropFails: boolean, lost: boolean) => {
  let db = "";
  const first = new EventEmitter();
  const child = Object.assign(new EventEmitter(), {
    pid: PID, exitCode: null, signalCode: null,
    // What node itself does when a kill is refused: 'error' on the child, kill() returns false.
    kill: () => {
      if (stopFails) { child.emit("error", Object.assign(new Error("kill EPERM"), { code: "EPERM", syscall: "kill" })); return false; }
      queueMicrotask(() => child.emit("exit"));
      return true;
    },
  });
  return withBackend(async () => {
    if (lost) first.emit("error", new Error("terminating connection"));
    if (runFails.length > 0) throw runFails[0];
  }, {
    onDatabasePlanned: (n) => { db = n; },
    spawnImpl: (() => child) as unknown as typeof spawn,
    createAdminClient: () => ({
      on: (e, f) => first.on(e, f),
      connect: async () => {},
      query: async (sql: string) => { if (dropFails && sql.startsWith("DROP")) throw new Error("refused"); },
      end: async () => {},
    }),
  }).then(() => ({ db, error: undefined, threw: false }), (error: unknown) => ({ db, error, threw: true }));
};

for (const lost of [false, true]) for (const r of [false, true]) for (const s of [false, true]) for (const d of [false, true]) {
  const runError = new Error("scenario failed");
  const { db, error, threw } = await once(r ? [runError] : [], s, d, lost);
  const e = error as AggregateError | undefined;
  const errors = (e?.errors ?? []) as Error[];
  console.log(JSON.stringify({
    adminLost: lost, run: r, stop: s, drop: d, threw, same: error === runError,
    message: e?.message.replaceAll(db, "<DB>"), errors: errors.map((x) => x.message.replaceAll(db, "<DB>")),
    dbInMessage: e?.message.includes(db) ?? false, pidAnywhere: [e?.message, ...errors.map((x) => x.message)].join().includes(String(PID)),
  }));
}

console.log("-- unusual run errors with a failed drop");
const odd: Array<[string, unknown]> = [
  ["undefined", undefined], ["string", "text"], ["symbol", Symbol("s")], ["empty message", new Error("")],
  ["AggregateError", new AggregateError([new Error("inner")], "outer")], ["null prototype", Object.create(null)],
];
for (const [label, value] of odd) {
  const { db, error, threw } = await once([value], false, true, false);
  console.log(JSON.stringify({ label, threw, message: String((error as Error)?.message).replaceAll(db, "<DB>"), named: String((error as Error)?.message).includes(db), first: (error as AggregateError).errors?.[0] === value }));
}

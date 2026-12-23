// Doubles only: Postgres goes away during a run. The run fails for that reason, the admin connection is lost, the fresh one is refused.
import { EventEmitter } from "node:events";
import type { spawn } from "node:child_process";

import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.js";

globalThis.fetch = (async () => Response.json({ ok: true })) as typeof fetch;

const runCase = async (label: string, killThrows: boolean): Promise<void> => {
  let db = ""; let clients = 0;
  const first = new EventEmitter();
  const child = Object.assign(new EventEmitter(), {
    pid: 4242, exitCode: null, signalCode: null,
    kill: () => { if (killThrows) throw new Error("kill refused"); queueMicrotask(() => child.emit("exit")); return true; },
  });
  const outcome = await withBackend(async () => {
    first.emit("error", new Error("terminating connection"));
    throw new Error("request answered 503");
  }, {
    onDatabasePlanned: (n) => { db = n; },
    spawnImpl: (() => child) as unknown as typeof spawn,
    createAdminClient: () => {
      clients += 1;
      const mine = clients;
      return {
        on: (e, f) => first.on(e, f),
        connect: async () => { if (mine > 1) throw new Error("ECONNREFUSED"); },
        query: async () => {}, end: async () => {},
      };
    },
  }).then(() => "resolved", (e: Error) => e);
  const text = outcome instanceof Error
    ? [outcome, outcome.cause, ...((outcome as AggregateError).errors ?? [])].map(String).join(" | ") : outcome;
  console.log(JSON.stringify({ label, clients, reported: text, databaseNamed: text.includes(db), killNamed: text.includes("kill refused") }));
};

await runCase("run failed, drop failed", false);
await runCase("run failed, stop and drop failed", true);

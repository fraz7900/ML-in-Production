// What a person sees when a script like e2e-consent-call.ts (top-level `await withBackend(...)`) gets a combined error. Doubles only.
import { EventEmitter } from "node:events";
import type { spawn } from "node:child_process";

import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.js";

globalThis.fetch = (async () => Response.json({ ok: true })) as typeof fetch;
const child = Object.assign(new EventEmitter(), {
  pid: 4242, exitCode: null, signalCode: null,
  kill: () => { child.emit("error", Object.assign(new Error("kill EPERM"), { code: "EPERM", syscall: "kill" })); return false; },
});
await withBackend(async () => { throw new Error("scenario failed"); }, {
  spawnImpl: (() => child) as unknown as typeof spawn,
  createAdminClient: () => ({
    connect: async () => {}, end: async () => {},
    query: async (sql: string) => { if (sql.startsWith("DROP")) throw new Error("refused"); },
  }),
});

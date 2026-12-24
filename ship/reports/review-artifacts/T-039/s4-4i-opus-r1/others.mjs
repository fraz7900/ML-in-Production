// node data/s4-4i-opus-r1/others.mjs   withBackend for its other users (e2e-smoke, e2e-consent-call): no hooks, stand-in database and spawn.
// And the last lines of --stop where something is left.
import { rig, run, START, STOP, ok, rename, show } from "./lib.mjs";
const { withBackend } = await import("../../projects/yaarian/scripts/e2e-backend.ts");
for (const at of ["connect", "CREATE"]) {
  const queries = []; let ended = 0, spawned = 0;
  const error = await withBackend(async () => {}, {
    createAdminClient: () => ({
      connect: async () => { if (at === "connect") throw new Error("ECONNREFUSED secret detail"); },
      query: async (sql) => { queries.push(sql.split(" ").slice(0, 2).join(" ")); if (at === "CREATE") throw new Error("lost, secret detail"); },
      end: async () => { ended++; },
    }),
    spawnImpl: () => { spawned++; throw new Error("not wanted"); },
  }).then(() => null, (e) => e);
  show(`withBackend without hooks, ${at} fails`, { message: error.message, queries, ended, spawned });
}
async function crashed() {
  const r = rig(); let reached; const at = new Promise((d) => (reached = d));
  r.deps.measureStep = () => (reached(), new Promise(() => {}));
  void run(START, r.deps); await at;
  r.hooks.clear(); r.lines.length = 0;
  r.deps = { ...r.deps, lockName: `${r.deps.lockName}-after`, readProcessStartTime: () => null };
  return r;
}
{ // The note cannot be written any more just when the phones begin: is what is left named?
  const r = await crashed();
  r.at = (w) => { if (w === "devices") rename.fail = (to) => to === r.path; };
  const code = await run(STOP, r.deps); rename.fail = () => false;
  show("--stop, no more writes from the phones on", { code, lines: r.lines, "apps still open": [...r.world.open], ports: r.world.ports.size });
}
{ // The phones are unplugged and Docker is down; then Docker is up again.
  const r = await crashed(); let down = true;
  r.at = (w) => (w === "devices" ? ok("") : w === "livekit stop" && down ? { ok: false, code: 1, stdout: "", stderr: "ERROR: Could not list running containers for x" } : undefined);
  const first = await run(STOP, r.deps), a = r.lines.splice(0); down = false;
  const second = await run(STOP, r.deps);
  show("--stop with unplugged phones, Docker down, then up", { first, a, second, b: r.lines, "apps still open": [...r.world.open] });
}
process.exit(0);

// Reviewer O: the real server program (src/index.ts) against ports held in different ways. Run from services/backend:
// node --import tsx <this file>, with the test database settings of the brief. Prints one line per case.
import { spawn } from "node:child_process";
import net from "node:net";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const { isolatedDatabase } = await import(`${backend}/src/test-db.ts`);

const API = 23971, HOOK = 23972;
type Hold = [port: number, host: string, ipv6Only?: boolean];

const hold = ([port, host, ipv6Only]: Hold) => new Promise<net.Server>((resolve, reject) => {
  const server = net.createServer((socket) => socket.destroy());
  server.once("error", reject);
  server.listen({ port, host, ipv6Only }, () => resolve(server));
});
const free = (server: net.Server) => new Promise<void>((resolve) => { server.close(() => resolve()); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const db = await isolatedDatabase();

function start(env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: backend,
    env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, PORT: String(API),
      LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: String(HOOK), ...env },
  });
  let out = "", err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  const ended = new Promise<number | null>((resolve) => { child.once("exit", (code) => resolve(code)); });
  const answers = async () => {
    for (let i = 0; i < 150 && child.exitCode === null; i++) {
      const ok = await fetch(`http://127.0.0.1:${env.PORT ?? API}/healthz`).then((r) => r.ok, () => false);
      if (ok && out.includes("commit")) return true;
      await sleep(100);
    }
    return false;
  };
  return { child, ended, answers, said: () => ({ out, err }) };
}

// A start that must end by itself: its code, stderr and stdout. One that listens is stopped and said so.
async function tryStart(name: string, env: Record<string, string> = {}) {
  const run = start(env);
  const first = await Promise.race([run.ended.then((code) => `exit ${code}`), run.answers().then((ok) => ok ? "listens" : "no answer")]);
  if (run.child.exitCode === null) run.child.kill("SIGTERM");
  await run.ended;
  console.log(`${name}: ${first}, stderr ${JSON.stringify(run.said().err)}, stdout ${JSON.stringify(run.said().out.slice(0, 90))}`);
}

const CASES: [string, Hold[], Record<string, string>?][] = [
  ["nothing held", []],
  ["API on 127.0.0.1", [[API, "127.0.0.1"]]],
  ["API on 0.0.0.0", [[API, "0.0.0.0"]]],
  ["API on :: (both families)", [[API, "::"]]],
  ["API on :: (IPv6 only)", [[API, "::", true]]],
  ["API on ::1", [[API, "::1"]]],
  ["webhook on 127.0.0.1", [[HOOK, "127.0.0.1"]]],
  ["webhook on 0.0.0.0", [[HOOK, "0.0.0.0"]]],
  ["webhook on :: (both families)", [[HOOK, "::"]]],
  ["webhook on ::1", [[HOOK, "::1"]]],
  ["both", [[API, "127.0.0.1"], [HOOK, "127.0.0.1"]]],
  ["webhook held but switched off", [[HOOK, "127.0.0.1"]], { LIVEKIT_WEBHOOK_ENABLED: "false" }],
  ["a port only root may open", [], { PORT: "81" }],
  ["the two ports the same", [], { LIVEKIT_WEBHOOK_PORT: String(API) }],
  ["API held and no Redis", [[API, "127.0.0.1"]], { REDIS_URL: "redis://127.0.0.1:23979" }],
];

try {
  for (const [name, holds, env] of CASES) {
    const held = [];
    for (const one of holds) held.push(await hold(one));
    await tryStart(name, env);
    for (const server of held) await free(server);
  }
  // A second server beside a running one, then a start straight after the first was killed with a connection open.
  const first = start();
  console.log(`first server listens: ${await first.answers()}`);
  await tryStart("second server beside it");
  const open = net.connect(API, "127.0.0.1");
  await new Promise((resolve) => { open.once("connect", resolve); });
  open.on("error", () => undefined);
  first.child.kill("SIGKILL");
  await first.ended;
  await tryStart("straight after a kill");
  open.destroy();
} finally {
  await db.close();
}

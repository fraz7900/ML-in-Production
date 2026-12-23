// Written again from memory, not run.
// argv: <scripts dir> <folder> run|stop. The real tool with stand-in programs (see lib.mts).
// Doubles: Postgres, the port checks. Real: adb caller, LiveKit script (a copy in <folder>), Metro start, withBackend, signals.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [scripts, folder, mode] = process.argv.slice(2) as [string, string, string];
const here = import.meta.dirname;
const tool = await import(join(scripts, "phone-call-test.ts"));
const servers = await import(join(scripts, "phone-test-servers.ts"));
const backend = await import(join(scripts, "e2e-backend.ts"));
const METRO_PORT = Number(process.env.FAKE_METRO_PORT ?? 28_091);
const real = tool.createDefaultDeps();
const db = join(folder, "database");
const script = join(folder, "scripts", "phone-test-livekit.sh");
const deps = {
  ...real,
  env: {},
  notePath: join(folder, "data", "phone-call-test.json"),
  metroLogPath: join(folder, "data", "metro.log"),
  resolveAdb: () => join(here, "bin", "fake-adb.sh"),
  execLiveKit: (cmd: "start" | "stop", signal?: AbortSignal, owner?: string, onNotice?: (l: string) => void) =>
    servers.execLiveKitScript(cmd, signal, script, undefined, owner, onNotice),
  checkPort: async (p: number) => (p === 8081 ? servers.isPortInUse(METRO_PORT) : process.env.FAKE_NO_REDIS ? p !== 6379 : true),
  runWithBackend: (run: unknown, opts: object) => backend.withBackend(run, {
    ...opts,
    spawnImpl: (_c: string, _a: string[], o: { env: NodeJS.ProcessEnv }) => spawn(process.execPath, [join(here, "bin", "fake-backend.mjs")], {
      stdio: "ignore", env: { ...o.env, FAKE_STATE: folder, FAKE_BACKEND: process.env.FAKE_BACKEND },
    }),
    createAdminClient: () => ({
      connect: async () => {},
      query: async (sql: string) => {
        if (sql.startsWith("CREATE")) writeFileSync(db, sql.split('"')[1]!);
        else if (existsSync(db)) unlinkSync(db);
      },
      end: async () => {},
    }),
  }),
  startMetro: (opts: object) => servers.startMetroProcess(METRO_PORT, { ...opts, metroBin: join(here, "bin", "fake-metro.mjs") }),
  dropDatabase: async (name: string) => { if (existsSync(db) && readFileSync(db, "utf8") === name) unlinkSync(db); },
  readFileSha256: async () => real.expectedApkSha256,
  fileExists: () => true,
};
const code = await tool.runPhoneCallTest(mode === "stop" ? { mode: "stop" } : { mode: "run", proof: "b", apkPath: "/x.apk" }, deps);
console.log(`exit code ${code}`);
process.exitCode = code;

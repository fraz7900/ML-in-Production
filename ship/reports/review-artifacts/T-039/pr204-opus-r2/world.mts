// Real tool code with stand-in programs: real execAdb, real LiveKit script (copy) with a stand-in docker,
// real startMetroProcess, real withBackend, real signals. Only Postgres and the two port checks are doubles.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.js";
import { createDefaultDeps, type PhoneCallTestDeps } from "../../projects/yaarian/scripts/phone-call-test.js";
import { execLiveKitScript, isPortInUse, startMetroProcess } from "../../projects/yaarian/scripts/phone-test-servers.js";

const here = import.meta.dirname;
export const METRO_PORT = 28_081;

export function worldDeps(state: string): PhoneCallTestDeps {
  const real = createDefaultDeps();
  const db = join(state, "database");
  return {
    ...real,
    env: {},
    notePath: join(state, "phone-call-test.json"),
    metroLogPath: join(state, "metro.log"),
    resolveAdb: () => join(here, "bin", "fake-adb.sh"),
    execLiveKit: (cmd, signal) => execLiveKitScript(cmd, signal, join(here, "lk", "scripts", "phone-test-livekit.sh")),
    checkPort: async (p) => (p === 8081 ? isPortInUse(METRO_PORT) : true),
    runWithBackend: (run, opts) => withBackend(run, {
      ...opts,
      spawnImpl: ((_cmd: string, _args: string[], o: { env: NodeJS.ProcessEnv }) =>
        spawn(process.execPath, [join(here, "bin", "fake-backend.mjs")], {
          stdio: "ignore", env: { ...o.env, FAKE_STATE: state, FAKE_BACKEND: process.env.FAKE_BACKEND },
        })) as unknown as typeof spawn,
      createAdminClient: () => ({
        connect: async () => {},
        query: async (sql) => {
          if (sql.startsWith("CREATE")) writeFileSync(db, sql.split('"')[1]!);
          else if (existsSync(db)) unlinkSync(db);
        },
        end: async () => {},
      }),
    }),
    startMetro: (opts) => startMetroProcess(METRO_PORT, { ...opts, metroBin: join(here, "bin", "fake-metro.mjs") }),
    dropDatabase: async (name) => { if (existsSync(db) && readFileSync(db, "utf8") === name) unlinkSync(db); },
    readFileSha256: async () => real.expectedApkSha256,
    fileExists: () => true,
  };
}

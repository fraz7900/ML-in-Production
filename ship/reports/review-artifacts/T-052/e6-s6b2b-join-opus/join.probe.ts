// T-052 S6b2b join review (opus): ERASING and FILES together, in the settings and in the real program.
import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";

const LIMITS = { FILES_MAX_TOTAL_MB: "5000", FILES_MAX_EVIDENCE_MB: "1000" };
const DEPLOYED = { DATABASE_URL: "postgresql://127.0.0.1:1/x", REDIS_URL: "redis://127.0.0.1:1",
  LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: "x".repeat(32),
  DISCOVERY_CURSOR_SECRET: "x".repeat(32), LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", CONSENT_ERA: "1",
  INVITATION_REQUIRED: "true", FRIEND_CALLS_ENABLED: "false" };
type Settings = Record<string, string>;
const word = (settings: Settings) => {
  try {
    return `starts ${readConfig({ ...DEPLOYED, ...settings }).ERASING}`;
  } catch (error) {
    return (error as { startupCode?: string }).startupCode ?? "startup_failed";
  }
};

describe("ERASING and FILES together, as settings", () => {
  for (const DEPLOY_ENV of ["development", "test", "staging", "production"]) {
    for (const ERASING of ["off", "chats", "all"]) {
      it(`${DEPLOY_ENV} ERASING=${ERASING}`, () => {
        const base = { DEPLOY_ENV, ERASING };
        expect(word(base)).toBe(`starts ${ERASING}`);
        expect(word({ ...base, FILES: "off", ...LIMITS })).toBe(`starts ${ERASING}`);
        expect(word({ ...base, FILES: "on" })).toBe("files_limit_setting_required");
        expect(word({ ...base, FILES: "on", FILES_MAX_TOTAL_MB: "1" })).toBe("files_limit_setting_required");
        expect(word({ ...base, FILES: "on", ...LIMITS })).toBe("files_not_built");
        expect(word({ ...base, FILES: "on", ...LIMITS, DB_MAX_CONNECTIONS: "37" })).toBe("startup_failed");
        expect(word({ ...base, FILES: "on", ...LIMITS, DB_MAX_CONNECTIONS: "38" })).toBe("files_not_built");
        expect(word({ ...base, DB_MAX_CONNECTIONS: "35" })).toBe(`starts ${ERASING}`);
      });
    }
    it(`${DEPLOY_ENV} refuses a wrong word, with files on or off`, () => {
      for (const ERASING of ["every", "ALL", " all", ""]) {
        for (const more of [{}, { FILES: "on" }, { FILES: "on", ...LIMITS }]) {
          expect(word({ DEPLOY_ENV, ERASING, ...more })).toBe("startup_failed");
        }
      }
    });
  }
});

it("the real program says these words, in this order of refusals, and reaches no database before them", async () => {
  let connections = 0;
  const server = createServer((socket) => { connections++; socket.destroy(); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  const start = async (extra: Settings) => {
    connections = 0;
    const said = await new Promise<string>((ended) => {
      const child = execFile(process.execPath, ["--import", "tsx", "src/index.ts"], {
        cwd: fileURLToPath(new URL("../../projects/yaarian/services/backend", import.meta.url)), timeout: 30_000,
        env: { PATH: process.env.PATH, ...DEPLOYED, DEPLOY_ENV: "staging", PORT: "0",
          DATABASE_URL: `postgresql://yaarian@127.0.0.1:${port}/x`, REDIS_URL: `redis://127.0.0.1:${port}`, ...extra },
      }, (_error, stdout, stderr) => ended(`${child.exitCode} ${stdout}|${stderr.trim()}`));
    });
    return `${said} ${connections > 0 ? "reached" : "untouched"}`;
  };
  const seen: Record<string, string> = {};
  try {
    seen.all = await start({ ERASING: "all" });
    seen.allFilesOffLimits = await start({ ERASING: "all", FILES: "off", ...LIMITS });
    seen.allFilesOn = await start({ ERASING: "all", FILES: "on" });
    seen.allFilesOnLimits = await start({ ERASING: "all", FILES: "on", ...LIMITS });
    seen.offFilesOnLimits = await start({ ERASING: "off", FILES: "on", ...LIMITS });
    seen.unsaid = await start({});
    seen.unsaidFilesOnLimits = await start({ FILES: "on", ...LIMITS });
    seen.wrong = await start({ ERASING: "every" });
    seen.wrongFilesOnLimits = await start({ ERASING: "every", FILES: "on", ...LIMITS });
  } finally {
    server.close();
  }
  expect(seen).toEqual({
    all: "1 |startup_failed reached",
    allFilesOffLimits: "1 |startup_failed reached",
    allFilesOn: "1 |files_limit_setting_required untouched",
    allFilesOnLimits: "1 |files_not_built untouched",
    offFilesOnLimits: "1 |files_not_built untouched",
    unsaid: "1 |erasing_setting_required untouched",
    unsaidFilesOnLimits: "1 |files_not_built untouched",
    wrong: "1 |startup_failed untouched",
    wrongFilesOnLimits: "1 |startup_failed untouched",
  });
}, 180_000);

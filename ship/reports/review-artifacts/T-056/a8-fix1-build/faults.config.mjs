// T-056 A8: ONE fault, named by A8_FAULT, put into the source while it loads. LOADED proves that it was.
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const mode = process.env.A8_FAULT;
const APP = "/backend/src/app.ts", STORE = "/backend/src/files/store.ts", STORE_T = "/backend/src/files/store.test.ts";
const TAKE_T = "/backend/src/files/take.test.ts", GROUND_T = "/backend/src/safety/erase/files-ground.test.ts";
const SMALL = "/backend/src/auth/small-clean.ts", SMALL_T = "/backend/src/auth/small-clean-files.test.ts";

const LEAST = "const LEAST_LEFT_MS = 500;";
const ASK = "        if (left() < LEAST_LEFT_MS) throw late(); // the pool is not asked\n";
const USE = "        if (ms < LEAST_LEFT_MS) {";
const scoped = (method, type) => `  app.register(async (scope) => {
    scope.addContentTypeParser(${type}, { parseAs: "buffer" }, (_req: unknown, body: unknown, done: any) => done(null, body));
    scope.${method}("/v1/me/avatar", async () => ({ stored: true }));
  });\n`;
const PROFILES = "  registerProfiles(app, services);\n";
const route = (method, type) => [[APP, PROFILES, PROFILES + scoped(method, type)]];
const WAITER = `other.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")`;
const failing = [GROUND_T, WAITER, `other.query<{ pid: number }>("SELECT 1/0 AS pid")`];
const counted = [GROUND_T, "        first.release();\n",
  "        first.release();\n        console.log(\"CHECKED OUT\", suite.pool.totalCount - suite.pool.idleCount);\n"];
const slowServer = [
  [STORE_T, "[/INSERT INTO files/, async (run) => {\n        await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))\n          INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,",
    "[/INSERT INTO files/, async (run, slowDb) => {\n        await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))\n          INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,"],
  [STORE_T, "const result = await run() as { rowCount: number };",
    "slowDb.query(\"SELECT pg_sleep(0.36)\").catch(() => {}); const result = await run() as { rowCount: number };"]];
// Only the release of `tapped` (the file has a second one).
const slowDiscard = [SMALL_T, "db.release = (error) => client.release(error);\n      return db;\n    } };",
  "db.release = (error) => { if (error) setTimeout(() => client.release(error), 1_800); else client.release(); };\n      return db;\n    } };"];

const FAULTS = {
  word_not_caught: [[STORE, "try { room.warn(\"files_nearly_full\"); } catch {", "room.warn(\"files_nearly_full\"); try {} catch {"]],
  lines_apart: [["/backend/src/config.ts", "regex(/^[1-9][0-9]*$/)", "regex(/^[1-9][0-9]*$/m)"]],
  named_skip: [[APP, "  for (const partition of distinctPools) {\n",
    "  for (const partition of distinctPools) {\n    if (partition.options.application_name === \"yaarian_files\") continue;\n"]],
  pools_said_first: [[APP, "[...closedJobs, ...closedPools]", "[...closedPools, ...closedJobs]"]],
  route_webp: route("put", "\"image/webp\""),
  route_octets: route("put", "\"application/octet-stream\""),
  route_options: route("options", "\"image/jpeg\""),
  route_behind_setting: [[APP, "if (config.CONSENT_V3_ENABLED) registerConsentV3(app, services);",
    `if (config.CONSENT_V3_ENABLED) { registerConsentV3(app, services);\n${scoped("put", "\"image/jpeg\"")}  }`]],
  object_catchall: [["/shared/dist/chat.js", "    sentAt: UtcTimestamp,\n});",
    "    sentAt: UtcTimestamp,\n}).catchall(z.object({ id: z.string() }).strict());"]],
  waiter_fails: [failing, counted],
  waiter_fails_unrepaired: [failing, counted, [GROUND_T, ".catch((error: unknown) => { other.release(); throw error; })", ""]],
  by_error_code: [[SMALL, "  } catch {\n    filesFailed = true;\n",
    "  } catch (failure) {\n    batchAnswered = String((failure as { code?: string }).code).startsWith(\"08\");\n    filesFailed = true;\n"]],
  slow_discard: [slowDiscard],
  slow_discard_old_poll: [slowDiscard, [SMALL_T, ",\n      { timeout: 5_000 }).toBe(8);", ").toBe(8);"]],
  least_550: [[STORE, LEAST, "const LEAST_LEFT_MS = 550;"]],
  least_499: [[STORE, LEAST, "const LEAST_LEFT_MS = 499;"]],
  second_use_1650: [[STORE, USE, "        if (ms < (again ? 1650 : LEAST_LEFT_MS)) {"]],
  second_use_never: [[STORE, USE, "        if (!again && ms < LEAST_LEFT_MS) {"]],
  refused_is_queried: [[STORE, "          client.release();\n", "          await client.query(\"SELECT 1\");\n          client.release();\n"]],
  no_guard: [[STORE, ASK, ""]],
  slow_server_360: slowServer,
  any_string: [[TAKE_T, "node.text === \"createRequire\" && names(node.parent)", "node.text === \"createRequire\""]],
  no_string: [[TAKE_T, "node.text === \"createRequire\" && names(node.parent)", "node.text === \"createRequire\" && !node.parent"]],
};

if (!FAULTS[mode]) throw Error(`unknown fault ${mode}`);
export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 30_000, hookTimeout: 40_000 },
  plugins: [{
    name: "a8-faults",
    enforce: "pre",
    transform(source, id) {
      const edits = FAULTS[mode].filter(([file]) => id.endsWith(file));
      if (!edits.length) return;
      let text = source;
      for (const [file, before, after] of edits) {
        const found = text.split(before).length - 1;
        if (found !== 1) throw Error(`source drift for ${mode} in ${file}: ${found} x ${before}`);
        text = text.replace(before, () => after);
      }
      process.stderr.write(`LOADED ${mode} ${id.split("/").pop()}\n`);
      return text;
    },
  }],
};

// T-056 A8 repair 1: ONE case, named by A8_FAULT, put into the source while it loads. LOADED proves that it was.
// Astra's own guard probe is imported from the review folder; its route and its failed start are written as theirs.
import { fileURLToPath } from "node:url";

import { guard } from "/home/fraz79/projects/paseo-trial-repo/data/mvp/t056-a8-r1-astra/probes.mjs";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const mode = process.env.A8_FAULT;
const APP = "/backend/src/app.ts", STORE = "/backend/src/files/store.ts";
const TAKE_T = "/backend/src/files/take.test.ts", SW_T = "/backend/src/files-switch.test.ts";

// The check as round 1 had it: a string counts only where it reaches or names something.
const narrowed = [
  [TAKE_T, `((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === "createRequire")`,
    `(ts.isIdentifier(node) && node.text === "createRequire")
        || (ts.isStringLiteralLike(node) && node.text === "createRequire" && (ts.isElementAccessExpression(node.parent)
          || ts.isComputedPropertyName(node.parent) || ts.isImportSpecifier(node.parent)
          || ts.isExportSpecifier(node.parent) || ts.isBindingElement(node.parent)))`],
  [TAKE_T, "ts.createSourceFile(\"x.ts\", code, ts.ScriptTarget.Latest)",
    "ts.createSourceFile(\"x.ts\", code, ts.ScriptTarget.Latest, true)"]];
const probe = [
  [TAKE_T, "anywhere in the server\", () => {", "anywhere in the server\", async () => {"],
  [TAKE_T, "const sources = sourcesOf", guard + "const sources = sourcesOf"]];

const route = (flag, method, type) => [[APP, "  registerAuth(app, services);\n", `  registerAuth(app, services);
  if (${flag}) app.register(async (scope) => {
    scope.addContentTypeParser("${type}", { parseAs: "buffer" }, async (_req: unknown, body: unknown) => body);
    scope.${method}("/v1/me/avatar", async () => ({ ok: true }));
  });\n`]];

// Astra's failed start: the last step of `ready` fails, and the database is asked what is left.
const failedStart = [
  [APP, "await redis.ping().catch", "await Promise.reject(new Error(\"ping failed\")).catch"],
  [SW_T, "expect((await stop(\"on\", \"yaarian_foreground\", true)).failure).toBe(\"the job failed\");",
    `const orig = Pool.prototype.end;
      await expect(stop("on", "yaarian_foreground", true)).rejects.toThrow("redis_unreachable");
      const left = (await suite.pool.query("SELECT application_name FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'yaarian_maintenance' AND position($1 in current_setting('search_path')) > 0", [suite.redisPrefix])).rows;
      console.log("SESSIONS", left.length, "spy restored", orig === Pool.prototype.end);
      expect(left).toEqual([]);`],
  // The start fails before the job, so the line about the job does not belong to the probe.
  [SW_T, "      expect(job).toHaveBeenCalledTimes(1);\n", ""]];
const unclosed = [SW_T, "        await app.close().catch(() => {});\n", ""];

const FAULTS = {
  astra_guard: probe,
  astra_guard_narrowed: [...narrowed, ...probe],
  controls_narrowed: narrowed,
  astra_route_v3_off: route("!config.CONSENT_V3_ENABLED", "put", "image/jpeg"),
  route_v3_on: route("config.CONSENT_V3_ENABLED", "put", "image/jpeg"),
  route_heic: route("true", "put", "image/heic"),
  route_multipart: route("true", "post", "multipart/form-data"),
  full_not_caught: [[STORE, "say(warn, \"files_full\");", "warn(\"files_full\");"]],
  other_id: [[STORE, "if (nearlyFull) say(room.warn, \"files_nearly_full\");",
    "if (nearlyFull) try { room.warn(\"files_nearly_full\"); } catch { return newOpaqueId(\"fil\"); }"]],
  second_is_queried: [[STORE, "          client.release();\n",
    "          if (again) await client.query(\"SELECT 1\");\n          client.release();\n"]],
  astra_failed_start: failedStart,
  astra_failed_start_unrepaired: [...failedStart, unclosed],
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

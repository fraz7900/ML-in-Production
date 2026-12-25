// Fresh Opus, round 1 of T-051 H12a (811a3015) and H10 (5e8378fe). Every fault is its own project, planted while a module
// loads, with its own plugin name; no tracked file changes. "h12a-*" needs the first head, "h10-*" the second.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const OLD = ["src/client-version.test.ts"];
const CODE = ["src/auth/invitations.test.ts"];
const BOTH = [...CODE, "src/auth/replace.test.ts"];
const version = (from, to) => ({ tests: OLD, edits: [["client-version.ts", from, to]] });
const claim = (from, to, tests = CODE) => ({ tests, edits: [["auth/invitations.ts", from, to]] });
const replace = (from, to, tests = CODE) => ({ tests, edits: [["auth/replace.ts", from, to]] });

const FAULTS = {
  "h12a-listed-messages-write": version(`  "GET /v1/friendships/:id/messages",\n`, `  "GET /v1/friendships/:id/messages",\n  "POST /v1/friendships/:id/messages",\n`),
  "h12a-no-own-profile": version(`  "GET /v1/me/profile",\n`, ""),
  "h12a-no-v1-consent-read": version(`  "GET /v1/friendships/:id/call-consent",\n`, ""),
  "h12a-by-path-not-pattern": version("request.routeOptions.url;", "request.url;"),
  "h12a-method-ignored": version("if (OPEN_TO_OLD_APPS.has(`${request.method} ${route}`)) return;", "if ([...OPEN_TO_OLD_APPS].some((entry) => entry.endsWith(` ${route}`))) return;"),
  "h12a-unknown-path-refused": version("request.is404 || route === undefined || !VERSIONED.test(route)", "route !== undefined && !VERSIONED.test(route)"),
  "h12a-last-part-only": version("first !== -1 && parts[first]! < least[first]!", "parts[2]! < least[2]!"),
  "h12a-another-word": version(`"client_too_old");`, `"suspended");`),
  "h12a-status-401": version("HttpError(403,", "HttpError(401,"),
  "h12a-further-key": { tests: OLD, edits: [["app.ts", "send({ error: code });", `send(code === "client_too_old" ? { error: code, lowest: "1" } : { error: code });`]] },
  "h12a-hook-after-sign-in": { tests: OLD, edits: [["app.ts", `app.addHook("onRequest", refuseOldApps(`, `app.addHook("preValidation", refuseOldApps(`]] },
  "h12a-hook-after-handler-limits": { tests: OLD, edits: [["app.ts", `app.addHook("onRequest", refuseOldApps(`, `app.addHook("preSerialization", refuseOldApps(`]] },
  // RETURNING is worked out after the wait for the row; a claim that comes back false is then rolled back by the refusal.
  "fix-expiry": { tests: BOTH, edits: [["auth/invitations.ts", "return Boolean(await one(db, `", "return (await one<{ good: boolean }>(db, `"],
    ["auth/invitations.ts", "RETURNING 1\n  `, [hashOf(code.data)]));", "RETURNING expires_at > clock_timestamp() AS good\n  `, [hashOf(code.data)]))?.good === true;"]] },
  "fix-f71": { tests: OLD, edits: [["client-version.ts", `lowest)) throw new HttpError(403, "client_too_old");`,
    `lowest)) { if (request.headers.upgrade !== undefined) reply.raw.once("finish", () => request.raw.socket.destroy()); throw new HttpError(403, "client_too_old"); }`],
  ["client-version.ts", "async (request: FastifyRequest)", `async (request: FastifyRequest, reply: import("fastify").FastifyReply)`]] },

  "h10-any-status-lets-in": claim("used_at IS NULL AND ", ""),
  "h10-claim-time-of-the-start": claim("expires_at > clock_timestamp()", "expires_at > now()"),
  "h10-expiry-turned-round": claim("expires_at > clock_timestamp()", "expires_at >= created_at"),
  "h10-loose-form": claim("InvitationCode.safeParse(header)", "InvitationCode.safeParse(typeof header === \"string\" ? header.split(\",\")[0]!.trim() : header)"),
  "h10-small-letters-taken": claim("InvitationCode.safeParse(header)", "InvitationCode.safeParse(typeof header === \"string\" ? header.toUpperCase() : header)"),
  "h10-plain-hash-of-lower-case": claim(`update(code).digest("hex")`, `update(code.toLowerCase()).digest("hex")`),
  "h10-stores-the-account": claim("SET used_at = clock_timestamp()", "SET used_at = clock_timestamp(), created_at = clock_timestamp()"),
  "h10-suspended-needs-a-code": replace("if (!found && config.INVITATION_REQUIRED) {", `if ((!found || found.status !== "active") && config.INVITATION_REQUIRED) {`),
  "h10-restart-forgotten": replace("    if (claimed) throw new Restart();\n", ""),
  "h10-second-look-forgotten": replace("      found = await findByPhone(db, input.installHash);\n      if (!found) throw new HttpError(403", "      if (!found) throw new HttpError(403"),
  "h10-refusal-commits": replace(`if (!found) throw new HttpError(409, "conflict");`, `if (!found) throw Object.assign(new HttpError(409, "conflict"), { commit: true });`),
  "h10-handle-first": replace("  let claimed = false;\n", `  let claimed = false;\n  if (!found && await one(db, "SELECT 1 FROM accounts WHERE lower(handle) = lower($1)", [input.handle])) throw new HttpError(409, "conflict");\n`),
  "h10-bad-form-said-otherwise": { tests: CODE, edits: [["auth/routes.ts", "    await rate.check(\"registerGlobal\", \"all\");\n", "    if (services.config.INVITATION_REQUIRED && String(request.headers[INVITATION_HEADER.toLowerCase()] ?? \"x\").length > 40) throw new HttpError(400, \"invalid_request\");\n    await rate.check(\"registerGlobal\", \"all\");\n"]] },
  "h10-limit-after-the-code": { tests: ["src/auth/**/*.test.ts", "src/app.test.ts", "src/limits*.test.ts", "src/backend.test.ts"], edits: [["auth/routes.ts", "    await rate.check(\"registerGlobal\", \"all\");\n", ""]] },
  "h10-setting-unsaid-open": { tests: CODE, edits: [["config.ts", "said === undefined ? !allowLocalDev", "said === undefined ? false"]] },
  "h10-setting-wrong-word-open": { tests: CODE, edits: [["config.ts", `INVITATION_REQUIRED: z.enum(["true", "false"]).optional()`, `INVITATION_REQUIRED: z.enum(["true", "false"]).optional().catch("false")`]] },
};

const plant = (name) => ({
  name: `planted-fault-t051-${name}`, enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[name].edits) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
});
const packages = (name) => ({
  name: `t051-packages-${name}`, enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
});
const limits = { testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false };
const probe = (name) => ({
  root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } }, plugins: [packages(name)],
  test: { ...limits, name, dir: HERE, include: [`${HERE}${name}.probe.test.ts`] },
});

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    fileParallelism: false,
    projects: [
      ...["h12a", "h10", "timing", "migration", "close", "f71", "leftovers"].map(probe),
      // The same reproduction with one possible repair planted: the hook itself closes the socket of a refused upgrade.
      { ...probe("f71"), plugins: [packages("f71-fixed"), plant("fix-f71")], test: { ...probe("f71").test, name: "f71-fixed" } },
      { ...probe("h10"), plugins: [packages("h10-fixed"), plant("fix-expiry")], test: { ...probe("h10").test, name: "h10-fixed" } },
      { root: `${HERE}copies/joined/projects/yaarian/services/backend`, server: { fs: { strict: false } },
        test: { ...limits, name: "joined", include: ["src/joined.probe.test.ts", "src/client-version.test.ts", "src/auth/invitations.test.ts",
          "src/config.test.ts", "src/lock-sites.test.ts", "src/migration-loader.test.ts"] } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name: `fault-${name}`, include: tests, testTimeout: 30_000 } })),
    ],
  },
};

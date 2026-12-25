// Fresh Opus, round 1 of T-053 S1a at 67d8a90f. Project "probe" runs the probes on the unchanged code; every fault is its
// own project and is planted while a module loads, so no tracked file changes. Each fault has its own plugin name.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const SUSPENDED = ["src/auth/suspended.test.ts"];
const barred = (from, to) => ({ tests: SUSPENDED, edits: [["auth/barred.ts", from, to]] });
const routes = (from, to, tests = SUSPENDED) => ({ tests, edits: [["auth/routes.ts", from, to]] });
const LET_IN = `const me = (await (await import("./auth/routes.js")).requestSession(pool, http, { whileSuspended: true })).accountId;`;

const FAULTS = {
  "banned-is-not-barred": barred(`status === "suspended" || status === "banned"`, `status === "suspended"`),
  "failed-look-keeps-401": barred(`return new HttpError(503, "internal");\n  }`, `return error;\n  }`),
  "closed-at-second-look-503": barred(` || session.status === "closed"`, ""),
  "active-again-keeps-401": barred(`: new HttpError(503, "internal");\n  } catch`, `: error;\n  } catch`),
  "look-without-deadline": barred("lookupSession(pool, tokenHash, requestDeadline(request))", "lookupSession(pool, tokenHash)"),
  "every-error-is-looked-at": barred(" || error.status !== 401", ""),
  "call-routes-not-marked": { tests: SUSPENDED, edits: [["calls/accept-session.ts", ".then((session) => markSignedIn(request, session))", ""]] },
  "sign-out-refused": routes(`requestSession(pool, request, { whileSuspended: true });\n    await pool.query("DELETE`,
    `requestSession(pool, request);\n    await pool.query("DELETE`),
  "suspended-reads-friend-requests": { tests: [...SUSPENDED, "src/backend.test.ts"], edits: [["friends.ts",
    `app.get("/v1/friend-requests", async (http) => {\n    const me = await viewer(pool, http);`,
    `app.get("/v1/friend-requests", async (http) => {\n    ${LET_IN}`]] },
  "suspended-reads-friends": { tests: [...SUSPENDED, "src/backend.test.ts"], edits: [["friends.ts",
    `app.get("/v1/friendships", async (http) => {\n    const me = await viewer(pool, http);`,
    `app.get("/v1/friendships", async (http) => {\n    ${LET_IN}`]] },
};

const plant = (name) => ({
  name: `planted-fault-${name}`, enforce: "pre",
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
const packages = {
  name: "packages-of-the-backend", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const limits = { testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false };

export default {
  root: BACKEND,
  test: {
    projects: [
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages],
        test: { ...limits, name: "probe", dir: HERE, include: [`${HERE}*.probe.test.ts`] } },
      // Does probe P1 notice what the slice's own tests did not?
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [plant("suspended-reads-friends"), packages],
        test: { ...limits, name: "check_p1", dir: HERE, include: [`${HERE}*.probe.test.ts`] } },
      { root: BACKEND, plugins: [plant("every-error-is-looked-at")],
        test: { ...limits, name: "check_errors", include: ["src/backend.test.ts"] } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name, include: tests } })),
    ],
  },
};

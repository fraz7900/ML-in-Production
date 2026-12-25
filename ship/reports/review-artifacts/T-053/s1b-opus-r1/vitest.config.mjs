// Fresh Opus, round 1 of T-053 S1b at 30dc09c6. "probe" runs the probes on the unchanged code; every fault is its own
// project and is planted while a module loads, so no tracked file changes. Each fault has its own plugin name.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const STATUS = ["src/auth/account-status.test.ts"];
const ROUTES = ["src/auth/barred-routes.test.ts"];
const SCAN = ["src/auth/suspended.test.ts"];
const status = (from, to, tests = STATUS) => ({ tests, edits: [["auth/account-status.ts", from, to]] });
const migration = (from, to) => ({ tests: STATUS, edits: [["db.ts", `await db.query(await readFile(new URL(file, directory), "utf8"));`,
  `await db.query((await readFile(new URL(file, directory), "utf8")).replace(${JSON.stringify(from)}, ${JSON.stringify(to)}));`]] });
// The scan reads the files from the disk, so a new line is added to what it reads.
const scanned = (line) => ({ tests: SCAN, edits: [["auth/suspended.test.ts", `readFileSync(join(SOURCES, file), "utf8").split("\\n").flatMap(`,
  `(readFileSync(join(SOURCES, file), "utf8") + (file === "profiles.ts" ? ${JSON.stringify(`\n${line}`)} : "")).split("\\n").flatMap(`]] });
const NEW_ROUTE = `app.get("/v1/friendships", async (http) => {`;

const FAULTS = {
  "route-friends-lets-barred-in": { tests: ROUTES, edits: [["friends.ts", `${NEW_ROUTE}\n    const me = await viewer(pool, http);`,
    `${NEW_ROUTE}\n    const me = (await (await import("./auth/routes.js")).requestSession(pool, http, { whileSuspended: true })).accountId;`]] },
  "route-new-without-sign-in": { tests: ROUTES, edits: [["friends.ts", NEW_ROUTE, `app.get("/v1/new-list", async () => ({ items: [] }));\n  ${NEW_ROUTE}`]] },
  "look-on-the-requests-own-time": { tests: ROUTES, edits: [["auth/barred.ts", "deadlineAfter(SECOND_LOOK_MS)",
    `(await import("./deadline.js")).requestDeadline(request)`]] },
  "look-has-thirty-seconds": { tests: [...ROUTES, ...SCAN], edits: [["auth/barred.ts", "SECOND_LOOK_MS = 1_000", "SECOND_LOOK_MS = 30_000"]] },
  "status-refuses-the-barred": status(", { whileSuspended: true }", ""),
  "status-of-a-closed-one": status(` AND status <> 'closed'`, ""),
  "status-hides-the-missing-reason": status(`row.reason ?? "rules"`, `row.reason ?? "review"`),
  "status-ban-reads-as-suspension": status(`row.status === "banned" ?`, `row.status === "nobody" ?`),
  "status-without-no-store": status(`reply.header("cache-control", "no-store");`, "void reply;"),
  "status-limit-for-all-together": status("session.accountId);\n    const row", `"all");\n    const row`),
  "check-is-validated": migration(" NOT VALID;", ";"), // with the semicolon: the comment above it has the words too
  "check-takes-endless": migration(" AND isfinite(suspended_until)", ""),
  "check-ban-may-end": migration("status = 'suspended' AND isfinite", "isfinite"),
  "scan-reply-code": scanned(`return reply.code(401).send({ error: "unauthorized" });`),
  "scan-constant": scanned("const SIGNED_OUT = 401;"),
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
const limits = { testTimeout: 90_000, hookTimeout: 60_000, fsModuleCache: false };

export default {
  root: BACKEND,
  test: {
    fileParallelism: false,
    projects: [
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages],
        test: { ...limits, name: "probe", dir: HERE, include: [`${HERE}*.probe.test.ts`] } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name, include: tests } })),
    ],
  },
};

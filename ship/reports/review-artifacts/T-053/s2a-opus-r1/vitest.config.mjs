// Fresh Opus, round 1 of T-053 S1c at 4ff6e61c (read at 054c3a05, same server). "probe" runs probes on the unchanged code;
// every fault is its own project, planted while a module loads, so no tracked file changes.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const STATUS = ["src/auth/account-status.test.ts"];
const ROUTES = ["src/auth/barred-routes.test.ts"];
const SCAN = ["src/auth/suspended.test.ts"];
const migration = (from, to) => ({ tests: STATUS, edits: [["db.ts", `await db.query(await readFile(new URL(file, directory), "utf8"));`,
  `await db.query((await readFile(new URL(file, directory), "utf8")).replace(${JSON.stringify(from)}, ${JSON.stringify(to)}));`]] });
const readme = (from, to) => ({ tests: STATUS, edits: [["auth/account-status.test.ts", `new URL("../../README.md", import.meta.url), "utf8")`,
  `new URL("../../README.md", import.meta.url), "utf8").replace(${JSON.stringify(from)}, ${JSON.stringify(to)})`]] });
const scanned = (line) => ({ tests: SCAN, edits: [["auth/suspended.test.ts", `readFileSync(join(SOURCES, file), "utf8").split("\\n").flatMap(`,
  `(readFileSync(join(SOURCES, file), "utf8") + (file === "profiles.ts" ? ${JSON.stringify(`\n${line}`)} : "")).split("\\n").flatMap(`]] });

const FAULTS = {
  "no-lower-bound": migration("AND suspended_until >= '2020-01-01T00:00:00Z' ", "AND suspended_until > '-infinity' "),
  "no-upper-bound": migration("AND suspended_until < '10000-01-01T00:00:00Z'", "AND isfinite(suspended_until)"),
  "upper-bound-a-second-early": migration("< '10000-01-01T00:00:00Z'", "< '9999-12-31T23:59:59Z'"),
  "ban-may-have-an-end": migration("(status = 'suspended'\n    AND", "(status IN ('suspended', 'banned')\n    AND"),
  "readme-ban-keeps-the-end": readme("status = 'banned', suspended_until = NULL", "status = 'banned'"),
  "readme-lift-keeps-the-reason": readme(", status_reason = NULL WHERE", " WHERE"),
  "look-has-thirty-seconds": { tests: ROUTES, edits: [["auth/barred.ts", "SECOND_LOOK_MS = 1_000", "SECOND_LOOK_MS = 30_000"]] },
  "look-has-half-a-second": { tests: ROUTES, edits: [["auth/barred.ts", "SECOND_LOOK_MS = 1_000", "SECOND_LOOK_MS = 500"]] },
  "scan-behind-an-address": scanned(`reply.header("link", "https://example.org").code(401);`),
  "scan-name-in-capitals": scanned(`throw new HttpError(HTTP_STATUS_UNAUTHORIZED, "unauthorized");`),
  "scan-second-looks-line-elsewhere": scanned(`if (!(error instanceof HttpError) || error.status !== 401 || tokenHash === undefined) return error;`),
  "scan-comment-first": scanned(`/* why */ return reply.code(401).send();`),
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
  cacheDir: `${HERE}cache/vite`,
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

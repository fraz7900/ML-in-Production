// Fresh Opus, T-051 H15b (af4b4985). Faults and the old app.ts are planted while a module loads; no tracked file changes.
import { readFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const FAULTS = {
  // The unknown Expect is answered but its body is left to the client's connection as before; the entry is never set.
  "cut-only-idle": ["app.server.closeAllConnections()", "app.server.closeIdleConnections()"],
  "keepalive-off-instead-of-one": ["app.server.keepAliveTimeout = 1;", "app.server.keepAliveTimeout = 0;"],
  "check-every-30s": ["const TIMEOUT_CHECK_MS = 1_000;", "const TIMEOUT_CHECK_MS = 30_000;"],
  "our-listener-only": [`app.server.removeAllListeners("upgrade");`, `app.server.removeListener("upgrade", app.server.listeners("upgrade")[0] as () => void);`],
  "forget-at-finish-of-any": ["if (latest.get(socket) === response) latest.delete(socket);", "latest.delete(socket);"],
  "expect-closes-nothing-owed": ["    owe(request, response);\n    response.writeHead(417", "    response.writeHead(417"],
  "expect-swallows-continue": [`  app.server.on("checkExpectation",`, `  app.server.on("checkContinue", (_request: IncomingMessage, response: ServerResponse) => { response.writeHead(417).end(); });\n  app.server.on("checkExpectation",`],
  "cut-timer-never-cleared": [`app.server.once("close", () => clearTimeout(cut));`, "void cut;"],
};
const plant = (name, [from, to]) => ({
  name: `planted-h15b-${name}`, enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/app.ts`) return undefined;
    if (code.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
    process.stderr.write(`APPLIED ${name}\n`);
    return { code: code.replace(from, () => to), map: null };
  },
});
const oldApp = {
  name: "h15b-the-old-app", enforce: "pre",
  transform(_code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/app.ts`) return undefined;
    process.stderr.write("APPLIED old app.ts (aecfa7a5)\n");
    return { code: readFileSync(`${HERE}copies/app.h15.ts`, "utf8"), map: null };
  },
};
const packages = {
  name: "h15b-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const limits = { testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false };
const probe = (name, file, plugins = [], version = "new") => ({
  root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } }, plugins: [packages, ...plugins],
  test: { ...limits, name, dir: HERE, include: [`${HERE}${file}`], provide: { version } },
});
const both = (name, file) => [probe(`${name}-new`, file), probe(`${name}-old`, file, [oldApp], "old")];

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    maxWorkers: 3,
    projects: [
      ...both("raw", "h15-raw.probe.test.ts"),
      ...both("cost", "h15-cost.probe.test.ts"),
      ...both("holds", "h15b-holds.probe.test.ts"),
      ...both("close", "h15b-close.probe.test.ts"),
      ...both("store", "h15b-store.probe.test.ts"),
      ...both("more", "h15b-more.probe.test.ts"),
      ...both("unread", "h15b-unread.probe.test.ts"),
      { root: BACKEND, test: { ...limits, name: "checks", testTimeout: 15_000, hookTimeout: 30_000,
        include: ["src/upgrade.test.ts", "src/client-version*.test.ts", "src/app*.test.ts", "src/*deliver*.test.ts", "src/*event*.test.ts",
          "src/*clos*.test.ts", "src/logging*.test.ts", "src/admission*.test.ts", "src/*start*.test.ts", "src/*stop*.test.ts", "src/*index*.test.ts"] } },
      ...Object.entries(FAULTS).map(([name, edit]) =>
        ({ root: BACKEND, plugins: [plant(name, edit)], test: { ...limits, name: `fault-${name}`, include: ["src/upgrade.test.ts"] } })),
    ],
  },
};

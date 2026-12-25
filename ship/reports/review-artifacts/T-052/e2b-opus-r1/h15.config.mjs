// Fresh Opus, round 1 of T-051 H15 (aecfa7a5). Faults and the old app.ts are planted while a module loads; no tracked file changes.
import { readFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const EARLIER = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h12a-opus-r2/";

const LIMIT = "    socket.setTimeout?.(UPGRADE_LIMIT_MS, () => socket.destroy());\n";
const OWED = "    if (latest.get(socket)?.writableFinished === false) socket.destroy();\n";
const FAULTS = {
  "no-owed-check": [OWED, ""],
  "no-limit": [LIMIT, ""],
  "hard-limit": [LIMIT, "    setTimeout(() => socket.destroy(), UPGRADE_LIMIT_MS);\n"],
  "latest-never-set": ["latest.set(request.socket, response);", "void request; void response;"],
  "first-not-latest": ["latest.set(request.socket, response);", "if (!latest.has(request.socket)) latest.set(request.socket, response);"],
  "ended-not-finished": ["?.writableFinished === false", "?.writableEnded === false"],
  "any-used-connection": [OWED, "    if (latest.has(socket)) socket.destroy();\n"],
  "no-finish": [`    if (request.headers.upgrade !== undefined) response.once("finish", () => request.socket?.destroy());\n`, ""],
  "finish-for-everyone": ["if (request.headers.upgrade !== undefined) response.once", "response.once"],
  "after-the-plugin": [`  app.server.on("upgrade", (_request: IncomingMessage, socket: Socket) => {`, `  app.addHook("onReady", async () => { app.server.on("upgrade", late); });\n  const late = ((_request: IncomingMessage, socket: Socket) => {`],
  "gone-at-the-close": ["  const routing = app.routing;\n", `  app.addHook("preClose", async () => { app.server.removeAllListeners("upgrade"); });\n  const routing = app.routing;\n`],
  "limit-of-a-minute": ["export const UPGRADE_LIMIT_MS = 10_000;", "export const UPGRADE_LIMIT_MS = 60_000;"],
};
// One possible repair of what the close probe shows: our listener answers nobody, so it closes at once when it is alone.
const plant = (name, [from, to]) => ({
  name: `planted-h15-${name}`, enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/app.ts`) return undefined;
    if (code.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
    process.stderr.write(`APPLIED ${name}\n`);
    return { code: code.replace(from, () => to), map: null };
  },
});
const REPAIR = [OWED, `    if (latest.get(socket)?.writableFinished === false || app.server.listenerCount("upgrade") === 1) socket.destroy();
  });
  app.server.on("checkExpectation", (request: IncomingMessage, response: ServerResponse) => {
    latest.set(request.socket, response);
    response.writeHead(417).end();
`];
const oldApp = {
  name: "h15-the-old-app", enforce: "pre",
  transform(_code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/app.ts`) return undefined;
    process.stderr.write("APPLIED old app.ts\n");
    return { code: readFileSync(`${HERE}copies/app.h12a.ts`, "utf8"), map: null };
  },
};
const packages = (name, from) => ({
  name: `h15-packages-${name}`, enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(from) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
});
const limits = { testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false };
const probe = (name, file, plugins = [], version = "new", from = HERE) => ({
  root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } }, plugins: [packages(name, from), ...plugins],
  test: { ...limits, name, dir: from, include: [`${from}${file}`], provide: { version } },
});

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    maxWorkers: 3,
    projects: [
      probe("raw-new", "h15-raw.probe.test.ts"),
      probe("raw-old", "h15-raw.probe.test.ts", [oldApp], "old"),
      probe("raw-repaired", "h15-raw.probe.test.ts", [plant("repair", REPAIR)], "repaired"),
      ...["ended-not-finished", "first-not-latest", "gone-at-the-close"].map((name) =>
        probe(`harm-${name}`, "h15-raw.probe.test.ts", [plant(`harm-${name}`, FAULTS[name])], `harm-${name}`)),
      probe("more", "h15-more.probe.test.ts"),
      { root: BACKEND, plugins: [plant("repair-tests", REPAIR)], test: { ...limits, name: "repaired-tests", include: ["src/upgrade.test.ts"] } },
      probe("cost-new", "h15-cost.probe.test.ts"),
      probe("cost-old", "h15-cost.probe.test.ts", [oldApp], "old"),
      probe("earlier-deep", "deep.probe.test.ts", [], "new", EARLIER),
      probe("earlier-raw", "raw.probe.test.ts", [], "new", EARLIER),
      probe("earlier-f71", "f71.probe.test.ts", [], "new", EARLIER),
      probe("earlier-headers", "headers.probe.test.ts", [], "new", EARLIER),
      { root: BACKEND, test: { ...limits, name: "h15-checks", testTimeout: 15_000, hookTimeout: 30_000,
        include: ["src/upgrade.test.ts", "src/client-version*.test.ts", "src/app*.test.ts", "src/*deliver*.test.ts", "src/*event*.test.ts",
          "src/*clos*.test.ts", "src/logging*.test.ts", "src/admission*.test.ts"] } },
      ...Object.entries(FAULTS).map(([name, edit]) =>
        ({ root: BACKEND, plugins: [plant(name, edit)], test: { ...limits, name: `fault-${name}`, include: ["src/upgrade.test.ts"] } })),
    ],
  },
};

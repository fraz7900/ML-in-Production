// Fresh Opus, round 2 of T-051 H12a (7d86b119). Faults are planted while a module loads; no tracked file changes.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

const FAULTS = {
  "no-time-limit": ["      socket.setTimeout(UPGRADE_LIMIT_MS, () => socket.destroy());\n", ""],
  "no-finish": [`      response.once("finish", () => socket.destroy());\n`, ""],
  "hard-limit": ["socket.setTimeout(UPGRADE_LIMIT_MS, () => socket.destroy());", "setTimeout(() => socket.destroy(), UPGRADE_LIMIT_MS);"],
};
// One possible repair of the header condition: only upgrades come through app.routing.
const REPAIR = ["request.headers.upgrade !== undefined && socket !== undefined", "socket !== undefined"];

const plant = (name, [from, to]) => ({
  name: `planted-h12a-r2-${name}`, enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/app.ts`) return undefined;
    if (code.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
    process.stderr.write(`APPLIED ${name}\n`);
    return { code: code.replace(from, () => to), map: null };
  },
});
const packages = (name) => ({
  name: `h12a-r2-packages-${name}`, enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
});
const probe = (name, plugins = []) => ({
  root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } }, plugins: [packages(name), ...plugins],
  test: { name, dir: HERE, include: [`${HERE}raw.probe.test.ts`], testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false },
});
const deep = (name, plugins) => {
  const made = probe(name, plugins);
  return { ...made, test: { ...made.test, include: [`${HERE}deep.probe.test.ts`] } };
};
const other = (name) => {
  const made = probe(name);
  return { ...made, test: { ...made.test, include: [`${HERE}${name}.probe.test.ts`] } };
};

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    fileParallelism: false,
    projects: [
      probe("raw"),
      probe("raw-repaired", [plant("repair", REPAIR)]),
      deep("deep"),
      // One possible repair of F-T-051-121: the time limit is set at the server's own upgrade event, before the plugin.
      deep("deep-repaired", [plant("repair-121", ["\n  endRefusedUpgrades(app);\n", `
  endRefusedUpgrades(app);
  const limit = (_request: unknown, socket: Socket) => { socket.setTimeout(UPGRADE_LIMIT_MS, () => socket.destroy()); };
  app.server.on("upgrade", limit as never);
  app.addHook("preClose", async () => { app.server.removeListener("upgrade", limit as never); });
`])]),
      other("f71"), other("headers"),
      // A plugin that no longer goes through app.routing.
      { root: BACKEND, plugins: [plant("other-dispatch", ["\n  endRefusedUpgrades(app);\n", `
  const direct = app.routing;
  endRefusedUpgrades(app);
  app.addHook("onReady", async () => {
    const http = await import("node:http");
    app.server.removeAllListeners("upgrade");
    app.server.on("upgrade", (request, socket) => {
      const response = new http.ServerResponse(request);
      response.assignSocket(socket as Socket);
      direct.call(app, request, response);
    });
  });
`])], test: { name: "fault-other-dispatch", include: ["src/upgrade.test.ts"], testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false } },
      // The state before the fix pass: the wrapper is never put in.
      deep("deep-before", [plant("before", ["\n  endRefusedUpgrades(app);\n", "\n"])]),
      ...Object.entries(FAULTS).map(([name, edit]) => ({
        root: BACKEND, plugins: [plant(name, edit)],
        test: { name: `fault-${name}`, include: ["src/upgrade.test.ts"], testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false },
      })),
    ],
  },
};

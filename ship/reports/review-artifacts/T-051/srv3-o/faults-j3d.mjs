const UP = ["src/upgrade.test.ts"];
const STOP = ["src/events-stop.test.ts"];
const HOOKS = `app.addHook("preClose", async () => { revocations.markClosed(); });
  app.addHook("onClose", async () => { await revocations.close(); });`;
const app = (from, to, tests = UP) => ({ tests, edits: [["app.ts", from, to]] });
const hooks = (to) => ({ tests: STOP, edits: [["delivery.ts", HOOKS, to]] });
export const FAULTS = {
  baseHook: hooks('app.addHook("preClose", async () => revocations.close());'),
  // Not a fault: a proposal. The subscriptions are given back inside the one onClose of app.ts, before the pools end.
  proposal: { tests: STOP, edits: [
    ["delivery.ts", HOOKS, `app.addHook("preClose", async () => { revocations.markClosed(); });
  app.decorate("closeRevocations", () => revocations.close());`],
    ["app.ts", "await readyPool.end();", "await (app as unknown as { closeRevocations: () => Promise<void> }).closeRevocations(); await readyPool.end();"]] },
  // Not a fault: the second proposal. The giving back begins in preClose and nobody waits for it there; onClose does.
  proposal2: hooks(`let givenBack: Promise<void> | undefined;
  app.addHook("preClose", async () => { givenBack = revocations.close(); givenBack.catch(() => undefined); });
  app.addHook("onClose", async () => { await givenBack; });`),
  noMark: hooks('app.addHook("onClose", async () => { await revocations.close(); });'),
  neverReleased: hooks('app.addHook("preClose", async () => { revocations.markClosed(); });'),
  noDestroyAtCut: app("for (const socket of upgraded) socket.destroy();", ""),
  setNeverEmptied: app('socket.once("close", () => upgraded.delete(socket));', ""),
  noTracking: app("upgraded.add(socket);", ""),
  noTimer: app("socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());", ""),
  limit20: app("UPGRADE_LIMIT_MS = 30_000", "UPGRADE_LIMIT_MS = 20_000"),
  optionOnly: app("options.upgradeLimitMs ?? UPGRADE_LIMIT_MS", "options.upgradeLimitMs ?? 5_000"),
  limitFromRequest: app("limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS)", "limitConnections(app, UPGRADE_LIMIT_MS)"),
};

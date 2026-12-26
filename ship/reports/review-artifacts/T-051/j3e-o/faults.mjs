// One fault at a time in the product lines of J3d and J3e.
const STOP = ["src/stop-shutdown.test.ts", "src/events-stop.test.ts"];
const UP = [process.env.UPGRADE ? "src/upgrade.test.ts" : "src/stop-shutdown.test.ts"];
const START = 'app.addHook("preClose", async () => { void closeRevocations(); });';
const WAIT = "await closeRevocations();\n";
const one = (file, from, to, tests = STOP) => ({ tests, edits: [[file, from, to]] });
export const FAULTS = {
  // J3e
  backToOnClose: { tests: STOP, edits: [["delivery.ts", START, 'app.addHook("onClose", async () => { await closeRevocations(); });'], ["app.ts", WAIT, "\n"]] },
  neverGivenBack: { tests: STOP, edits: [["delivery.ts", START, ""], ["app.ts", WAIT, "\n"]] },
  startLeftOut: one("delivery.ts", START, ""),
  waitLeftOut: one("app.ts", WAIT, "\n"),
  waitAfterPools: { tests: STOP, edits: [["app.ts", WAIT, "\n"],
    ["app.ts", "await Promise.all(distinctPools.map((partition) => partition.end()));\n", "await Promise.all(distinctPools.map((partition) => partition.end()));\n    await closeRevocations();\n"]] },
  preCloseWaits: one("delivery.ts", START, 'app.addHook("preClose", async () => { await closeRevocations(); });'),
  notOnce: one("delivery.ts", "(revocationsClosing ??= revocations.close())", "revocations.close()"),
  // the class the repair leans on
  closedNotMarked: one("auth/revocations.ts", "async close(): Promise<void> {\n    this.closed = true;", "async close(): Promise<void> {"),
  closeDoesNotWait: one("auth/revocations.ts", "await this.connecting?.catch(() => undefined);", ""),
  connectingErrorPasses: one("auth/revocations.ts", "await this.connecting?.catch(() => undefined);", "await this.connecting;"),
  clientNotReleased: one("auth/revocations.ts", "this.client?.release(true);", ""),
  // J3d
  noDestroyAtCut: one("app.ts", "for (const socket of upgraded) socket.destroy();", "", UP),
  noTracking: one("app.ts", "upgraded.add(socket);", "", UP),
  setNeverEmptied: one("app.ts", 'socket.once("close", () => upgraded.delete(socket));', "", UP),
  noTimer: one("app.ts", "socket.setTimeout?.(upgradeLimitMs, () => socket.destroy());", "", UP),
  limit20: one("app.ts", "UPGRADE_LIMIT_MS = 30_000", "UPGRADE_LIMIT_MS = 20_000", UP),
  defaultIs5s: one("app.ts", "options.upgradeLimitMs ?? UPGRADE_LIMIT_MS", "options.upgradeLimitMs ?? 5_000", UP),
  optionIgnored: one("app.ts", "limitConnections(app, options.upgradeLimitMs ?? UPGRADE_LIMIT_MS)", "limitConnections(app, UPGRADE_LIMIT_MS)", UP),
};

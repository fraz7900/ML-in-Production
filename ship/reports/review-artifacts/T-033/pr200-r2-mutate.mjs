// PR #200 round 2 (Opus): one jest process at a time, over a scratch copy. Usage: node mutate.mjs ID...
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "w/apps/mobile");
const src = join(here, "../../projects/yaarian/apps/mobile");
const AC = "src/session/authController.ts", CL = "src/api/client.ts", APP = "App.tsx", SS = "src/session/sessionStore.ts", CR = "src/calls/callRuntime.ts";
const cut = (f, a) => [f, a, ""];
const M = {
  // each fix taken back
  R201: [[AC, "      return true;\n    } finally {", "      return failure instanceof ApiError && failure.code === \"network\";\n    } finally {"]],
  R202: [[AC, "    if (draining !== null && unconfirmed.status", "    this.signOutUnconfirmed = false;\n    if (draining !== null && unconfirmed.status"]],
  R203: [[AC, "this.schedule(() => abort.abort(), RENEW_TIMEOUT_MS)", "this.schedule(() => undefined, RENEW_TIMEOUT_MS)"]],
  R204: [[AC, "this.maybeRenew(true)", "this.maybeRenew(false)"]],
  // new guarantees of the delta
  N1: [[APP, ".renewSession(signal)", ".renewSession()"]],
  N2: [[APP, ".deleteSession(signal)", ".deleteSession()"]],
  N3: [[AC, "      this.signOutUnconfirmed = false;\n      this.update({ state: { kind: \"signedIn\", session }, saveStatus", "      this.update({ state: { kind: \"signedIn\", session }, saveStatus"],
    [AC, "      this.signOutUnconfirmed = false;\n      this.update({ state: { kind: \"signedIn\", session }, notice", "      this.update({ state: { kind: \"signedIn\", session }, notice"],
    [AC, "      this.signOutUnconfirmed = false;\n      this.update({ state: { kind: \"signedOut\" }", "      this.update({ state: { kind: \"signedOut\" }"]],
  N4: [[CL, "      response: RenewSessionResponse,\n      ...(signal === undefined ? {} : { signal }),", "      response: RenewSessionResponse,"]],
  N5: [[AC, "RENEW_TIMEOUT_MS = 10_000", "RENEW_TIMEOUT_MS = 600_000"]],
  N6: [[AC, "void this.maybeRenew(false);", "void this.maybeRenew(true);"]],
  N7: [[AC, "if (failure instanceof ApiError && failure.status === 401) return false;\n      return true;", "return true;"]],
  // round-1 mutants behind the changed tests (limits, cooldown, single flight, wiring)
  L20a: [[AC, "RENEW_BELOW_MS = 20 * DAY_MS", "RENEW_BELOW_MS = 20 * DAY_MS + 1"]],
  L20b: [[AC, "RENEW_BELOW_MS = 20 * DAY_MS", "RENEW_BELOW_MS = 20 * DAY_MS - 1"]],
  L31a: [[AC, "RENEW_ABOVE_MS = 31 * DAY_MS", "RENEW_ABOVE_MS = 31 * DAY_MS + 1"]],
  L31b: [[AC, "RENEW_ABOVE_MS = 31 * DAY_MS", "RENEW_ABOVE_MS = 31 * DAY_MS - 1"]],
  M03: [[AC, "      if (this.saveGeneration !== generation || this.view.state.kind !== \"signedIn\" || this.view.state.session.sessionToken !== token) {\n        return;\n      }\n", "      if (this.view.state.kind !== \"signedIn\") return;\n"]],
  M02: [[SS, "      if (this.live?.sessionToken !== sessionToken) return false;\n      const updated", "      if (this.live === null) this.live = JSON.parse((await this.storage.getItem(SESSION_KEY)) ?? 'null');\n      if (this.live === null) return false;\n      const updated"]],
  M04: [[SS, "  updateExpiry(sessionToken: string, expiresAt: string): Promise<boolean> {\n    return this.queue.run(async () => {", "  updateExpiry(sessionToken: string, expiresAt: string): Promise<boolean> {\n    return (async () => {"],
    [SS, "      await this.storage.setItem(SESSION_KEY, JSON.stringify(updated));\n      return true;\n    });", "      await this.storage.setItem(SESSION_KEY, JSON.stringify(updated));\n      return true;\n    })();"]],
  M06: [[CR, "      close();\n      return pending.length === 0 ? Promise.resolve() : Promise.all(pending).then(() => undefined);", "      return Promise.all(pending).then(() => close());"]],
  M10: [[AC, "nowMs - this.lastRenewAttemptMs < RENEW_COOLDOWN_MS", "false"]],
  M11: [cut(AC, "    if (this.renewAttempt !== null) return;\n")],
  M13: [cut(AC, "nowMs - this.lastRenewAttemptMs >= 0 && ")],
  M14: [[AC, "await this.eraseStoredSession(null);", "await this.eraseStoredSession(this.ending);"]],
  M16: [cut(APP, "  useEffect(() => watchForeground(AppState, () => auth.onForeground()), [auth]);\n")],
  M17: [[APP, ", owner, { api: sessionApi });", ", owner); void sessionApi;"]],
  M19: [cut(SS, "      if (this.recordMayRemain) await this.pinOwnerlessRecord();\n      await this.storage.setItem(SESSION_KEY, JSON.stringify(updated));\n      return true;")],
  M20: [[AC, "this.store.updateExpiry(token, expiresAt).catch(() => undefined)", "this.store.updateExpiry(token, expiresAt).catch(() => this.sessionRejected(token))"]],
  M21: [[AC, "failure instanceof ApiError && failure.status === 401) {\n        await", "failure instanceof ApiError && (failure.status === 401 || failure.status >= 500)) {\n        await"]],
};
M.M19 = [[SS, "      this.live = updated;\n      if (this.recordMayRemain) await this.pinOwnerlessRecord();\n", "      this.live = updated;\n"]];

const OWN = ["sessionRenewSignOut", "pr200-findings", "pr200-proofs", "pr200-approot"];
const MINE = ["pr200-r2-opus", "pr200-r2-approot-signals"];
const jest = (names) => {
  const args = ["../../node_modules/jest/bin/jest.js", "--cacheDirectory", join(here, "cache"), "--runInBand", "--testTimeout=2000", ...names.map((n) => `__tests__/${n}.test.ts`)];
  const run = spawnSync("node", args, { cwd: app, encoding: "utf8", env: { ...process.env, TMPDIR: join(here, "cache") } });
  const out = `${run.stderr}${run.stdout}`;
  return { ran: /^Tests:.*/m.exec(out)?.[0] ?? out.slice(-400), failed: [...new Set([...out.matchAll(/^ {2}● (.*)/gm)].map((m) => m[1].slice(0, 100)))] };
};
for (const id of process.argv.slice(2)) {
  const texts = new Map();
  for (const [file, from, to] of M[id]) {
    const text = texts.get(file) ?? readFileSync(join(src, file), "utf8");
    if (text.split(from).length !== 2) throw new Error(`${id}: ${file} matched ${text.split(from).length - 1} times`);
    texts.set(file, text.replace(from, () => to));
  }
  for (const [file, text] of texts) writeFileSync(join(app, file), text);
  const own = jest(OWN);
  const mine = own.failed.length === 0 ? jest(MINE) : null;
  for (const file of texts.keys()) writeFileSync(join(app, file), readFileSync(join(src, file), "utf8"));
  console.log(`${id}: PR tests ${own.failed.length ? "KILL" : "SURVIVES"} [${own.ran}] ${JSON.stringify(own.failed.slice(0, 4))}${mine ? `\n   round-2 probes: ${JSON.stringify(mine.failed)}` : ""}`);
}

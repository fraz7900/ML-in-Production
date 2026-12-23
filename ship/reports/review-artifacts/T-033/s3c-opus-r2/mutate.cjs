/** Changes one rule at a time in the scratch copy (mut/), runs the committed tests there, and puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const COPY = path.join(__dirname, "mut");
const OWNER = "src/session/appOwner.ts";
const AUTH = "src/session/authController.ts";
const CLIENT = "src/api/client.ts";
const APP = "App.tsx";
const all = [
  ["none (control)", OWNER, "", ""],
  ["a later screen does not count as a return", OWNER, "if (shown) return auth.onForeground();", "if (shown) return;"],
  ["every screen loads", OWNER, "if (shown) return auth.onForeground();", ""],
  ["an owner for each call", OWNER, "owners.set(store, { connection, owner });", ""],
  ["http origin not compared", OWNER, "origins.http !== connection.origins.http || ", ""],
  ["ws origin not compared", OWNER, "origins.ws !== connection.origins.ws || ", ""],
  ["fetch not compared", OWNER, " || fetchImpl !== connection.fetchImpl", ""],
  ["a load that rejects is not caught", OWNER, "void auth.load().catch(() => undefined)", "void auth.load()"],
  ["renewal's own 401 goes to the general handler", OWNER, "{ onUnauthorized: () => undefined }).renewSession", "{}).renewSession"],
  ["sign-out's own 401 goes to the general handler", OWNER, "{ onUnauthorized: () => undefined }).deleteSession", "{}).deleteSession"],
  ["the scope's 401 is not told to the controller", OWNER, "new ScopeOwner(api, rejected)", "new ScopeOwner(api, () => undefined)"],
  ["425: any 401 confirms", AUTH, "if (isServerUnauthorized(failure)) return false;", "if (failure instanceof ApiError && failure.status === 401) return false;"],
  ["425: no 401 confirms", AUTH, "if (isServerUnauthorized(failure)) return false;", ""],
  ["425: the client calls every 401 'unauthorized'", CLIENT, "errorCodeFromBody(await readJson(response)) : \"invalid_response\"", "\"unauthorized\" : \"invalid_response\""],
  ["445: the open renewal is kept for the new session", AUTH, "    this.renewAttempt = null;\n    this.lastRenewAttempt = null;", "    this.lastRenewAttempt = null;"],
  ["445: the foreground listener stays", APP, "useEffect(() => watchForeground(AppState, () => auth.onForeground()), [auth]);", "useEffect(() => void watchForeground(AppState, () => auth.onForeground()), [auth]);"],
  ["422: the screen closes the scope as it goes", APP, "useEffect(() => screenShown(), [screenShown]);", "useEffect(() => { screenShown(); return () => scopes.current()?.close(); }, [screenShown]);"],
  ["no screenShown at all", APP, "useEffect(() => screenShown(), [screenShown]);", ""],
  ["'Try again' does nothing", APP, 'label="Try again" onPress={load}', 'label="Try again" onPress={() => undefined}'],
  ["444: busy stays after a registration", AUTH, "    } finally {\n      this.update({ busy: false });\n    }", "    }"],
];

const only = process.argv.slice(2).map(Number);
for (const [index, [name, file, from, to]] of all.entries()) {
  if (only.length > 0 && !only.includes(index)) continue;
  const target = path.join(COPY, file);
  const original = fs.readFileSync(target, "utf8");
  if (from !== "" && original.split(from).length !== 2) {
    console.log(`${index} ${name}: PATTERN NOT FOUND ONCE`);
    continue;
  }
  fs.writeFileSync(target, original.replace(from, () => to));
  const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "--testPathIgnorePatterns", "consentContract|twoPhoneRun|releaseBundle"], { cwd: COPY, encoding: "utf8" });
  fs.writeFileSync(target, original);
  const failed = [...new Set([...run.stderr.matchAll(/^FAIL .*?([\w.-]+\.test\.tsx?)/gm)].map((m) => m[1]))];
  const tests = /^Tests:.*$/m.exec(run.stderr)?.[0] ?? run.stderr.slice(0, 300);
  console.log(`${index} ${name}: ${failed.length === 0 ? "NOT NOTICED" : "noticed"} | ${tests} | ${failed.join(", ")}`);
}

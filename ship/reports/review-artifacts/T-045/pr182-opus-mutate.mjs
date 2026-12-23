// Applies one mutation at a time to the PR's sources, runs both test files, restores the source. Usage: node mutate.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const mobile = path.resolve(import.meta.dirname, "../../projects/yaarian/apps/mobile");
const B = "src/viewmodel/handleBook.ts";
const H = "src/hooks/useHandles.ts";
const S = "src/SignedInApp.tsx";
const OWNED = 'return scope.owned("handles", ({ api }) => new HandleBook((id) => api.getProfile(id)));';
const DEFINITE = '["not_found", "invalid_request"]';
const ELAPSED = "    return elapsed < 0 || elapsed >= HANDLE_RETRY_MS;";
const M = [
  ["close keeps handles", B, "    this.handles = {};\n    this.reads", "    this.reads"],
  ["close keeps reads (late answers land)", B, "    this.reads.clear();", "    "],
  ["request ignores closed", B, "      if (this.closed) return;\n", ""],
  ["close does not notify", B, "    this.notify(listeners); // a", "    // a"],
  ["finish does not close", B, "    this.close();\n    return Promise", "    return Promise"],
  ["book not owned by scope", B, OWNED, "return new HandleBook((id) => scope.api.getProfile(id));"],
  ["one global book", B, OWNED, "return ((globalThis as any).gb ??= new HandleBook((id) => scope.api.getProfile(id)));"],
  ["never retry", B, ELAPSED, "    return false;"],
  ["always retry", B, ELAPSED, "    return true;"],
  ["retry off by one", B, "elapsed >= HANDLE_RETRY_MS", "elapsed > HANDLE_RETRY_MS"],
  ["no clock-back rule", B, "elapsed < 0 || ", ""],
  ["not_found passes", B, DEFINITE, '["invalid_request"]'],
  ["invalid_request passes", B, DEFINITE, '["not_found"]'],
  ["bad_request final", B, DEFINITE, '["not_found", "invalid_request", "bad_request"]'],
  ["wait counted from send, not failure", B, "SETTLED : { since: this.now() }", "SETTLED : read"],
  ["older handle replaces newer answer", B, " || current === SETTLED) return", ") return"],
  ["superseded failure counts", B, "    if (this.reads.get(id) !== read) return;\n", ""],
  ["superseded handle dropped", B, "(profile) => this.remember(id, profile.handle)", "(profile) => { if (this.reads.get(id) === read) this.remember(id, profile.handle); }"],
  ["hook: no subscription", H, "book?.subscribe ?? NO_SUBSCRIPTION", "NO_SUBSCRIPTION"],
  ["hook: constant snapshot", H, "book?.getVersion ?? NO_VERSION", "NO_VERSION"],
  ["remember does not notify", B, "    this.notify([...this.listeners]);\n", ""],
  ["app does not pass scope", S, "onFriendsChanged={reloadFriends} scope={scope} />", "onFriendsChanged={reloadFriends} scope={undefined} />"],
];

const run = (args) => {
  const result = spawnSync("npx", ["jest", ...args], { cwd: mobile, encoding: "utf8" });
  return (result.stderr + result.stdout).match(/^Tests: .*$/m)?.[0].replace(/\s+/g, " ") ?? "NO RESULT";
};

for (const [name, file, from, to] of M) {
  const full = path.join(mobile, file);
  const original = readFileSync(full, "utf8");
  if (original.split(from).length !== 2) {
    console.log(`${name} | PATTERN NOT UNIQUE`);
    continue;
  }
  try {
    writeFileSync(full, original.replace(from, () => to));
    const author = run(["__tests__/handleBookSession.test.ts"]);
    const review = run(["-c", "../../../../data/pr182/jest.config.js"]);
    console.log(`${name} | author ${author} | review ${review}`);
  } finally {
    writeFileSync(full, original);
  }
}

// Plants one fault into a program that is started with tsx, while the file loads. The file on disk is not changed.
import { readFileSync, writeSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
export const FAULTS = {
  "invalid-host-passes": ["src/config.ts", "friendCallsWithoutLiveKit: calls === \"true\" &&", "friendCallsWithoutLiveKit: false && calls === \"true\" &&"],
  "invalid-host-with-calls-off": ["src/config.ts", "friendCallsWithoutLiveKit: calls === \"true\" &&", "friendCallsWithoutLiveKit:"],
  "index-does-not-ask": ["src/index.ts", "if (config.friendCallsWithoutLiveKit) throw", "if (false as boolean) throw"],
  "word-not-in-the-list": ["src/index.ts", " \"friend_calls_need_livekit\",", ""],
  "redis-word-gone": ["src/app.ts", "{ startupCode: \"redis_unreachable\" }", "{}"],
  "names-only": ["scripts/check-image.ts", "if (expected[name] === found[name]) return [];", "if (name in expected && name in found) return [];"],
  "extra-passes": ["scripts/check-image.ts", "if (expected[name] === found[name]) return [];", "if (expected[name] === found[name] || !(name in expected)) return [];"],
  "commit-is-the-checkout": ["scripts/check-image.ts", "if (commit === \"unknown\") {", "if (commit !== \"HEAD\") {"],
  "image-is-not-compared": ["scripts/check-image.ts", "assert.deepEqual(wrongMigrations(committedMigrations(label), applied), []", "assert.deepEqual([], []"],
};
const fault = FAULTS[process.env.CHILD_FAULT];
if (fault) registerHooks({ load(url, context, next) {
  const [target, from, to] = fault;
  if (!url.split("?")[0].endsWith(target)) return next(url, context);
  const text = readFileSync(new URL(url.split("?")[0]), "utf8");
  if (text.split(from).length !== 2) throw new Error(`does not fit ${target}`);
  writeSync(2, `APPLIED ${process.env.CHILD_FAULT} ${target}\n`); // past any replaced process.stderr
  return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(text.replace(from, () => to), { mode: "transform" }) };
} });

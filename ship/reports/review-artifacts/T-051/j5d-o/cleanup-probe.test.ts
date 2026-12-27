// Probe (Opus review j5d): the clean-up of phone-test-gaps.test.ts, word for word, after a case that fails half-way.
// Case "1 fails" is red on purpose; every other case must be green, plain and with native-env.cjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, it } from "node:test";

process.env.PROBE_DELETED = "old";
process.env.PROBE_CHANGED = "old";
const savedEnv = { ...process.env };
const realEnv = process.env;

afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
  Object.assign(process.env, savedEnv);
});

async function childEnv(): Promise<Record<string, string>> {
  const child = spawn(process.execPath, ["-e", "console.log(JSON.stringify(process.env))"], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout!.on("data", (chunk: Buffer) => { out += chunk.toString("utf8"); });
  await once(child, "close");
  return JSON.parse(out) as Record<string, string>;
}

it("1 fails half-way after adding, changing and deleting", () => {
  process.env.PROBE_ADDED = "new";
  process.env.PROBE_CHANGED = "new";
  delete process.env.PROBE_DELETED;
  throw new Error("on purpose");
});

it("2 process.env is the same object with the old content", () => {
  assert.equal(process.env, realEnv);
  assert.deepEqual({ ...process.env }, savedEnv);
});

it("3 a child without env sees the old content", async () => {
  const seen = await childEnv();
  assert.deepEqual([seen.PROBE_ADDED, seen.PROBE_CHANGED, seen.PROBE_DELETED], [undefined, "old", "old"]);
});

it("4 a child without env sees what a later case sets", async () => {
  process.env.PROBE_CHANGED = "later";
  assert.equal((await childEnv()).PROBE_CHANGED, "later");
});

/** F-T-039-1621: a log that was never read, or only at first, must not look like a phone that wrote nothing. RED today. */
import assert from "node:assert/strict";
import { it } from "node:test";

import { recordCall, type RecordDeps } from "../../projects/yaarian/scripts/phone-recorder.js";

type Reader = "works" | "fails at once" | "ends after 1 s and never comes back";

/** Records one phone for `ms`; the phone writes one valid line at the start. Returns what the reviewers and the person get. */
async function run(reader: Reader, ms = 4_500) {
  const stop = new AbortController();
  const said: string[] = [];
  let text = "";
  let follows = 0;
  const line = { v: 1, n: 1, t: 1, k: "phase", p: "ready", c: null, why: null };
  const deps: RecordDeps = {
    now: () => performance.now(), wallMs: () => Date.now(), commit: () => "x", dir: "/x",
    write: (_path, whole) => { text = whole; },
    sleep: (wait, signal) => new Promise((done) => {
      if (signal.aborted) return done();
      const timer = setTimeout(done, wait);
      signal.addEventListener("abort", () => { clearTimeout(timer); done(); }, { once: true });
    }),
    follow: (_adb, _args, onLine) => {
      follows += 1;
      if (reader === "fails at once" || (reader !== "works" && follows > 1)) return { done: Promise.resolve(), stop: () => {} };
      onLine(`   ${(Date.now() / 1000).toFixed(6)} 10234  1  2 I ReactNativeJS: YHARNESS1 ${JSON.stringify(line)}`);
      let end = () => {};
      const done = new Promise<void>((resolve) => { end = resolve; });
      if (reader !== "works") setTimeout(end, 1_000);
      return { done, stop: end };
    },
    openDatabase: async () => { throw new Error("none"); },
  };
  const ok = (stdout: string) => ({ ok: true, stdout, stderr: "", code: 0 });
  setTimeout(() => stop.abort(), ms);
  await recordCall({
    proof: "b", adb: "adb", backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal, launched: new Map(),
    phones: [{ index: 1, serial: "S", androidVersion: "14", apiLevel: "34", abi: "x" }], say: (words) => said.push(words),
    execAdb: async (_adb, args) => args.includes("date") ? ok(`${(Date.now() / 1000).toFixed(6)}\n`)
      : args.includes("pm") ? ok("package:com.anonymous.yaarian uid:10234\n") : ok(""),
  }, deps);
  const { log, lines } = JSON.parse(text).phones[0];
  return { log, lines: lines.length, follows, said: said.filter((words) => /log/i.test(words)) };
}

it("a log that could never be read is not called read", async () => {
  const got = await run("fails at once");
  console.log(got);
  assert.notEqual(got.log.read, "read");
});

it("a log that was read for 1 s only does not look like one that was read to the end", async () => {
  const [short, whole] = await Promise.all([run("ends after 1 s and never comes back"), run("works")]);
  console.log(short, whole);
  assert.notDeepEqual(short.log, whole.log);
});

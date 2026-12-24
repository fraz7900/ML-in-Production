/**
 * An undisturbed run in real time (the computer's real clocks and timers), on a computer whose event loop is blocked again
 * and again for up to 1.6 s: is it ever said not to count, and are the times of the lines right?
 */
import { setTimeout as delay } from "node:timers/promises";

import { defaultRecordDeps } from "../../projects/yaarian/scripts/phone-record-io.ts";
import { recordCall } from "../../projects/yaarian/scripts/phone-recorder.ts";

const RUN_MS = 32_000;
const real = defaultRecordDeps("/unused");
const wrote: string[] = [];
const said: string[] = [];
const began = real.now();
const offset = Date.now() - began;
const truths = new Map<number, number>();
const wait = (ms: number) => new Promise<void>((go) => setTimeout(go, ms));
const stop = new AbortController();
const blocks: number[] = [];
const block = (ms: number) => { const until = performance.now() + ms; while (performance.now() < until); blocks.push(ms); };

const execAdb = async (_adb: string, args: string[]) => {
  const words = args.slice(2).join(" ");
  await wait(10 + Math.random() * 60);
  let stdout = "device\n";
  if (words.includes("date")) stdout = `${((real.now() + offset + 5_000) / 1000).toFixed(9)}\n`;
  if (words.includes("pm list")) stdout = "package:com.anonymous.yaarian uid:10234\n";
  await wait(10 + Math.random() * 60);
  return { ok: true, stdout, stderr: "", code: 0 };
};
const deps = {
  ...real, write: (_p: string, text: string) => void wrote.push(text), commit: () => "abc",
  follow: (_adb: string, args: string[], onLine: (line: string) => void) => {
    const end = new AbortController();
    const done = (async () => {
      for (let n = 1; !end.signal.aborted; n++) {
        const at = real.now();
        if (args[1] === "0") truths.set(n, at);
        const line = `${((at + offset + 5_000) / 1000).toFixed(6)} 10234 1 2 I ReactNativeJS: YHARNESS1 {"v":1,"n":${n},"t":${Math.floor(at - began + 1_000)},"k":"tap","c":1,"b":"hear"}`;
        await wait(5);
        onLine(line);
        await delay(400, undefined, { signal: end.signal }).catch(() => {});
      }
    })();
    return { done, stop: () => end.abort() };
  },
};
const start = real.now();
const done = recordCall({
  proof: "b", adb: "adb", execAdb, backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal, launched: new Map(), say: (line) => void said.push(line),
  phones: [0, 1].map((i) => ({ index: (i + 1) as 1 | 2, serial: String(i), androidVersion: "14", apiLevel: "34", abi: "x" })),
}, deps);
while (real.now() - start < RUN_MS) { await wait(200 + Math.random() * 1_200); block(200 + Math.random() * 1_400); }
stop.abort();
await done;
const file = JSON.parse(wrote.at(-1)!);
let [timed, wrong] = [0, 0];
for (const { at, line } of file.phones[0].lines) {
  if (!at) continue;
  timed += 1;
  // The record's zero is `start`, within the few ms that the call took.
  const truth = truths.get(line.n)! - start;
  wrong = Math.max(wrong, at.from * 1000 - truth - 5, truth - at.to * 1000 - 5);
}
console.log({ blocked: blocks.length, longest: Math.round(Math.max(...blocks)), disturbed: file.disturbed ?? "no", timed, wrongByMs: Math.round(wrong), lasted: file.lasted, said: said.filter((line) => /count/.test(line)) });

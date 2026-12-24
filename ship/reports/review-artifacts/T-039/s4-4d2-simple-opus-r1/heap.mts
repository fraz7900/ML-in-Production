/**
 * Is the text of a rejected line still in the program's memory after the line was dropped? (F-T-039-1609)
 * The lines come from a real child process through the recorder's own followAdb. Argument:
 * rejected | foreign (a line of another app beside a good one) | control (rejected, then `seen` is emptied) |
 * number (as "rejected", with the stamp kept as a number: a repair tried beside the code).
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import v8 from "node:v8";

import { followAdb } from "../../projects/yaarian/scripts/phone-record-io.ts";
import { newTrack, takeLogLine } from "../../projects/yaarian/scripts/phone-record.ts";

const kind = process.argv[2] ?? "rejected";
const dir = fileURLToPath(new URL("./heap/", import.meta.url));
mkdirSync(dir, { recursive: true });
const adb = `${dir}adb-${kind}`;
// The name is put together only inside the child process, so that this program knows it from the log alone.
const good = 'echo \'1766500000.323456 10234  1234  1250 I ReactNativeJS: YHARNESS1 {"v":1,"n":1,"t":5,"k":"tap","c":1,"b":"hear"}\'';
const bad = kind === "foreign"
  ? 'echo "1766500000.223456 10999  1234  1250 I ReactNativeJS: call from $name"'
  : 'echo "1766500000.123456 10234  1234  1250 I ReactNativeJS: YHARNESS1 {\\"name\\":\\"$name\\"}"';
writeFileSync(adb, `#!/bin/sh\nname="Zebra""fink""Quastel"\n( ${bad}\n${kind === "foreign" ? good : ":"} ) | cat\n`);
chmodSync(adb, 0o700);

const track = { ...newTrack({ index: 1, apiLevel: "34", androidVersion: "14", serial: "x", abi: "x" }), uid: 10_234 };
await followAdb(adb, [], (line) => void takeLogLine(track, line, 200)).done;
assert.deepEqual([track.invalid, track.lines.length], kind === "foreign" ? [0, 1] : [1, 0]);
if (kind === "control") track.seen.clear();
if (kind === "number") { const numbers = [...track.seen].map(Number); track.seen.clear(); (track as unknown as { kept: number[] }).kept = numbers; }
/(b)/.exec("abc");
(globalThis as { gc?: () => void }).gc?.();
let text = "";
for await (const piece of v8.getHeapSnapshot()) text += piece;
const found = (JSON.parse(text).strings as string[]).filter((s) => s.includes(["Zebra", "finkQuastel"].join("")));
console.log(kind, "| kept on purpose:", [...track.seen], "| in the heap after gc:", found);

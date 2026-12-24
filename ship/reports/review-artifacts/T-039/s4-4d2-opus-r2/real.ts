/** Runs the recorder with its REAL process handling and disk against fake-adb.py. usage: real.ts <mode> <ms> [ctrlC-again] */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createDefaultDeps } from "../../projects/yaarian/scripts/phone-call-test-deps.js";
import { recordCall } from "../../projects/yaarian/scripts/phone-recorder.js";
import { defaultRecordDeps } from "../../projects/yaarian/scripts/phone-record-io.js";
import { sanitizeText } from "../../projects/yaarian/scripts/phone-test-filter.js";

const here = import.meta.dirname;
const [mode = "good", ms = "6000"] = process.argv.slice(2);
const work = join(here, "out", `${mode}-${process.pid}`);
mkdirSync(work, { recursive: true });
const adb = join(here, "fake-adb.py");
chmodSync(adb, 0o700);
const log = join(work, "adb.log");
writeFileSync(log, "");
process.env.FAKE_LOG = log;
process.env.FAKE_MODE = mode;

const { execAdb } = createDefaultDeps({ notePath: join(work, "note.json"), expectedApkSha256: "", adbCallTimeoutMs: 60_000 });
const stop = new AbortController();
let file = "";
const deps = defaultRecordDeps();
const began = performance.now();
setTimeout(() => { console.log(`[${Math.round(performance.now() - began)}] Ctrl-C`); stop.abort(); }, Number(ms));
await recordCall({
  proof: "b", adb, execAdb, backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal, database: undefined,
  launched: new Map([["ONE", performance.now()], ["TWO", performance.now()]]),
  phones: [{ index: 1, serial: "ONE", androidVersion: "14", apiLevel: "34", abi: "x" }, { index: 2, serial: "TWO", androidVersion: "14", apiLevel: "34", abi: "x" }],
  say: (line) => console.log(`[${Math.round(performance.now() - began)}] ${sanitizeText(line, ["ONE", "TWO"])}${sanitizeText(line, ["ONE", "TWO"]) === line ? "" : "   <- CHANGED BY THE FILTER"}`),
}, { ...deps, dir: work, write: (path, text) => { file = path; deps.write(path, text); } });
console.log(`[${Math.round(performance.now() - began)}] returned`);

const record = JSON.parse(readFileSync(file, "utf8"));
for (const phone of record.phones) {
  console.log(`phone ${phone.phone}: log=${JSON.stringify(phone.log)} lines=${phone.lines.length} lastLine=${phone.lines.at(-1)?.at?.to} dumps=${phone.dumps.length} clockSamples=${phone.clock.samples.length} at ${phone.clock.samples.map((s: { at: number }) => s.at).join(",")}`);
}
console.log("end:", record.end, "keys of a phone:", Object.keys(record.phones[0]).join(","));
const pids = [...new Set(readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => Number(line.split(" ")[1])))];
const alive = pids.filter((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });
console.log(`adb processes begun ${pids.length}, still alive after return: ${alive.length}`);

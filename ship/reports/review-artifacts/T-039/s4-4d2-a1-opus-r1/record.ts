/** Probe 2: what the record says, what it cannot say, what gets into it, and its file. */
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { clockSample } from "../../projects/yaarian/scripts/phone-record-time.js";
import { newTrack, recordText, takeDump, takeLogLine, takeServerRead, writeRecord, type Server, type Track } from "../../projects/yaarian/scripts/phone-record.js";

const EPOCH = 1_766_500_000_000;
const info = { index: 1 as const, serial: "SERIAL-ONE", androidVersion: "14", apiLevel: "34", abi: "arm64-v8a" };
const ON = { recording: "yes" as const, mode: "communication" as const, speakerOff: "yes" as const };
const server = (): Server => ({ reason: "not read yet", lastRead: null, changes: [] });
const text = (tracks: Track[], s = server(), startWall = EPOCH) => recordText({ startWall, start: 0, commit: "abc", proof: "b", tracks, server: s }, "ended by hand");
const logLine = (at: number, message: string, user = "10234") => `  ${((EPOCH + at) / 1000).toFixed(6)} ${user}  1234  1250 I ReactNativeJS: ${message}`;
const reading = (n: number, t: number) => `YHARNESS1 ${JSON.stringify({ v: 1, n, t, k: "reading", c: 1, s: Math.floor(t / 1000), up: null, down: null, bytesUp: n, bytesDown: n, energy: n, mic: true })}`;

// A. The log reader is dead from second 120 (dumps go on), or the app is silent from second 120.
const world = (appWritesUntil: number, readerLivesUntil: number) => {
  const track: Track = { ...newTrack(info), uid: 10_234 };
  for (let c = 0; c < 300_000; c += 10_000) track.samples.push(clockSample(((EPOCH + c + 10) / 1000).toFixed(9), c, c + 20)!);
  for (let c = 0, n = 1; c < 300_000; c += 5_000, n++) if (c < appWritesUntil && c < readerLivesUntil) takeLogLine(track, logLine(c, reading(n, c)));
  for (let c = 0; c < 300_000; c += 1_000) takeDump(track, { from: c, to: c + 500 }, ON);
  return text([track]);
};
const silentApp = world(120_000, Infinity);
const deadReader = world(Infinity, 120_000);
console.log("A. app silent and log reader dead give the same record:", silentApp === deadReader, "| log:", JSON.stringify(JSON.parse(deadReader).phones[0].log));

// B. Not one line was ever read.
const none: Track = { ...newTrack(info), uid: 10_234 };
none.samples.push(clockSample(((EPOCH + 10) / 1000).toFixed(9), 0, 20)!);
console.log("B. no line ever came:", JSON.stringify(JSON.parse(text([none])).phones[0].log));

// C. A line cut by a cable, then read again whole.
const cut: Track = { ...newTrack(info), uid: 10_234 };
takeLogLine(cut, logLine(1_000, reading(1, 5)).slice(0, -20));
takeLogLine(cut, logLine(1_000, reading(1, 5)));
console.log("C. cut line, then whole:", "lines", cut.lines.length, "invalid", cut.invalid);

// D. The computer's wall clock is set forward 10 s (time service, or after a sleep) while the record runs.
const s = server();
takeServerRead(s, { from: 100_000, to: 100_010 }, [], 0);
takeServerRead(s, { from: 102_000, to: 102_010 }, [{ state: "ringing", created_at: new Date(EPOCH + 101_000 + 10_000), accepted_at: null }], 0);
const change = JSON.parse(text([], s));
console.log("D. label:", change.times, "| seen in", JSON.stringify(change.server.changes[1].at), "created", change.server.changes[1].calls[0].created);

// E. Foreign text, in every place it can come from.
const dirty: Track = { ...newTrack({ ...info, androidVersion: "14 Alice's phone", apiLevel: "34 +49151" }), uid: 10_234 };
for (const [message, user] of [
  ["Alice Example +49 151 2345678", "10234"], [`${reading(1, 5)} Alice`, "10234"],
  [reading(2, 6).replace('"v":1', '"v":1,"who":"Alice"'), "10234"], [reading(3, 7).replace('"v":1', '"v":1,"v":1'), "10234"],
  [reading(4, 8), "10777"], ["YHARNESS1 token=eyJhbGciOi.Alice", "10234"], [reading(5, 9).replace('"mic":true', '"mic":"192.168.1.7"'), "10234"],
] as const) takeLogLine(dirty, logLine(10, message, user));
takeLogLine(dirty, "/home/alice/YHARNESS1 SERIAL-ONE");
const out = text([dirty]);
console.log("E. foreign text in the record:", /Alice|alice|151|token|eyJ|192\.168|SERIAL|10234|home/.test(out), "| kept lines", dirty.lines.length, "invalid", dirty.invalid);

// F. The file.
const dir = join(dirname(fileURLToPath(import.meta.url)), `files-${process.pid}`);
const path = join(dir, "runs", "a.json");
writeRecord(path, "{\"end\":\"not finished\"}");
writeFileSync(`${path}.part`, "half", { mode: 0o644 });
chmodSync(`${path}.part`, 0o644);
writeRecord(path, "{\"end\":2}");
console.log("F. a readable .part was left behind; mode of the record after the next write:", (statSync(path).mode & 0o777).toString(8), readFileSync(path, "utf8"));
const open = join(dir, "open");
mkdirSync(open, { mode: 0o755 });
writeRecord(join(open, "b.json"), "{}");
console.log("   folder that was already there:", (statSync(open).mode & 0o777).toString(8), "file:", (statSync(join(open, "b.json")).mode & 0o777).toString(8));
chmodSync(open, 0o500);
let code = "none";
try { writeRecord(join(open, "b.json"), "{\"a\":1}"); } catch (error) { code = (error as NodeJS.ErrnoException).code ?? "?"; }
chmodSync(open, 0o700);
console.log("   write refused:", code, "| old file still whole:", readFileSync(join(open, "b.json"), "utf8"), "| .part left:", existsSync(join(open, "b.json.part")));

// G. Size of a long run and the time to make its text.
const big: Track = { ...newTrack(info), uid: 10_234 };
for (let c = 0; c < 1_200_000; c += 10_000) big.samples.push(clockSample(((EPOCH + c + 10) / 1000).toFixed(9), c, c + 20)!);
for (let c = 0, n = 1; c < 1_200_000; c += 5_000, n++) takeLogLine(big, logLine(c, reading(n, c)));
for (let c = 0; c < 1_200_000; c += 400) takeDump(big, { from: c, to: c + 200 }, ON);
const began = performance.now();
const size = text([big, big]).length;
console.log("G. 20 minutes, two phones:", size, "characters,", Math.round(performance.now() - began), "ms");

// Review scratch, round 2: the breakages that nobody noticed in round 1 (F-T-039-1125, 1064) and one for 1086, against today's code.
// Usage: node mutate-r1.cjs <copy name> <0|1>  (after mutate.cjs, which writes the jest configuration of each copy)
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const copy = path.join(__dirname, process.argv[2]);
const half = Number(process.argv[3]);
const config = path.join(__dirname, `${process.argv[2]}.jest.json`);
const jest = path.resolve(__dirname, "../../projects/yaarian/node_modules/.bin/jest");
const HC = "dev/HarnessCall.tsx", CH = "dev/CallHarness.tsx", PA = "dev/pairing.ts", HN = "dev/harnessNative.ts";
const all = [
  ["1125 the Call button does nothing", HC, "            panel.call();\n", ""],
  ["1125 no Call button at all", HC, "{view.canCall ? (", "{false ? ("],
  ["1125 no clock and no hear button", HC, "{view.seconds === null ? null : (", "{true ? null : ("],
  ["1125 no box for a failed block", HC, "{outbox === null ? null : <SafetyNotices", "{true ? null : <SafetyNotices"],
  ["1125 a refusal without its sentence", HC, "refused ? REFUSED_TEXT : ", ""],
  ["1125 the unavailable Android parts", HN, "const native = createAndroidDevNative({", "const native = (require(\"../src/calls/nativeBridges\") as typeof import(\"../src/calls/nativeBridges\")).createUnavailableNative({"],
  ["1125 LiveKit not loaded before the call", HN, '  require("@livekit/react-native");\n', ""],
  ["1125 the friendship never reaches the call part", CH, "friendship={result?.ok === true ? result.friendship : null}", "friendship={null}"],
  ["1064 pairing never starts", CH, "void pairPhones({", "void (async (_: unknown) => new Promise<PairingResult>(() => undefined))({"],
  ["1064 ten times as often", PA, "const POLL_MS = 3_000;", "const POLL_MS = 300;"],
  ["1064 a message in every round", PA, "if (!sent) await", "await"],
  ["1064 the search without its filter", PA, "api.discover(filter)", "api.discover({ interests: [], languages: [] } as never)"],
  ["1086 the screen accepts by itself", HC, "  useEffect(() => (runtime === null ? undefined : endWhenGone(runtime)), [runtime]);", "  useEffect(() => runtime?.controller.subscribe((s) => void (s.phase === \"incomingRinging\" && queueMicrotask(() => runtime.controller[\"accept\"](s.gen, s.callId)))), [runtime]);\n  useEffect(() => (runtime === null ? undefined : endWhenGone(runtime)), [runtime]);"],
];
for (const [index, [name, file, from, to]] of all.entries()) {
  if (index % 2 !== half) continue;
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(target, original.replace(from, () => to));
  const run = spawnSync(jest, ["--config", config, "--forceExit", "-t", "^(?!.*a release holds nothing)", "t039-s4"], { cwd: copy, encoding: "utf8", timeout: 40_000 });
  writeFileSync(target, original);
  const failed = [...`${run.stdout}${run.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]);
  console.log(`${run.status === null ? "NO RESULT (time limit)" : run.status === 0 ? "GREEN (not noticed)" : "red"}  ${name}${failed.length ? `  <- ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 130)}` : ""}`);
}

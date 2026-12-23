// Review scratch, round 2: breaks one line at a time in a COPY of the mobile app and says whether the slices' own tests notice.
// Usage: node mutate.cjs <copy name> <0|1>  (two halves side by side, each with its own copy, one jest worker each)
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const copy = path.join(__dirname, process.argv[2]);
const half = Number(process.argv[3]);
const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const modules = path.resolve(__dirname, "../../projects/yaarian/node_modules");
const config = path.join(__dirname, `${process.argv[2]}.jest.json`);
writeFileSync(config, JSON.stringify({
  preset: "jest-expo", rootDir: copy, maxWorkers: 1,
  modulePaths: [path.join(app, "node_modules"), modules],
  cacheDirectory: path.join(__dirname, `${process.argv[2]}-cache`),
}));

const CP = "dev/callPanel.ts", HC = "dev/HarnessCall.tsx", CH = "dev/CallHarness.tsx", PA = "dev/pairing.ts", HR = "dev/harnessReport.ts", HS = "dev/harnessStats.ts";
const all = [
  ["control: nothing changed", CP, "/**", "/**"],
  ["1141 an older answer counts", CP, "    if (mine <= known) return;\n", ""],
  ["1141 the old yes is kept when a call ends", CP, "      consent = null;\n", ""],
  ["1121 no Call after a ring that ran out", CP, ' || (call.phase === "ended" && !call.overlay)', ""],
  ["1122 the clock runs without the other person", CP, "call.connected && call.peerAbsence === null", "call.connected"],
  ["1144 a read that hangs is waited for", CP, "await inTime(api.getCallConsent(friendship.id))", "await api.getCallConsent(friendship.id)"],
  ["1143 a screen that is gone ends nothing", HC, "(runtime === null ? undefined : endWhenGone(runtime))", "undefined"],
  ["2b the report never watches the calls", HC, "(runtime === null ? undefined : report.watch(runtime.controller, () => readSample(native.probed?.() ?? { room: null, track: null })))", "undefined"],
  ["1081 any backend is taken", CH, "if (!loaded.ok || loaded.http === DEV_BACKEND_ORIGIN) return loaded;", "if (loaded.ok || !loaded.ok) return loaded;"],
  ["2b a failed Start writes no line", CH, "    if (error === null) return;\n", "    if (error !== undefined) return;\n"],
  ["1084 no check after a wait", PA, "        const answer = await call.apply(target, args);\n        check();\n", "        const answer = await call.apply(target, args);\n"],
  ["1062 a late answer of an old round counts", PA, "if (mine !== round) throw", "if (false) throw"],
  ["2d it stops at the first refusal", PA, "if (refusals === 2)", "if (refusals === 1)"],
  ["2b no line for the Block tap", HR, '      tap("block");\n', ""],
  ["2b no line for blocked", HR, 'if (result === "ok") phase("blocked");', ""],
  ["2b the energy is read from a field that does not exist", HS, '"totalAudioEnergy"', '"audioEnergyTotal"'],
  ["2b receiving is read from the sending connection", HS, "subscriber === undefined ? sending : await entries(subscriber)", "sending"],
  ["2b the port of the reading is wrong", HS, "port: selected.remotePort", "port: 1"],
];

for (const [index, [name, file, from, to]] of all.entries()) {
  if (index !== 0 && index % 2 !== half) continue; // the control runs in both halves
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(target, original.replace(from, () => to));
  const run = spawnSync(path.join(modules, ".bin/jest"), ["--config", config, "--forceExit", "-t", "^(?!.*a release holds nothing)", "t039-s4"], { cwd: copy, encoding: "utf8", timeout: 40_000 });
  writeFileSync(target, original);
  if (index === 0 && run.status !== 0) {
    console.log(`STOP: the unchanged copy is red, nothing below would mean anything\n${run.stdout}${run.stderr}`.slice(0, 3_000));
    process.exit(1);
  }
  const failed = [...`${run.stdout}${run.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]);
  const result = run.status === null ? "NO RESULT (time limit)" : run.status === 0 ? "GREEN (not noticed)" : "red";
  console.log(`${result}  ${name}${failed.length ? `  <- ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 150)}` : ""}`);
}

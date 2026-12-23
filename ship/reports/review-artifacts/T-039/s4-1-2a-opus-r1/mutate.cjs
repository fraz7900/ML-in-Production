// Review scratch: breaks one line at a time in a COPY of the mobile app and says whether the slices' own tests notice.
// Usage: node mutate.cjs <copy name> <0|1>  (two halves run side by side, one jest worker each)
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const copy = path.join(__dirname, process.argv[2]);
const half = Number(process.argv[3]);
const modules = path.resolve(__dirname, "../../projects/yaarian/node_modules");
const config = path.join(__dirname, `${process.argv[2]}.jest.json`);
writeFileSync(config, JSON.stringify({
  preset: "jest-expo", rootDir: copy, maxWorkers: 1,
  modulePaths: [path.resolve(__dirname, "../../projects/yaarian/apps/mobile/node_modules"), modules],
  cacheDirectory: path.join(__dirname, `${process.argv[2]}-cache`),
}));

const HC = "dev/HarnessCall.tsx", CP = "dev/callPanel.ts", CH = "dev/CallHarness.tsx", PA = "dev/pairing.ts", HN = "dev/harnessNative.ts";
const all = [
  ["control: nothing changed", CP, "/**", "/**"],
  ["B Call offered during a call", CP, 'call.phase === "idle" && handler() !== undefined', "handler() !== undefined"],
  ["B Call offered without the server's word", CP, "canCall: call.phase === \"idle\" && handler() !== undefined", "canCall: call.phase === \"idle\" && friendship !== null"],
  ["B a refusal by consent is not shown", CP, "refused = !consent.mutual;", "refused = false;"],
  ["B the clock of the first call goes on in the second", CP, "connected?.gen !== call.gen", "connected === null"],
  ["B consent read once only", CP, "const poll = setInterval(() => void readConsent(), pollMs);", "const poll = setInterval(() => undefined, pollMs);"],
  ["B capture not passed", HC, "captureEnabled: true }", "}"],
  ["B accepting not passed", HC, "acceptEnabled: true, ", ""],
  ["B no refresh when the socket opens", HC, "refreshOnSocketStatus(runtime, status);", ""],
  ["B the Call button does nothing", HC, "onPress={panel.call}", "onPress={() => undefined}"],
  ["B no Call button at all", HC, "{view.canCall ? <Button", "{false ? <Button"],
  ["B no hear button and no clock", HC, "{view.seconds === null ? null : (", "{true ? null : ("],
  ["B no box for a failed block", HC, "{outbox === null ? null : <SafetyNotices", "{true ? null : <SafetyNotices"],
  ["B Android parts replaced by the unavailable ones", HN, "return createAndroidDevNative({", "return require(\"../src/calls/nativeBridges\").createUnavailableNative({"],
  ["B LiveKit not loaded before the call", HN, '  require("@livekit/react-native");\n', ""],
  ["AB the call part is never shown", CH, "{scope === undefined ? null : (", "{true ? null : ("],
  ["AB the friendship never reaches the call part", CH, "friendship={result?.ok === true ? result.friendship : null}", "friendship={null}"],
  ["A pairing never starts", CH, "void pairPhones({", "void (async (_: unknown) => new Promise<PairingResult>(() => undefined))({"],
  ["A both phones ask", PA, "else if (me < peer && ", "else if ("],
  ["A any of several others is taken", PA, "if (items.length > 1) throw new Stopped(\"ambiguous\");", ""],
  ["A a message in every round", PA, "if (!sent) await", "await"],
  ["A an answer that never comes is waited for", PA, "await within(read(), end - Date.now())", "await read()"],
  ["A the search asks ten times as often", PA, "const POLL_MS = 3_000;", "const POLL_MS = 300;"],
  ["A the microphone is not asked for", PA, "if ((await options.requestMicrophone()) !== \"granted\") throw new Stopped(\"microphone_denied\");", ""],
  ["A a sign-in that ended goes on", PA, "if (error instanceof ApiError && error.code === \"unauthorized\") throw new Stopped(\"signed_out\");", ""],
  ["A the filter is dropped from the search", PA, "api.discover(filter)", "api.discover({ interests: [], languages: [] } as never)"],
];

for (const [index, [name, file, from, to]] of all.entries()) {
  if (index !== 0 && index % 2 !== half) continue; // the control runs in both halves
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(target, original.replace(from, () => to));
  const run = spawnSync(path.join(modules, ".bin/jest"), ["--config", config, "-t", "^(?!.*a release holds nothing)", "t039-s4"], { cwd: copy, encoding: "utf8", timeout: 60_000 });
  writeFileSync(target, original);
  if (index === 0 && run.status !== 0) {
    console.log(`STOP: the unchanged copy is red, nothing below would mean anything\n${run.stdout}${run.stderr}`.slice(0, 3_000));
    process.exit(1);
  }
  const failed = [...`${run.stdout}${run.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]);
  console.log(`${run.status === 0 ? "GREEN (not noticed)" : "red"}  ${name}${failed.length ? `  <- ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 150)}` : ""}`);
}

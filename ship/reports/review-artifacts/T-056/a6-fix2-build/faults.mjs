// Run from services/backend: node faults.mjs <fault>... . One fault, one run, log fault-<fault>.log. Faults change the
// code while it loads; no file is touched.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const R = "src/files/receive.ts", T = "src/files/receive.test.ts", H = "src/files/test-receive.ts";
const SPY = 'const tries = vi.spyOn(RateLimiter.prototype, "check");';
const BROKEN_TEST = [
  ["const me = await person(), to = upload(port, me);\n    await held.reached;",
    'const me = await person(), to = upload(port, me);\n    await held.reached;\n    if (late) throw new Error("planted failure in the middle");'],
  [SPY, `expect(vi.isMockFunction(RateLimiter.prototype.check), "a spy left behind").toBe(false);\n    ${SPY}`],
];
const OTHER_TRY = ["await pause(200); // nothing outside shows that the stage has settled", `await pause(200);
    await RateLimiter.prototype.check.call({ redis: { eval: async () => 1 }, prefix: "x" } as never, "uploads", "other");`];
const PERSON = "const who = await person();\n    const to = upload(port, who);\n    await held.reached;";

const SIGN_IN = [["await still(admit(reply, () => requestSession(preAuth, request)));",
  "await admit(reply, () => requestSession(preAuth, request));"]];
const LOOK_AT_PHONE = [" || request.raw.socket.destroyed", ""];
const SUM = 'one<{ stored: number }>(pool, "SELECT coalesce(sum(size), 0)::float8 AS stored FROM files")';
const LATE = { only: "goes no further when its time is over after" };
const SLOW_SIGN_IN = [["requestSession(preAuth, request)));",
  "new Promise((done) => setTimeout(done, 350)).then(() => requestSession(preAuth, request))));"]];
const TIMED = "asks nothing further once its time is over|counts its time from the stage";

const FAULTS = {
  "620-no-look-after-sign-in": { ...LATE, files: { [R]: SIGN_IN } },
  "620-no-look-after-profile": { ...LATE, files: { [R]: [[`const account = await still(
      one<{ profile_set: boolean }>(pool, "SELECT profile_set FROM accounts WHERE id = $1", [owner]));`,
    'const account = await one<{ profile_set: boolean }>(pool, "SELECT profile_set FROM accounts WHERE id = $1", [owner]);']] } },
  "620-no-look-after-tries": { ...LATE, files: { [R]: [[
    'await still(rate.check("uploads", owner));', 'await rate.check("uploads", owner);']] } },
  "620-no-look-after-key": { ...LATE, files: { [R]: [
    ["const known = await still(one(", "const known = await (one("]] } },
  "620-no-look-after-sum": { ...LATE, files: { [R]: [["total = await still(hint.value);", "total = await hint.value;"]] } },
  "621-each-asks-its-own": { only: "asks an old sum anew once", files: { [R]: [[
    "} while (performance.now() - hint.at >= times.sumMs);",
    `} while (false);\n    if (performance.now() - hint.at >= times.sumMs) total = (await still(${SUM}))!.stored;`]] } },
  "622-looks-and-catch": { only: "takes none for a phone that left while", files: { [R]: [LOOK_AT_PHONE,
    ["socket.destroyed ? undefined : places.take(", "places.take("],
    ["uploads.get(request)?.lease.release();\n", ""]] } },
  "521-left-phone-admission-and-look": { only: "for a phone that left while the sign-in", files: {
    [R]: [...SIGN_IN],
    "src/admission.ts": [["const expired = () => signal.aborted || ", "const expired = () => "],
      ["if (scope.signal.aborted) throw budgetExpired();\n", ""],
      ["if (scope.signal.aborted || (deadline", "if ((deadline"]] } },
  "521-left-phone-look-only": { only: "for a phone that left while the sign-in", files: { [R]: SIGN_IN } },
  "623-slow-sign-in": { only: TIMED, files: { [R]: SLOW_SIGN_IN } },
  "623-slow-sign-in-old-time": { only: "asks nothing further once its time is over", files: { [R]: SLOW_SIGN_IN,
    [T]: [["late ? { stageMs: 1_000 }", "late ? { stageMs: 300 }"]] } },
  "632-no-restore": { only: "asks nothing further once", files: { [T]: BROKEN_TEST,
    [H]: [["vi.restoreAllMocks(); ", ""]] } },
  "632-with-restore": { only: "asks nothing further once", files: { [T]: BROKEN_TEST } },
  "630-other-try-new-check": { only: "asks nothing further once", files: { [T]: [OTHER_TRY] } },
  "630-other-try-old-check": { only: "asks nothing further once", files: { [T]: [OTHER_TRY, [
    "tries.mock.calls.filter(([, subject]) => subject === me.id)]).toEqual([1, []]);",
    "tries.mock.calls.length]).toEqual([1, 0]);"]] } },
  "631-slow-person-new": { only: "counts its time from the stage", files: { [T]: [[PERSON, `await pause(1_200);\n    ${PERSON}`]] } },
  "631-slow-person-old": { only: "counts its time from the stage", files: { [T]: [
    [PERSON, `const early = performance.now();\n    await pause(1_200);\n    ${PERSON}`],
    ["expect(await to.closed - started).toBeLessThan(2_000);\n    held.open();\n  });\n\n  it(\"cuts a request whose answer",
      "expect(await to.closed - early).toBeLessThan(2_000);\n    held.open();\n  });\n\n  it(\"cuts a request whose answer"]] } },
  "527-end-after-stage": { only: "counts its time from the stage", files: { [R]: (() => {
    const end = `const end = setTimeout(() => socket.destroy(), times.totalMs);
    const over = () => {
      clearTimeout(end);
      socket.off("close", over);
    };
    socket.once("close", over);
    reply.raw.once("close", over);
`;
    const stage = "const session = await inTime(ask(request, reply, kind, head), times.stageMs);";
    return [[end, ""], [stage, `${stage}\n    ${end}`]];
  })() } },
};

for (const name of process.argv.slice(2)) {
  const { only, files } = FAULTS[name];
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
    "--root", ".", "--config", "../../../../data/t056-a6-fix2/fault.config.mjs", "--dir", "src", T, "-t", only],
  { encoding: "utf8", env: { ...process.env, FAULT: JSON.stringify({ name, files }) } });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`../../../../data/t056-a6-fix2/fault-${name}.log`, out);
  const red = [...new Set(out.split("\n").filter((line) => /^\s+×/.test(line)).map((line) => line.trim()))];
  const messages = [...new Set(out.split("\n").filter((line) => /Error:/.test(line)).map((line) => line.trim()))];
  const loaded = [...new Set(out.match(/FAULT LOADED [^\n]+/g) ?? [])];
  console.log(`== ${name}: exit ${run.status}; ${loaded.length} loaded; ${/Tests\s+[^\n]+/.exec(out)?.[0] ?? "no count"}`);
  for (const line of red.slice(0, 4)) console.log(`   ${line}`);
  for (const line of messages.slice(0, 4)) console.log(`     ${line.slice(0, 200)}`);
}

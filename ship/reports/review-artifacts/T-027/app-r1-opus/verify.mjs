// Reviewer O: (1) tries the repair for F-T-027-341 in the copy s2; (2) plants the same faults under the older f5 tests of
// s1 (before the change) and s2 (after it), to see whether the changed tests became weaker. Puts every file back.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const at = (copy) => new URL(`./${copy}/projects/yaarian/apps/mobile/`, import.meta.url).pathname;
const CHAT = "src/screens/ChatScreen.tsx";
const PROFILE = "src/screens/ProfileScreen.tsx";
const F5 = ["__tests__/f5App.test.ts", "__tests__/f5bApp.test.ts", "__tests__/f5cApp.test.ts"];
const jest = (copy, files) => {
  const run = spawnSync("npx", ["--no-install", "jest", "--maxWorkers=2", ...files], { cwd: at(copy), encoding: "utf8", timeout: 90_000 });
  const out = run.stdout + run.stderr;
  return { count: /Tests: .*/.exec(out)?.[0] ?? "NO COUNT", red: [...new Set([...out.matchAll(/● (.+)/g)].map((one) => one[1]))] };
};
const planted = (copy, file, from, to, files, name) => {
  const path = at(copy) + file;
  const original = readFileSync(path, "utf8");
  if (original.split(from).length !== 2) return console.log(`NOT PLANTED ${copy} ${name}`);
  try {
    writeFileSync(path, original.replace(from, () => to));
    const { count, red } = jest(copy, files);
    console.log(`${copy} | ${name} | ${count}\n   ${red.join("\n   ")}`);
  } finally {
    writeFileSync(path, original);
  }
};

const LINE = `<Notice text={history.error ?? notice} tone="error" />`;
planted("s2", CHAT, LINE, `<Notice text={history.error} tone="error" />\n                <Notice text={notice} tone="error" />`,
  ["__tests__/zzProbeO.test.ts", "__tests__/unfriend.test.ts", "__tests__/openChatGone.test.ts", "__tests__/walk.test.ts"], "repair of 341: two lines");
const faults = [
  ["friend not remembered", "rememberFriend(askedKey, profile.accountId, readSeq);", ""],
  ["older answer forgets the friend", "if (canForgetFriend(askedKey, profile.accountId, readSeq)) forgetFriend", "forgetFriend"],
  ["chat warning never shown", "losesChat={knownFriend && !reportOnly}", "losesChat={false}"],
];
for (const [name, from, to] of faults) for (const copy of ["s1", "s2"]) planted(copy, PROFILE, from, to, F5, name);

// Reviewer O, round 2: tries the proposed repairs of 381 and 382 in the copy s2 only, runs the slice tests, the older
// profile tests and my probes, and puts both files back.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "s2/projects/yaarian/apps/mobile");
copyFileSync(join(here, "zzProbe2O.test.ts"), join(app, "__tests__/zzProbe2O.test.ts"));
const edits = [
  // 381: the number belongs to the newest accepted request, not to the first one that was seen.
  ["src/screens/ProfileScreen.tsx", [
    ["  const acceptedSeen = useRef<number | null>(null);\n", "  const acceptedSeen = useRef<number | null>(null);\n  const acceptedId = useRef<string | null>(null);\n"],
    ["        const acceptedNow = items.some((r) => r.status === \"accepted\" && (r.to === profile.accountId || r.from === profile.accountId));\n",
      "        const newest = items\n          .filter((r) => r.status === \"accepted\" && (r.to === profile.accountId || r.from === profile.accountId))\n          .reduce<(typeof items)[number] | null>((best, r) => (best === null || Date.parse(r.createdAt) > Date.parse(best.createdAt) ? r : best), null);\n        const acceptedNow = newest !== null;\n"],
    ["else if (acceptedSeen.current === null) {\n", "else if (acceptedSeen.current === null || acceptedId.current !== newest.id) {\n          acceptedId.current = newest.id;\n"],
  ]],
  // 382: once the list no longer holds the friendship, the failure said on "Friends" becomes the plain sentence.
  ["src/SignedInApp.tsx", [
    ["  const openId = chatWith?.id;\n",
      "  const endedAfterAll = said?.about !== undefined && removals.get(said.about.id)?.tried === true && said.text !== removedText(said.about.friendHandle) &&\n    !friends.loading && friends.data?.items !== undefined && friends.data.items.length < MAX_LIST_ITEMS && !friends.data.items.some((item) => item.id === said.about?.id);\n  useEffect(() => {\n    if (endedAfterAll && said?.about !== undefined) {\n      setSaid({ ...said, text: removedText(said.about.friendHandle) });\n      markRemovalSaid(removalKey, said.about.id);\n    }\n  }, [endedAfterAll]);\n  const openId = chatWith?.id;\n"],
  ]],
];
const originals = edits.map(([file]) => [join(app, file), readFileSync(join(app, file), "utf8")]);
try {
  for (const [file, changes] of edits) {
    let text = readFileSync(join(app, file), "utf8");
    for (const [before, after] of changes) {
      if (text.split(before).length !== 2) throw new Error(`not found once: ${before.slice(0, 60)}`);
      text = text.replace(before, () => after);
    }
    writeFileSync(join(app, file), text);
  }
  const types = spawnSync("npx", ["--no-install", "tsc", "--noEmit", "-p", "tsconfig.json"], { cwd: app, encoding: "utf8", timeout: 200_000, maxBuffer: 64 * 1024 * 1024 });
  console.log(`typecheck ${types.status}`, types.stdout.split("\n").filter((line) => /error/.test(line)).slice(0, 6).join("\n"));
  const files = ["unfriend", "unfriendAskAgain", "f5App", "f5bApp", "f5cApp", "f9ProfileLines", "zzProbe2O"].map((name) => `__tests__/${name}.test.ts`);
  const run = spawnSync("npx", ["--no-install", "jest", "--maxWorkers=2", ...files], { cwd: app, encoding: "utf8", timeout: 380_000, maxBuffer: 64 * 1024 * 1024 });
  const out = run.stdout + run.stderr;
  for (const name of new Set([...out.matchAll(/● (.+)/g)].map((one) => one[1]))) console.log("red", name);
  console.log(/Tests: .*/.exec(out)?.[0] ?? "NO COUNT");
} finally {
  for (const [path, text] of originals) writeFileSync(path, text);
}

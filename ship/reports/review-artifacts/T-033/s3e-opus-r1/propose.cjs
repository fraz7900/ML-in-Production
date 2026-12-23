/** Tries two small repairs in the scratch copy (app/), runs the author's tests and the reviewer's, and puts the files back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const COPY = path.join(__dirname, "app");
const BOX = path.join(COPY, "src/viewmodel/safetyOutbox.ts");
const LAYER = path.join(COPY, "src/ui/CallLayer.tsx");
const originals = [BOX, LAYER].map((file) => [file, fs.readFileSync(file, "utf8")]);
const swap = (file, from, to) => {
  const text = fs.readFileSync(file, "utf8");
  if (text.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  fs.writeFileSync(file, text.replace(from, () => to));
};
try {
  // 581: words that are true in every case, and the server's own word counts
  swap(BOX, "`Couldn't block ${who}. Try again.`", "`${name ?? \"This person\"} may not be blocked. Try again.`");
  swap(BOX, "({ api }) => new SafetyOutbox(api)", "({ api, bus }) => {\n    const box = new SafetyOutbox(api);\n    bus.subscribe((event) => (event.type === \"block.applied\" ? box.sent({ kind: \"block\", accountId: event.accountId }) : undefined));\n    return box;\n  }");
  // 582: a call screen that was taken down is not shown any more
  swap(LAYER, "useSyncExternalStore, type ReactNode", "useRef, useSyncExternalStore, type ReactNode");
  swap(LAYER, "  if (runtime === null || snapshot === null) return null;\n", "  const mounted = useRef(true);\n  useEffect(() => {\n    mounted.current = true;\n    return () => void (mounted.current = false);\n  }, []);\n  if (runtime === null || snapshot === null) return null;\n");
  swap(LAYER, 'result === "failed" && !stillShown', 'result === "failed" && !(stillShown && mounted.current)');
  const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "--verbose", "-c", path.join(__dirname, "jest.cjs"), "__tests__/t033-s3e", "__tests__/call"], { cwd: path.join(__dirname, "../../projects/yaarian"), encoding: "utf8" });
  console.log((run.stderr.match(/^\s+● .*›.*$|^Tests:.*$|^Test Suites:.*$/gm) ?? [run.stderr.slice(0, 500)]).join("\n"));
} finally {
  for (const [file, text] of originals) fs.writeFileSync(file, text);
}

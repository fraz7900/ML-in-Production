// Every line of an erase test that stood in either parent of a join, or in the round-1 heads: is it still at the reviewed head?
import { execFileSync } from "node:child_process";
const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus";
const git = (...a) => execFileSync("git", a, { cwd: top, encoding: "utf8", maxBuffer: 1e8 });
const dir = "projects/yaarian/services/backend/src/";
const titles = (rev, file) => {
  let text; try { text = git("show", `${rev}:${file}`); } catch { return []; }
  return text.split("\n").filter((l) => /^\s*(it|test|describe)[.(]|^\s*\]?\)?\(?["`].*(async|\(\) =>)|^\s*\]\)\(/.test(l)).map((l) => l.trim());
};
for (const [head, revs] of [["b3201be1e", ["af0d20de9", "45f8d5cd0"]], ["6397e1f3c", ["fffd8936c", "b3201be1e", "850524bf7"]]]) for (const rev of revs) {
  const files = git("diff", "--name-only", rev, head, "--", dir).split("\n").filter((f) => f.endsWith(".test.ts"));
  for (const file of files) {
    const now = titles(head, file);
    const gone = titles(rev, file).filter((t) => !now.includes(t));
    console.log(rev, "->", head, file.slice(dir.length), `tests ${titles(rev, file).length} -> ${now.length}`, gone.length ? `\n   NOT THERE: ${gone.map((g) => g.slice(0, 170)).join("\n   NOT THERE: ")}` : "");
  }
}

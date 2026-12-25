// Every test file and test title of the joined lines must still be in the joined version.
import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
const isTest = (path) => /\.(test|spec|e2e|probe\.test)\.[cm]?[jt]sx?$/.test(path);
const TITLE = /\b(?:it|test|describe)(?:\.\w+(?:\([^)]*\))?)*\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g;
function read(ref) {
  const files = git("ls-tree", "-r", "--name-only", "--full-tree", ref, "projects/yaarian").trim().split("\n").filter(isTest);
  return new Map(files.map((file) => [file, [...git("show", `${ref}:${file}`).matchAll(TITLE)].map((match) => match[2])]));
}
const [base, ours, now] = [read("5406ee07"), read("d5fb3285"), read("f6128ce2")];
const all = new Set([...now.values()].flat());
for (const ref of ["0a823f97", "1c13d761", "af4b4985", "422b2983"]) {
  const line = read(ref);
  const files = [...line.keys()].filter((file) => !now.has(file));
  const titles = [...line].flatMap(([file, names]) => names.filter((name) => !all.has(name)).map((name) => `${file}: ${name}`));
  console.log(ref, { testFiles: line.size, titles: [...line.values()].flat().length, filesGone: files, titlesGone: titles.length });
  for (const title of titles) console.log("  gone:", title);
}
const count = (map) => [map.size, [...map.values()].flat().length];
console.log("base, after the join, now:", count(base), count(ours), count(now));

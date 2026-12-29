// Run from the worktree root: node data/t056-a6/names.mjs. Every test title of the record, and every row of its tables,
// looked for in the test files of the stack's last head.
import { execFileSync } from "node:child_process";

const DIR = "projects/yaarian/services/backend/src/files";
const show = (ref, file) => execFileSync("git", ["show", `${ref}:${DIR}/${file}`], { encoding: "utf8" });
// Titles of it() and of it.each(), and the first word of each table row.
const names = (text) => [
  ...text.matchAll(/(?:\bit\(|\])\)?\(?\s*"([^"\n]+)",\s*(?:async|\()/g),
  ...text.matchAll(/\bit\(\s*"([^"\n]+)"/g),
  ...text.matchAll(/^\s*"((?:is|judges)[^"\n]*%s[^"\n]*)",/gm),
  ...text.matchAll(/(?:^\s*\[|\), \[|\(\[)"([^"\n]+)", (?:\{|\d)/gm),
  ...text.matchAll(/\]\)\("([^"\n]+%s[^"\n]*)"/g),
].map((match) => match[1]);

const record = [...new Set(names(show("agent/T-056-a6-receive", "receive.test.ts")))];
const head = new Set(["receive.test.ts", "receive-parts.test.ts"]
  .flatMap((file) => names(show("agent/T-056-a6b-ends45", file))));
console.log(`record: ${record.length} titles and rows`);
for (const name of record) console.log(`${head.has(name) ? "found  " : "MISSING"} ${name}`);

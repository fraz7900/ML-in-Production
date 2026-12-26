// Which faults of faults-r2 fit the text at a commit: node fits-r2.mjs <commit>
import { execFileSync } from "node:child_process";
import { FAULTS } from "./faults-r2.mjs";
for (const [name, { edits }] of Object.entries(FAULTS)) for (const [file, from] of edits) {
  const text = execFileSync("git", ["show", `${process.argv[2]}:projects/yaarian/services/backend/src/${file}`], { encoding: "utf8" });
  const n = text.split(from).length - 1;
  if (n !== 1) console.log(`${name} ${file}: ${n}`);
}

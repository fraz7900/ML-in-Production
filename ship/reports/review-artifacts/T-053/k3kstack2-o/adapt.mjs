// Changes only my copies below data/k3r-o/{s,o}: one folder deeper, my database, my tmux socket.
import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
for (const top of ["s", "o"]) for (const name of readdirSync(here + top, { recursive: true })) {
  const file = `${here}${top}/${name}`;
  if (!/\.(ts|mjs)$/.test(file) || !statSync(file).isFile()) continue;
  const before = readFileSync(file, "utf8");
  const after = before
    .replaceAll("../../../projects/", "@@DEEP@@").replaceAll("../../projects/", "../../../projects/")
    .replaceAll("@@DEEP@@", "../../../../projects/")
    .replaceAll("yaarian_k3ss_test", "yaarian_k3ro_test").replaceAll("yaarian_k3so_test", "yaarian_k3ro_test")
    .replace(/"yaarian_k3ss"|"yaarian_k3so[A-Za-z_]*"/g, (w) => w === '"yaarian_k3ro_test"' ? w : '"k3ro"');
  if (after !== before) { writeFileSync(file, after); console.log("adapted", top, name); }
}

// Compares the image's own files (checksums taken inside it) with the branch as built here.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
const root = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const sums = new Map(readFileSync(new URL("../logs/image-sums.txt", import.meta.url), "utf8").trim().split("\n")
  .map((line) => [line.slice(66), line.slice(0, 64)]));
let same = 0;
const differ = [], notHere = [];
for (const [path, sum] of sums) {
  if (!existsSync(root + path)) { notHere.push(path); continue; }
  if (createHash("sha256").update(readFileSync(root + path)).digest("hex") === sum) same++; else differ.push(path);
}
const own = ["services/backend/dist", "services/backend/migrations", "packages/shared/dist"].flatMap((dir) =>
  readdirSync(root + dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(root.length).replace("//", "/")));
console.log({ inImage: sums.size, same, differ, notHere, notInImage: own.filter((path) => !sums.has(path)) });

// plain: a build that fails. slowbuild, slowbuild-base: a build that takes longer than the hook's limit (120 s, here 1.5 s).
// freq: the lock test writes its times, ten times over.
import { readFileSync, writeFileSync } from "node:fs";

function edit(copy, file, pairs) {
  const path = new URL(`./${copy}/projects/yaarian/services/backend/src/${file}`, import.meta.url);
  let text = readFileSync(path, "utf8");
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${copy} ${file}: ${from}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(path, text);
}
const index = new URL("./plain/projects/yaarian/services/backend/src/index.ts", import.meta.url);
writeFileSync(index, `${readFileSync(index, "utf8")}\nexport const broken: number = "not a number";\n`);
for (const copy of ["slowbuild", "slowbuild-base"]) edit(copy, "build.test.ts", [["}, 120_000);", "}, 1_500);"]]);
edit("freq", "calls-keyed-lockcall.test.ts", [
  [`"V's v3 GET completes at its own commit, equal to its idle twin", async () => {`,
    `"V's v3 GET completes at its own commit, equal to its idle twin", { repeats: 14 }, async () => {`],
  [`        const verdict = await s.observe(viewer, friend, request.send, request.committed);
`, `        const verdict = await s.observe(viewer, friend, request.send, request.committed);
        const seen = performance.now() - parkedAt;
        const own = request.committedAt() - parkedAt;
        console.log("TIMES", JSON.stringify({ tries, v: Math.round(own), seen: Math.round(seen),
          twin: Math.round(await idleTime(vf, v, idleViewer, releases)), blocked: verdict.kind === "completed" ? verdict.friendBlocked : -1 }));
`]]);
console.log("prepared");

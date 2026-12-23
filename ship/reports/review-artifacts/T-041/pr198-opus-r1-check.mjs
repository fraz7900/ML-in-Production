import { spawn, execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const here = dirname(fileURLToPath(import.meta.url));
const yaarian = join(here, "../../projects/yaarian");
const ts = createRequire(join(yaarian, "package.json"))("typescript");
const src = "projects/yaarian/packages/shared/src/";
const tokens = (name, text) => {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true), out = [];
  const visit = (n) => { const k = n.getChildren(file).filter((c) => c.kind < ts.SyntaxKind.FirstJSDocNode || c.kind > ts.SyntaxKind.LastJSDocNode); k.length ? k.forEach(visit) : out.push(n.getText(file)); };
  visit(file); return out;
};
for (const f of ["talk.ts", "auth.ts", "contracts.test.ts"]) {
  const at = (rev) => tokens(f, execFileSync("git", ["show", `${rev}:${src}${f}`], { cwd: join(here, "../.."), encoding: "utf8" }));
  const [a, b] = [at("95e56380"), at("3fd359d4")];
  console.log(f, a.length, b.length, "code identical:", JSON.stringify(a) === JSON.stringify(b));
}
const loose = 'z.union([UtcTimestamp, z.iso.datetime({ offset: true })])';
const cases = [
  ["baseline", null],
  ["renew expiresAt accepts an offset", (d) => edit(d, "auth.ts", "  expiresAt: UtcTimestamp,\n});\nexport type RenewSessionResponse", `  expiresAt: ${loose},\n});\nexport type RenewSessionResponse`)],
  ["UtcTimestamp itself accepts an offset", (d) => edit(d, "common.ts", '.datetime()\n  .regex(/T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$/', '.datetime({ offset: true })\n  .regex(/T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?(?:Z|[+-]\\d{2}:\\d{2})$/')],
  ["offset case removed, renew accepts an offset", (d) => { edit(d, "auth.ts", "  expiresAt: UtcTimestamp,\n});\nexport type RenewSessionResponse", `  expiresAt: ${loose},\n});\nexport type RenewSessionResponse`); edit(d, "contracts.test.ts", ', "2026-12-25T12:00:00+02:00"]', "]"); }],
];
function edit(d, f, from, to) { const p = join(d, "src", f), t = readFileSync(p, "utf8"); if (t.split(from).length !== 2) throw new Error("not applied " + f); writeFileSync(p, t.replace(from, () => to)); }
await Promise.all(cases.map(async ([name, change], i) => {
  const d = join(here, `w${i}`); mkdirSync(d);
  symlinkSync(join(yaarian, "node_modules"), join(d, "node_modules"));
  writeFileSync(join(d, "package.json"), '{"type":"module"}');
  cpSync(join(yaarian, "packages/shared/src"), join(d, "src"), { recursive: true });
  change?.(d);
  const report = join(d, "r.json");
  await new Promise((ok) => spawn(join(yaarian, "node_modules/.bin/vitest"), ["run", "--root", d, "--reporter=json", `--outputFile=${report}`], { stdio: "ignore" }).on("close", ok));
  const j = JSON.parse(readFileSync(report, "utf8"));
  console.log(name, "| total", j.numTotalTests, "| failed:", j.testResults.flatMap((f) => f.assertionResults.filter((t) => t.status === "failed").map((t) => t.title)));
}));

// Lists tests that use the default time limit (no third argument / options), by run5 duration and by title words.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const repo = `${import.meta.dirname}/../..`;
const ts = createRequire(`${repo}/projects/yaarian/package.json`)("typescript");
const src = `${repo}/projects/yaarian/services/backend/src`;
const report = JSON.parse(readFileSync("/home/fraz79/projects/paseo-trial-repo/data/t047-run5.json", "utf8"));
const duration = new Map();
for (const file of report.testResults) {
  const name = file.name.replace(/^.*services\/backend\/src\//, "");
  for (const test of file.assertionResults) duration.set(`${name}::${test.title}`, test.duration ?? 0);
}
const files = readdirSync(src, { recursive: true }).map(String).filter((name) => name.endsWith(".test.ts"));
const found = [];
let explicit = 0;
for (const name of files) {
  const source = ts.createSourceFile(name, readFileSync(`${src}/${name}`, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (node) => {
    if (ts.isCallExpression(node) && /^(it|test)\b/.test(node.expression.getText(source)) && node.arguments.length >= 2
      && ts.isStringLiteralLike(node.arguments[0])) {
      const title = node.arguments[0].text;
      const last = node.arguments.at(-1);
      if (ts.isArrowFunction(last) || ts.isFunctionExpression(last)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const body = last.getText(source);
        found.push({ name, line, title, ms: Math.round(duration.get(`${name}::${title}`) ?? -1), expects: (body.match(/expect/g) ?? []).length });
      } else explicit++;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
console.log({ files: files.length, defaultLimit: found.length, explicit });
console.log("default limit, slowest in run5");
for (const t of [...found].sort((a, b) => b.ms - a.ms).slice(0, 12)) console.log(t.ms, `${t.name}:${t.line}`, t.title.slice(0, 120));
console.log("default limit, no or one expect, or title about waiting");
const words = /hang|wait|bounded|within|block(s|ed) (no|for)|never blocks|promptly|at once|immediately|deadline|timeout|times out|settle/i;
for (const t of found.filter((t) => t.expects === 0 || words.test(t.title))) console.log(t.ms, t.expects, `${t.name}:${t.line}`, t.title.slice(0, 130));

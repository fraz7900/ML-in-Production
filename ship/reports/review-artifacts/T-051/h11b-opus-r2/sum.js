// Which fault is noticed, by which tests. Argument: the log of a fault run. A test that only ran out of time counts for nothing.
const log = require("node:fs").readFileSync(process.argv[2], "utf8").replace(/\u001b\[[0-9;]*m/g, "");
const names = ["none", ...Object.keys(require("./faults.js"))];
const parts = log.split(/^(?=(?:PASS|FAIL) +\w+ )/gm).filter((part) => /^(?:PASS|FAIL) /.test(part));
for (const name of names) {
  const mine = parts.filter((part) => new RegExp(`^(?:PASS|FAIL) +${name} `).test(part));
  if (mine.length === 0) continue;
  const reds = [];
  let slow = 0;
  for (const part of mine.filter((text) => text.startsWith("FAIL"))) {
    const file = part.match(/([\w.-]+)\.test\.ts/)[1];
    const tests = part.split(/^  (?=● )/gm).slice(1).filter((text) => !/^● Console/.test(text));
    for (const text of tests) {
      if (/Exceeded timeout of/.test(text)) slow += 1;
      else reds.push(`${file}: ${text.split("\n")[0].slice(2, 110)}`);
    }
  }
  const put = name === "none" || log.includes(`fault ${name} put in`);
  console.log(`${name}: ${put ? "" : "NOT PUT IN "}${reds.length > 0 ? "noticed" : "NOT NOTICED"} by ${reds.length} (${mine.length} files, ${slow} out of time) ${reds[0] ?? ""}`);
}

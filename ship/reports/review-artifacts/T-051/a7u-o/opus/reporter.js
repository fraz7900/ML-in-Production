// Review only: for each fault, which test files noticed it.
class Reporter {
  constructor() { this.rows = new Map(); }
  onTestResult(test, result) {
    const name = test.context.config.displayName?.name ?? "?";
    const row = this.rows.get(name) ?? { files: 0, passed: 0, red: [] };
    row.files += 1;
    row.passed += result.numPassingTests;
    if (result.testExecError) row.red.push(`${test.path.split("/").pop()} DOES NOT RUN: ${String(result.testExecError.message).slice(0, 200)}`);
    for (const one of result.testResults) if (one.status === "failed") row.red.push(`${test.path.split("/").pop()} > ${one.title.slice(0, 90)}`);
    this.rows.set(name, row);
  }
  onRunComplete() {
    for (const [name, row] of this.rows) {
      process.stdout.write(`${row.red.length === 0 ? "NOT NOTICED" : "noticed"}  ${name}  (${row.files} files, ${row.passed} passed)\n`);
      for (const line of row.red.slice(0, 4)) process.stdout.write(`      ${line}\n`);
      if (row.red.length > 4) process.stdout.write(`      and ${row.red.length - 4} more\n`);
    }
  }
}
module.exports = Reporter;

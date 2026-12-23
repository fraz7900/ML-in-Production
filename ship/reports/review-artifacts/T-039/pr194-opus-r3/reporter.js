/** Prints one line per jest project (= mutant): killed or survived, and by which tests. */
const rows = new Map();
module.exports = class {
  onTestResult(test, result) {
    const { name } = test.context.config.displayName;
    const row = rows.get(name) ?? { total: 0, failed: [] };
    const failed = result.testResults.filter((t) => t.status === "failed").map((t) => t.title.slice(0, 85));
    const loadError = result.failureMessage && failed.length === 0 ? [`LOAD ERROR ${result.testFilePath}`] : [];
    rows.set(name, { total: row.total + result.testResults.length, failed: [...row.failed, ...loadError, ...failed] });
  }
  onRunComplete() {
    for (const [name, r] of [...rows].sort()) {
      console.log(`${name} total=${r.total} ${r.failed.length ? `KILLED ${r.failed.length}` : "SURVIVED"} ${r.failed.slice(0, 3).join(" | ")}`);
    }
  }
};

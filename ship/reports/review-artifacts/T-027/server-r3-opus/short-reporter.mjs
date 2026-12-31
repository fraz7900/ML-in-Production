// Reviewer O: one line for each red test, and the counts and time of each project.
export default class ShortReporter {
  counts = new Map();

  onTestCaseResult(test) {
    const { state, errors } = test.result();
    const key = `${test.project.name} ${test.module.moduleId.split("/").pop()}`;
    const now = this.counts.get(key) ?? { passed: 0, failed: 0, skipped: 0, ms: 0 };
    this.counts.set(key, { ...now, [state]: (now[state] ?? 0) + 1, ms: now.ms + Math.round(test.diagnostic()?.duration ?? 0) });
    if (state !== "failed") return;
    const error = errors?.[0];
    const why = String(error?.message ?? "").replace(/\s+/g, " ").slice(0, 700);
    const line = error?.stacks?.find((one) => one.file.endsWith(".test.ts"))?.line;
    process.stdout.write(`RED [${test.project.name}] ${test.name.slice(0, 60)} (test line ${line}) => ${why}\n`);
  }

  onTestRunEnd(modules, errors) {
    for (const module of modules) {
      for (const error of module.errors()) process.stdout.write(`MODULE ERROR ${module.project.name}: ${String(error.message).slice(0, 300)}\n`);
    }
    for (const error of errors) process.stdout.write(`UNHANDLED ${String(error.message).slice(0, 300)}\n`);
    for (const [key, value] of [...this.counts].sort()) process.stdout.write(`COUNT ${key} ${JSON.stringify(value)}\n`);
  }
}

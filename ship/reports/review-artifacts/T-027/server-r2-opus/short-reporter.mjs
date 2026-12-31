// Reviewer O: one line for each red test, and the counts and time of each project.
export default class ShortReporter {
  counts = new Map();

  onTestCaseResult(test) {
    const { state, errors } = test.result();
    const key = `${test.project.name} ${test.module.moduleId.split("/").pop()}`;
    const now = this.counts.get(key) ?? { passed: 0, failed: 0, skipped: 0, ms: 0 };
    this.counts.set(key, { ...now, [state]: (now[state] ?? 0) + 1, ms: now.ms + Math.round(test.diagnostic()?.duration ?? 0) });
    if (state === "failed") {
      const why = String(errors?.[0]?.message ?? "").replace(/\s+/g, " ").slice(0, 420);
      process.stdout.write(`RED [${test.project.name}] ${test.name.slice(0, 90)} => ${why}\n`);
      const { actual } = errors?.[0] ?? {};
      if (typeof actual === "string") for (const line of actual.split("\n").slice(0, 60)) process.stdout.write(`   ${line.slice(0, 210)}\n`);
    }
  }

  onTestRunEnd(modules, errors) {
    for (const module of modules) {
      for (const error of module.errors()) process.stdout.write(`MODULE ERROR ${module.project.name}: ${String(error.message).slice(0, 300)}\n`);
    }
    for (const error of errors) process.stdout.write(`UNHANDLED ${String(error.message).slice(0, 300)}\n`);
    for (const [key, value] of [...this.counts].sort()) process.stdout.write(`COUNT ${key} ${JSON.stringify(value)}\n`);
  }
}

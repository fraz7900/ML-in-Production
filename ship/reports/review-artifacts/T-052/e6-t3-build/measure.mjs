import { execFileSync } from "node:child_process";

const slow = process.env.T3_BACKLOG === "slow";

function swap(source, before, after) {
  if (source.split(before).length !== 2) throw Error(`source drift: ${before}`);
  return source.replace(before, () => after);
}

export default { plugins: [{
  name: "t3-backlog-measurement",
  enforce: "pre",
  transform(source, id) {
    if (id.endsWith("/rooms/join-check.ts")) {
      const base = execFileSync("git", ["show",
        "8db07ae89f347a52a39a858c05a3db571eba9e9b:projects/yaarian/services/backend/src/rooms/join-check.ts"], { encoding: "utf8" });
      if (!slow) return base;
      const before = '  if ("step" in first) return first.step;';
      return swap(base, before, `  if ("step" in first) {
    // Model the erased-room RPC cost outside the transaction, with unchanged queue ordering.
    if (first.step.outcome === "ignored") await new Promise(resolve => setTimeout(resolve, 40));
    return first.step;
  }`);
    }
    if (id.endsWith("/rooms/erased-call.test.ts")) {
      const withoutOrder = swap(source, '    expect(order.slice(0, 2)).toEqual(["remove", "erased"]);', "");
      return swap(withoutOrder, '    await retryInbox(services(fake));\n    expect(present).toBe(false);', `    const startedAt = performance.now();
    let passes = 0;
    while (present && passes < 6) {
      passes += 1;
      await retryInbox(services(fake));
    }
    process.stderr.write("BACKLOG " + JSON.stringify({ passes, ms: Math.round(performance.now() - startedAt) }) + "\\n");
    expect(present).toBe(false);`);
    }
  },
}] };

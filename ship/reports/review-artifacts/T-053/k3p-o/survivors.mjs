// Prints the jobs for faults that the nearest tests did not catch: each over all other staff tests that reach the menu in the
// same process. The terminal tests start the command as a child, which a fault planted in vitest does not reach.
const SHARDS = ["bio,decisions,k3d1-repro,k3d2-points,k3e-repro,k3f-repro,k3g-closings,k3h-missing",
  "k3h-repro,k3i-missing,k3i-repro,k3j-missing,k3j-repro,k3l-fresh,k3m-rule,k3m-sorting,k3c2-codes", "k3k-repro"];
const jobs = process.argv.slice(2).flatMap((fault) => SHARDS.map((files, i) => `wide-${fault}-${i + 1}:::${fault}:${files}`));
process.argv.splice(2, Infinity, ...jobs);
await import("./runner.mjs");

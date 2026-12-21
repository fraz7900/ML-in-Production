// F-T-019-2621 reproduction (Opus round-1 review of PR #151, head 217b2db).
// webhook-stack.test.ts:46 calls JSON.parse(await runDocker(["inspect", id])). If Docker's stdout is ever not JSON,
// Node's SyntaxError message quotes the first characters of that stdout, which bypasses the fixed-code rule.
// Run: node ship/reports/review-artifacts/T-019/pr151-opus-json-parse-repro.mjs  (exit 1 = output appears in the message)
const stdout = "dial tcp 192.0.2.17:2376: connect: connection refused";
try {
  JSON.parse(stdout);
} catch (error) {
  const leaked = error.message.includes(stdout.slice(0, 10));
  console.log(leaked ? "LEAK: SyntaxError quotes Docker stdout" : "ok: message has no stdout");
  process.exit(leaked ? 1 : 0);
}

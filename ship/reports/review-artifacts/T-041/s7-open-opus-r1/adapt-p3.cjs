// Round 2's sim2.ts and round2.probe.test.ts carried over to P3f: `asked`, `silent`, a 503 that hides a stored request, what kinds
// of answers the POSTs got, and a call controller that gives the slot back at "End" (takeBackPractice).
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/s7-p3-opus-r2";
function adapt(source, changes) {
  for (const [a, b] of changes) {
    if (source.split(a).length !== 2) throw new Error(`does not fit once: ${a}`);
    source = source.replace(a, () => b);
  }
  return source;
}

const sim = adapt(readFileSync(join(from, "sim2.ts"), "utf8"), [
  ["  let unanswered = false; // a POST of this tap got no answer, or one that could not be read", "  let answers = new Set<string>(); // what the POSTs of this key got"],
  ['${unanswered ? "a POST got no answer" : "EVERY POST WAS ANSWERED"}`);', 'POSTs: ${[...answers].sort().join("+") || "still under way"}`);'],
  ["          unanswered = false;", "          answers = new Set();"],
  ['          if (a.kind === "no_answer" || a.kind === "unreadable") unanswered = true;', '          answers.add(a.kind ?? "ok");'],
  ['(${unanswered ? "a POST got no answer" : "every POST answered"})', '(POSTs: ${[...answers].sort().join("+")})'],
  ['          return r() < 0.03 ? { kind: "unreadable" } : { ok: view(row) };', '          const hidden = r();\n          return hidden < 0.03 ? { kind: "unreadable" } : hidden < 0.06 ? (reach("503 after the COMMIT"), { kind: "server" }) : { ok: view(row) };'],
  ['give({ type: "list", requests: a.ok } as never);', 'give({ type: "list", asked: effect.asked, requests: a.ok } as never);'],
  ['give({ type: "failed", of: "list", failure', 'give({ type: "failed", of: "list", asked: effect.asked, failure'],
  ['{ type: "reply", of: "read", request: a.ok }', '{ type: "reply", of: "read", asked: effect.asked, request: a.ok }'],
  ['{ type: "failed", of: "read", requestId: id,', '{ type: "failed", of: "read", asked: effect.asked, requestId: id,'],
  ["        endInFlight += 1;", "        const held = holding.get(effect.callId);\n        if (held !== undefined) { reach(\"End takes the join back\"); holding.delete(effect.callId); give({ type: \"joinOver\", callId: effect.callId, silent: true }); }\n        endInFlight += 1;"],
  ["        const over = () => {", "        holding.set(effect.callId, true);\n        const over = () => {"],
  ['give({ type: "joinOver", callId: effect.callId }); };', 'give({ type: "joinOver", callId: effect.callId, silent: fate > 0.95 }); };'],
  ["        plan(100 + r() * (r() < 0.2 ? 19_900 : 3_000), () => {", "        plan(100 + r() * (r() < 0.2 ? 19_900 : 3_000), () => {\n          if (!holding.delete(effect.callId)) return; // taken back"],
  ["  let controllerEnds = 0;", "  let controllerEnds = 0;\n  const holding = new Map<string, boolean>();"],
  ['report("\'You may be in a call on another device\' and there is no other device");', 'report(`\'You may be in a call on another device\' and there is no other device (controller End open: ${controllerEnds > 0})`);'],
]);
writeFileSync(join(__dirname, "p3/sim3.ts"), sim.replace("../../projects", "../../../projects"));

const probes = readFileSync(join(from, "probes/round2.probe.test.ts"), "utf8")
  .replace(/\.\.\/\.\.\/\.\.\/projects\/yaarian\/apps\/mobile\//g, "@app/")
  .replace(/\{ type: "joinOver", callId: CALL \}/g, '{ type: "joinOver", callId: CALL, silent: false }');
// J: the late answers now name the question they answer.
writeFileSync(join(__dirname, "p3/round2.probe.test.ts"), adapt(probes, [
  ["cancel, read(req()), timer(\"leave\", 6)", "cancel, { ...read(req()), asked: 1 } as Given, timer(\"leave\", 6)"],
  ["2), listed(), listed(req(", "2), { ...listed(), asked: 1 } as Given, listed(req("],
]));

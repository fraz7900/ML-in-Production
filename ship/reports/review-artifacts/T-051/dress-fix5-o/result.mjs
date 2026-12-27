// Writes t051.json: the earlier ids as the round before left them, the four of this round, and the new one.
import { readFileSync, writeFileSync } from "node:fs";

const reviews = "/home/fraz79/projects/paseo-trial-repo/data/reviews/";
const read = (name) => JSON.parse(readFileSync(`${reviews}t051-dressfix4-${name}.json`, "utf8")).findings;
const [opus, astra] = [read("opus"), read("astra")];
const id = (number) => `F-T-051-${number}`;
const from = (list, number) => {
  const found = list.find((one) => one.id === id(number));
  if (!found) throw new Error(`missing ${number}`);
  return found;
};
const tag = (evidence) => /^\[[^\]]+\]/.exec(evidence)[0];
const UPGRADE = "projects/yaarian/services/backend/src/upgrade.test.ts";
const carried = [750, 731, 740, 751, 752, 753, 755, 756, 757, 758, 760, 761, 762, 763, 765, 766, 767].map((number) => {
  const old = from(opus, number);
  const open = number === 763;
  return { ...old, status: open ? "open" : "fixed", decision: null, test: "not run in this round",
    evidence: `${tag(old.evidence)} ${open ? "Known and left so; not reported again." : "Fixed in the round before (T-051.84); carried over."}` };
});
const now = (list, number, line, evidence, test) => {
  const old = from(list, number);
  return { ...old, status: "fixed", line, evidence: `${tag(old.evidence)} ${evidence}`, test, decision: null };
};
const findings = [
  ...carried,
  now(astra, 770, 246, "Both cases run at 0 and at 300 ms. 150 ms of cleaning after an answer: faa74ed4 0 red, b07e5ae7 2, 3087b4e9 0, head 2 (both 0 ms rows). A cut 500 ms after the first answer: 2, 1, 2, head 3 (both 300 ms rows and the WebSocket at 0 ms).",
    "logs/clean150-new.log, logs/cut500-new.log"),
  now(astra, 771, 157, "The test waits for the acceptance before its one pause. 600 ms of stand-still before the acceptance: 1 red at faa74ed4 and at 3087b4e9, 0 at b07e5ae7, 0 at the head.",
    "logs/never-stall600-first-new.log"),
  now(opus, 775, 161, "600 ms that begin 0, 200 or 450 ms after the connect: the head is green at all three and measures 3627, 3023 and 3010 ms (must be over 2500). At 450 ms all three earlier versions are red. A server that lets go after 2.2 s: 2225 ms, red.",
    "logs/never-stall600-450-new.log, logs/early2200-new.log"),
  now(opus, 776, 284, "With a yes that first waits 150 ms for another key: red in all three earlier versions (`one finished before it waited: 201`), green at the head, and so is the whole file (32 passed). (0, 0) held outside for 4.5 s is still tried again and green.",
    "logs/short_yes-new.log, logs/short_yes-all-new.log, logs/hold4500-new.log"),
  { id: id(785), severity: "MINOR", class: "regression", status: "open", file: UPGRADE, line: 161,
    title: "A stand-still between the acceptance and the reading of the request can hide a server that lets go too early",
    evidence: "[missing context] The whole time is counted from the acceptance, the server's limit only from the request. If the process stands still for 600 ms exactly between the two, a limit of 2.2 s gives 2815 ms at the head, over 2500, and 'no answer at all' is green. Only b07e5ae7 is red there (1720 of 2000); faa74ed4 (2224) and 3087b4e9 (2220) are green too, so this is a regression against that middle version only. MINOR: the fault itself is not lost, it is red in all four versions in every run without this stand-still, and no healthy run turns red. The brief asked for the time at the acceptance. Repair, if wanted: take the time at the server's `upgrade` event instead (not run).",
    test: "node data/dressfix5-o/run.mjs upgrade early2200-stall600-accept", decision: null },
];
const summary = "PASS at 2ab2f00a7529457ddfd85067dcb6ba60c10b4d44 for the whole follow-up since faa74ed440f68e16ea6e5947b8979b98abc948d1; this round looked only at the change since 3087b4e93a3bc3dd8c1b4c24268e12b778279564. 770, 771, 775 and 776 are fixed. Every planted fault that faa74ed4, b07e5ae7 or 3087b4e9 saw without a stand-still is red at the head, and no stand-still that one of them survived turns the head red. One new MINOR (785): a fault and a stand-still at one exact moment together, which b07e5ae7 alone saw.";
if (new Set(findings.map((one) => one.id)).size !== findings.length) throw new Error("an id stands twice");
writeFileSync(new URL("t051.json", import.meta.url), `${JSON.stringify({ summary, verdict: "PASS", findings }, null, 2)}\n`);
for (const one of findings) console.log(one.id, one.severity, one.class, one.status, one.line, one.title.slice(0, 90));

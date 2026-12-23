// Timing variants, built from the instrumented "plain" files of make-variants.mjs.
// all-D: EVERY ring push of the whole file takes D ms between the read and the provider (no added test).
// measure-N: nothing delayed; writes the time from the last push of an earlier test to the first clear of `voip` in A4.
import { readFileSync, writeFileSync } from "node:fs";

const here = import.meta.dirname;
const src = `${here}/yaarian/services/backend/src`;

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`anchor not unique: ${from}`);
  return text.replace(from, () => to);
}

const HOOK = "  let afterRingRead: (callId: string) => Promise<void> = async () => undefined;\n";
for (const side of ["base", "head"]) {
  const plain = readFileSync(`${src}/r2-plain-${side}.test.ts`, "utf8");
  for (const ms of [50, 100, 150, 200, 300, 500]) {
    const delayed = once(plain, HOOK, `  let afterRingRead: (callId: string) => Promise<void> = () => pause(${ms});\n`);
    writeFileSync(`${src}/r2-all-${ms}-${side}.test.ts`, delayed);
  }
}

const head = readFileSync(`${src}/r2-plain-head.test.ts`, "utf8");
for (let n = 1; n <= 8; n++) {
  let text = once(head, "voip(account, payload) { voip.push({ account, payload });",
    "voip(account, payload) { voip.push({ account, payload }); marks.push([\"push\", performance.now(), payload.callId]);");
  text = once(text, HOOK, `${HOOK}  const marks: Array<[string, number, string]> = [];\n`);
  text = once(text, "      voip.length = 0;\n      const scenario = await ringing();\n",
    "      voip.length = 0;\n      marks.push([\"clear\", performance.now(), \"\"]);\n      const scenario = await ringing();\n      marks.push([\"ringing-done\", performance.now(), scenario.callId]);\n");
  text = once(text, "      const winner = answeringSecond ? scenario.s2 : scenario.s1;\n",
    "      marks.push([\"poll-done\", performance.now(), scenario.callId]);\n      const winner = answeringSecond ? scenario.s2 : scenario.s1;\n");
  text = once(text, "    return { caller, s1, s2, friendshipId, callId: (created.body as { id: string }).id };\n",
    "    marks.push([\"rung\", performance.now(), (created.body as { id: string }).id]);\n    return { caller, s1, s2, friendshipId, callId: (created.body as { id: string }).id };\n");
  text = once(text, "  afterAll(async () => {\n",
    `  afterAll(async () => {\n    writeFileSync(${JSON.stringify(`${here}/marks-${n}.json`)}, JSON.stringify(marks));\n`);
  text = once(text, "import { readdirSync, readFileSync } from \"node:fs\";", "import { readdirSync, readFileSync, writeFileSync } from \"node:fs\";");
  writeFileSync(`${src}/r2-measure-${n}.test.ts`, text);
}

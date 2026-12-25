// Run with HEAD at f185764e: the world of the slice's own scope test, with p6d.cases.ts after it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const APP = "../../../projects/yaarian/apps/mobile";
const test = readFileSync(join(here, "../../projects/yaarian/apps/mobile/__tests__/practiceScope.test.ts"), "utf8");
const world = test.slice(0, test.indexOf("async function accepted("));
const machine = 'import { ANSWER_IDLE, card, next, type AnswerInput, type Step } from "../src/practice/answerMachine";\n';
const text = (machine + world).replaceAll('"../src/', `"${APP}/src/`).replaceAll('"../test-support/', `"${APP}/test-support/`);
writeFileSync(join(here, "probes/p6d.probe.test.ts"), text + readFileSync(join(here, "p6d.cases.ts"), "utf8"));

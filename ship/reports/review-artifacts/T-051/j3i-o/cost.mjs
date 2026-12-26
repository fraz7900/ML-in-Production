// How much longer does one whole scan of the real files take? node data/j3i-o/cost.mjs
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { s0Violations as before } from "./7fae2485.mts";
import { s0Violations as head } from "./e13b55f1.mts";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const real = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f)).map((f) => [f, readFileSync(SRC + f, "utf8")]));
const time = (scan) => { const t = performance.now(); scan(real); return performance.now() - t; };
time(before); time(head);
const rows = Array.from({ length: 5 }, () => [time(before), time(head)]);
const middle = (k) => rows.map((r) => r[k]).sort((a, b) => a - b)[2];
console.log("median ms: J3h", Math.round(middle(0)), "head", Math.round(middle(1)));

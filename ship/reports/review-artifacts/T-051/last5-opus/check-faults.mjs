// Which faults have their "from" exactly once at this head. node data/last5-O/check-faults.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const src = "projects/yaarian/apps/mobile/src/";
const old = { ...require("./app-last-q/faults.js"), ...require("./app-last-q/faults4.js") };
const mine = require("./app-last-q/faults5.js");
const state = (fault) => [fault].flat().map((one) => {
  const file = fs.existsSync(src + one.file) ? src + one.file : `projects/yaarian/apps/mobile/${one.file}`;
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(one.from).length - 1 : "no file";
}).join(",");
const bad = Object.entries(mine).filter(([, f]) => !/^1(,1)*$/.test(state(f))).map(([n, f]) => `${n}:${state(f)}`);
console.log("mine", Object.keys(mine).length, "not placeable:", bad.join(" ") || "none");
const ok = [], gone = [];
for (const [n, f] of Object.entries(old)) (/^1(,1)*$/.test(state(f)) ? ok : gone).push(n);
console.log("old placeable:", ok.join(" "));
console.log("old not placeable:", gone.join(" "));
for (const n of ["i8", "i11", "i12", "i13", "j5", "j7", "j9", "c3", "m5", "m6", "m7", "m8", "m9"]) console.log(n, state(old[n] ?? []), JSON.stringify(old[n]).slice(0, 500));

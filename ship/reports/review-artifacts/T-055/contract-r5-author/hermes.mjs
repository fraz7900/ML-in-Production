// Every pattern of bio.ts, also those built at run time, as a literal for the Hermes compiler, which parses each one.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { source } from "./load.mjs";
const seen = [];
const Native = RegExp;
globalThis.RegExp = new Proxy(Native, { construct: (target, args) => { const made = new target(...args); seen.push(made); return made; } });
const file = new URL("./bio-seen.mjs", import.meta.url);
writeFileSync(file, source("6f0716cc"));
await import(file);
const literals = [...source("6f0716cc").matchAll(/(?<![\w/*])\/(?![/*\s])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[a-z]+/gu)].map((one) => one[0]).filter((one) => /u$/u.test(one));
const hermesc = new URL("../../projects/yaarian/node_modules/hermes-compiler/hermesc/linux64-bin/hermesc", import.meta.url).pathname;
const compile = (name, lines) => {
  const js = new URL(`./${name}.js`, import.meta.url).pathname;
  writeFileSync(js, lines.map((one, at) => `var r${at} = ${one};`).join("\n"));
  try { execFileSync(hermesc, ["-O", "-emit-binary", "-out", `${js}.hbc`, js], { stdio: "pipe" }); return "compiles"; }
  catch (error) { return `refused: ${String(error.stderr).slice(0, 700)}`; }
};
console.log(`built at run time (${seen.length}):`, compile("built", seen.map(String)));
console.log(`in the text (${literals.length}):`, compile("literals", literals));
console.log("control, an unknown property:", compile("control", ["/\\p{Nonsense}/u"]));

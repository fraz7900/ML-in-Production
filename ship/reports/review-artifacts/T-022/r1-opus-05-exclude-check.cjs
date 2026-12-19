// Reviewer check (T-022 round 1, Opus): committed minimumReleaseAgeExclude == D-045 (101) + D-048 (68) lists,
// every entry locked, and every entry actually younger than 14 days at the D-045 cutoff (no extra, no missing).
// Usage: node exclude-check.cjs <js-yaml dir> <artifact dir> <pnpm-workspace.yaml> <pnpm-lock.yaml>
"use strict";
const fs = require("node:fs");
const yaml = require(process.argv[2]);
const art = process.argv[3];
const ws = yaml.load(fs.readFileSync(process.argv[4], "utf8"));
const lockDocs = yaml.loadAll(fs.readFileSync(process.argv[5], "utf8"));
const d045 = new Set([...fs.readFileSync(`${art}/02-pnpm-import.txt`, "utf8").matchAll(/^ {2}(\S+@\d\S*) was published/gm)].map((m) => m[1]));
const d048 = new Set(fs.readFileSync(`${art}/12-experiment-extra-68-young-versions.txt`, "utf8").split("\n").filter((l) => /^\S+@\d/.test(l)).map((l) => l.trim()));
const approved = new Set([...d045, ...d048]);
const excl = ws.minimumReleaseAgeExclude ?? [];
const exclSet = new Set(excl);
const locked = new Set(Object.keys(lockDocs[1].packages));
console.log(`D-045 list: ${d045.size}; D-048 extra list: ${d048.size}; overlap: ${[...d045].filter((x) => d048.has(x)).length}; union: ${approved.size}`);
console.log(`committed exclude entries: ${excl.length}; unique: ${exclSet.size}`);
console.log(`in exclude but not approved: ${[...exclSet].filter((x) => !approved.has(x)).join(", ") || "none"}`);
console.log(`approved but not in exclude: ${[...approved].filter((x) => !exclSet.has(x)).join(", ") || "none"}`);
console.log(`exclude entries not in the main lockfile document: ${[...exclSet].filter((x) => !locked.has(x)).join(", ") || "none"}`);
console.log(`other workspace keys: ${Object.keys(ws).join(", ")}`);
console.log(`packages: ${JSON.stringify(ws.packages)}; allowBuilds: ${JSON.stringify(ws.allowBuilds)}; peerDependencyRules: ${JSON.stringify(ws.peerDependencyRules)}`);

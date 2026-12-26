// Review only: look.test.ts reads the files from the disk, so a change in memory does not reach it. Here its own patterns
// (copied) are put over the source with each fault in it.
const { readFileSync } = require("node:fs");
const path = require("node:path");
const src = path.resolve(__dirname, "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/apps/mobile/src");
const faults = require("./faults.js");
const RULES = {
  hex: /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(/g,
  name: /\w*[Cc]olor["']?\s*[:=]\s*\{?\s*["'](?!transparent["'])[^"']*["']/g,
  height: /(?<![\w.])height:\s*\d+/g,
  bare: /<Text>/g,
};
const extra = {
  iconColour: { file: "ui/kit.tsx", from: "placeholderTextColor={colour.greyText}", to: "placeholderTextColor={focused ? \"teal\" : colour.greyText}" },
  ternary: { file: "ui/kit.tsx", from: "tile: { backgroundColor: c.tile", to: "tile: { backgroundColor: true ? \"teal\" : c.tile" },
};
for (const [name, fault] of Object.entries({ ...faults, ...extra })) {
  const before = readFileSync(path.join(src, fault.file), "utf8");
  const after = before.split(fault.from).join(fault.to);
  if (after === before) throw new Error(name);
  const hits = Object.entries(RULES).filter(([, rule]) => (after.match(rule) ?? []).length > (before.match(rule) ?? []).length).map(([rule]) => rule);
  console.log(name.padEnd(14), hits.length === 0 ? "-" : `RED (${hits.join(", ")})`);
}

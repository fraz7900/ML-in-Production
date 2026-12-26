// Loads bio.ts of a commit without its schemas (zod does not resolve from here).
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const PATH = "projects/yaarian/packages/shared/src/bio.ts";
export function source(commit) {
  const text = execFileSync("git", ["show", `${commit}:${PATH}`], { encoding: "utf8" });
  const cut = text.slice(0, text.indexOf("/** A bio as it is written")).replace('import { z } from "zod";', "");
  return stripTypeScriptTypes(cut);
}
export async function load(commit) {
  const file = new URL(`./bio-${commit}.mjs`, import.meta.url);
  writeFileSync(file, source(commit) + "\nexport { asRead, HONEST, SITES_OR_NULL };\n".replace("SITES_OR_NULL", "LONG_NUMBER"));
  return import(file);
}

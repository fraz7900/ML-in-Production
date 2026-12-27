// What the server says and hears at each head: error words with status, routes, log words. Reads git only.
import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const base = "projects/yaarian/services/backend/src/";
const heads = { app: "c137fb0e", server: "e13b55f1", erase: "b5934c49", staff: "aff002ca", main: "5327c9ca", joined: "HEAD" };
const read = (head) => {
  const files = git("ls-tree", "-r", "--name-only", "--full-tree", head, "--", base).split("\n")
    .filter((f) => f.endsWith(".ts") && !/\.test\.ts$|\/test-|harness|fixtures/.test(f));
  return new Map(files.map((f) => [f, git("show", `${head}:${f.replace(/^(\.\.\/)+/, "")}`)]));
};
const all = {};
for (const [name, head] of Object.entries(heads)) {
  const source = [...read(head).values()].join("\n");
  const errors = new Set([...source.matchAll(/new HttpError\((\d{3}), "([a-z_]+)"/g)].map((m) => `${m[1]} ${m[2]}`));
  const routes = new Set([...source.matchAll(/\.(get|post|put|patch|delete)(?:<[^(]*>)?\(\s*"(\/[^"]*)"/g)].map((m) => `${m[1].toUpperCase()} ${m[2]}`));
  const warns = new Set([...source.matchAll(/warn(?:Notice)?\(\s*"([a-z_]+)"|emit\("([a-z_]+)"\)/g)].map((m) => m[1] ?? m[2]));
  const settings = new Set([...(source.match(/z\.object\(\{[\s\S]*?DB_PRE_AUTH[\s\S]*?\}\)/)?.[0] ?? "").matchAll(/^\s+([A-Z][A-Z0-9_]+):/gm)].map((m) => m[1]));
  all[name] = { errors, routes, warns, settings };
}
const minus = (a, b) => [...a].filter((x) => !b.has(x)).sort();
for (const kind of ["errors", "routes", "warns", "settings"]) {
  console.log(`== ${kind}: joined has ${all.joined[kind].size}`);
  for (const name of Object.keys(heads)) {
    if (name === "joined") continue;
    console.log(`  in ${name}, not in joined:`, minus(all[name][kind], all.joined[kind]).join(", ") || "-");
    console.log(`  in joined, not in ${name}:`, minus(all.joined[kind], all[name][kind]).join(", ") || "-");
  }
  const parts = new Set(["app", "server", "erase", "staff", "main"].flatMap((n) => [...all[n][kind]]));
  console.log("  in joined and in no part:", minus(all.joined[kind], parts).join(", ") || "-");
}

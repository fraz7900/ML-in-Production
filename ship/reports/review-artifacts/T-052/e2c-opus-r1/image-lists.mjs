// T-051 H1e review: the two functions of check-image.ts on the image's real path list and the real lockfile, and on changed
// copies of both. Usage: node image-lists.mjs <check-image.ts> <package-lock.json> <paths.txt>  (paths.txt: find /app)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [, , checkFile, lockFile, pathsFile] = process.argv;
process.argv.length = 2; // else check-image.ts takes our argument for an image name
const { compare, runtimePackages, inspect } = await import(pathToFileURL(checkFile).href);
const lock = () => JSON.parse(readFileSync(lockFile, "utf8")).packages;
const paths = readFileSync(pathsFile, "utf8").split("\n").filter(Boolean);
const answer = (packages, list) => {
  try {
    const { extra, missing } = compare(runtimePackages(packages), list);
    const { refused } = inspect(list);
    return extra.length + missing.length + refused.length === 0 ? "GREEN" : `red   extra ${JSON.stringify(extra.slice(0, 3))} missing ${JSON.stringify(missing.slice(0, 3))} refused ${JSON.stringify(refused.slice(0, 2))}`;
  } catch (error) { return `red   throws: ${error.message.slice(0, 120)}`; }
};
const say = (name, packages, list) => console.log(`${answer(packages, list)}  <- ${name}`);
const without = (gone) => paths.filter((path) => path !== `/app/${gone}` && !path.startsWith(`/app/${gone}/`));
const plus = (...more) => [...paths, ...more.map((one) => `/app/${one}`)];
const changed = (edit) => { const packages = lock(); edit(packages); return packages; };

say("the image as it is", lock(), paths);
console.log("-- the image changed");
const nested = "node_modules/ajv-formats/node_modules/ajv";
say(`a nested version is missing: ${nested}`, lock(), without(nested));
say("the upper version of ajv is missing", lock(), without("node_modules/ajv"));
say("the optional pg-cloudflare is missing", lock(), without("node_modules/pg-cloudflare"));
say("our shared link is missing", lock(), without("node_modules/@yaarian/shared"));
say("a scoped tool more", lock(), plus("node_modules/@types/node"));
say("a tool nested in a runtime package", lock(), plus("node_modules/pg/node_modules/tsx"));
say("a package below services/backend/node_modules", lock(), plus("services/backend/node_modules/tsx"));
say("a package below packages/shared/node_modules", lock(), plus("packages/shared/node_modules/tsx"));
say("the app's link", lock(), plus("node_modules/@yaarian/mobile"));
say("a package below apps/mobile/node_modules", lock(), plus("apps/mobile/package.json", "apps/mobile/node_modules/expo"));
say("node_modules/.bin with tsx", lock(), plus("node_modules/.bin/tsx"));
say("a package folder that is empty but there", lock(), [...without("node_modules/fastify"), "/app/node_modules/fastify"]);
console.log("-- the lockfile changed (the image stays)");
say("another version of a runtime package in the lockfile", changed((p) => { p["node_modules/pg"].version = "99.0.0"; }), paths);
say("a new runtime dependency", changed((p) => { p["services/backend"].dependencies.zzz = "1"; p["node_modules/zzz"] = { version: "1.0.0" }; }), paths);
say("a dependency that the lockfile lacks", changed((p) => { p["services/backend"].dependencies.zzz = "1"; }), paths);
say("an optional dependency that the lockfile lacks", changed((p) => { p["node_modules/pg"].optionalDependencies = { ...p["node_modules/pg"].optionalDependencies, zzz: "1" }; }), paths);
say("an optional peer that is in the lockfile", changed((p) => { Object.assign(p["node_modules/pg"], { peerDependencies: { typescript: "*" }, peerDependenciesMeta: { typescript: { optional: true } } }); }), paths);
say("a needed peer that is in the lockfile and not in the image", changed((p) => { p["node_modules/pg"].peerDependencies = { typescript: "*" }; }), paths);
say("optional packages for other platforms, as native packages have them (npm installs only linux-x64)", changed((p) => {
  p["node_modules/pg"].optionalDependencies = { ...p["node_modules/pg"].optionalDependencies, "@n/linux-x64": "1", "@n/darwin-arm64": "1", "@n/win32-x64": "1" };
  p["node_modules/@n/linux-x64"] = { version: "1.0.0", optional: true, os: ["linux"], cpu: ["x64"] };
  p["node_modules/@n/darwin-arm64"] = { version: "1.0.0", optional: true, os: ["darwin"], cpu: ["arm64"] };
  p["node_modules/@n/win32-x64"] = { version: "1.0.0", optional: true, os: ["win32"], cpu: ["x64"] };
}), plus("node_modules/@n/linux-x64"));
say("a dev dependency of shared becomes a runtime one", changed((p) => { p["packages/shared"].dependencies = { ...p["packages/shared"].dependencies, typescript: "*" }; }), paths);

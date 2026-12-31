// Writes copies of the shipped Caddyfile into this folder. The shipped file itself is not changed.
//   closed.Caddyfile    shipped, and the issuer is a closed port of this computer (what a real machine runs, sealed)
//   nofilter.Caddyfile  the same without the field filter (the planted fault)
//   noregexp.Caddyfile  the same without the rule for `error` (the planted fault)
//   proposed.Caddyfile  the same with the rule for `error` that I propose
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const shipped = readFileSync(at("../../projects/yaarian/infra/server/front-door/Caddyfile"), "utf8");
const put = (from, to, source) => {
  if (source.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  return source.replace(from, () => to);
};
const RULE = '\t\t\t\terror regexp "identifier: .*" "identifier: -"\n';
const closed = put("\tocsp_stapling off\n", "\tocsp_stapling off\n\tacme_ca http://127.0.0.1:9/directory\n", shipped);
const from = closed.indexOf("\t\tformat filter {");
const to = closed.indexOf("\t}\n\tservers {");
if (from < 0 || to < from) throw new Error("no filter block");
writeFileSync(at("./closed.Caddyfile"), closed);
writeFileSync(at("./nofilter.Caddyfile"), closed.slice(0, from) + closed.slice(to));
writeFileSync(at("./noregexp.Caddyfile"), put(RULE, "", closed));
writeFileSync(at("./proposed.Caddyfile"), put(RULE,
  '\t\t\t\terror regexp "(?s)(identifier: |challenge token file ).*" "${1}-"\n', closed));
console.log("written");

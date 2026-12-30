// Only `caddy adapt` / `caddy validate`, without any network: what the settings become. No door is started here.
import { spawn } from "node:child_process";
import { at, PROJECT } from "./door.mjs";

const IMAGE = "caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0";
const FILE = at("../../projects/yaarian/infra/server/front-door/Caddyfile");
let number = 0;
const docker = (env, command, file = FILE) => new Promise((resolve) => {
  const all = { DOOR_DOMAIN: "api.example.invalid", DOOR_SERVER_PORT: "3000", DOOR_BIND: "0.0.0.0", DOOR_HTTP_PORT: "80",
    DOOR_HTTPS_PORT: "443", DOOR_TLS: "", ...env };
  const child = spawn("docker", ["run", "--rm", "--pull", "never", "--network", "none", "--name", `${PROJECT}-${number += 1}`,
    ...Object.entries(all).flatMap(([name, value]) => ["-e", `${name}=${value}`]), "-v", `${file}:/etc/caddy/Caddyfile:ro`,
    IMAGE, ...command]);
  let out = "", err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  child.on("close", (code) => resolve({ code, out, err }));
});
const ADAPT = ["caddy", "adapt", "--config", "/etc/caddy/Caddyfile"];
const short = (config) => JSON.stringify({ policies: config.apps?.tls?.automation?.policies,
  servers: Object.values(config.apps?.http?.servers ?? {}).map((one) => ({ listen: one.listen, auto: one.automatic_https,
    tls: one.tls_connection_policies, match: one.routes?.map((route) => route.match) })) });

const real = await docker({}, ADAPT);
console.log("REAL", JSON.stringify(JSON.parse(real.out), null, 1));
for (const file of process.argv.slice(2)) {
  const got = await docker({ DOOR_TLS: "tls internal", DOOR_DOMAIN: "door.test" }, ADAPT, file);
  console.log("VARIANT", file, got.code, got.code === 0 ? short(JSON.parse(got.out)) : got.err);
}
const words = await docker({}, ["sh", "-c", "for w in 'looking up info for HTTP challenge' 'served key authentication' "
  + "'tls-alpn challenge' 'remote_addr'; do printf '%s: ' \"$w\"; grep -c \"$w\" /usr/bin/caddy; done"]);
console.log("WORDS IN THE PROGRAM", words.out.replaceAll("\n", "; "));
const cases = [["DOOR_DOMAIN", ""], ["DOOR_DOMAIN", "<name>"], ["DOOR_DOMAIN", "a.example.invalid, b.example.invalid"],
  ["DOOR_DOMAIN", "a.example.invalid b.example.invalid"], ["DOOR_DOMAIN", "https://a.example.invalid"], ["DOOR_DOMAIN", "a.example.invalid:443"],
  ["DOOR_DOMAIN", "{a}.example.invalid"], ["DOOR_DOMAIN", "*.example.invalid"], ["DOOR_DOMAIN", "192.0.2.1"], ["DOOR_DOMAIN", "A.Example.invalid"],
  ["DOOR_DOMAIN", "localhost"], ["DOOR_DOMAIN", "a.example.invalid/v1"], ["DOOR_SERVER_PORT", "x"], ["DOOR_HTTP_PORT", "443"], ["DOOR_BIND", "x y"],
  ["DOOR_TLS", "off"], ["DOOR_TLS", "tls me@example.invalid"]];
const results = [];
for (let from = 0; from < cases.length; from += 4) {
  results.push(...await Promise.all(cases.slice(from, from + 4).map(async ([name, value]) => {
    const got = await docker({ [name]: value }, ["caddy", "validate", "--config", "/etc/caddy/Caddyfile"]);
    const adapted = await docker({ [name]: value }, ADAPT);
    const last = got.err.trim().split("\n").at(-1).slice(0, 260);
    return `${name}='${value}' validate ${got.code}: ${last}\n    ${adapted.code === 0 ? short(JSON.parse(adapted.out)).slice(0, 700) : ""}`;
  })));
}
for (const one of results) console.log(one);
process.exit(0);

// Planted faults of my own, each in a COPY of the scripts and the front door under data/h3b-review3/copies/<name>/; the
// tracked files are only read. As in round 2 the copies leave out the slow limits and shorten the 70 s of silence: no
// fault here is about them. Usage: node data/h3b-review3/faults.mjs <name>...
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const REAL = at("../../projects/yaarian/");
const put = (from, to) => (text) => {
  if (text.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  return text.replace(from, () => to);
};
const FAST = [put("    await limits();\n", ""), put("await sleep(70_000);", "await sleep(1_000);")];
const CUT = put('    response.end(\'{"stand":"in"}\');\n',
  '    if (url === "/v1/catalog") { response.write(\'{"stand":\'); setTimeout(() => socket.destroy(), 200); return; }\n'
  + '    response.end(\'{"stand":"in"}\');\n');
const REPAIR = put("{ faults.push(what); setTimeout(done, 300); }", "{ faults.push(what); headers = {}; setTimeout(done, 300); }");
// name: [changes of the Caddyfile, changes of the script, the script's commit if not this head]
const faults = {
  // The door writes no row about a handshake at all.
  "tls-rows-left-out": [[put("exclude http.log http.handlers http.stdlib", "exclude http.log http.handlers http.stdlib tls")], []],
  // One of the four short names is never asked.
  "crlf-name-not-sent": [[], [put(', `a\\r\\n${mark("name after CRLF")}`]', "]")]],
  // The long name is no longer long enough to be refused as a file's name: five rows, but none of the second kind.
  "long-name-too-short": [[], [put('.padEnd(5_000, "a")', '.padEnd(3_000, "a")')]],
  // The refused body gets an empty 502 every time: asking again must not hide it.
  "refused-body-always-502": [[put("(server) {\n", "(server) {\n\t@refused path /v1/reports\n\trespond @refused 502\n")], []],
  // The answer of the one allowed path that is asked over HTTP/2 breaks off midway. With the script of this head and,
  // as the control, with the script as it was at 61ede16aa.
  "http2-answer-cut": [[], [CUT]],
  "http2-answer-cut-old": [[], [CUT], "61ede16aaebfd54c7909e9c1c617d9d6b509157d"],
  // My repair of it: a fault takes the status away again, as before. With the cut answer, and with nothing planted (this
  // one with the limits, whose check over HTTP/2 needs the fault's text).
  "http2-answer-cut-repaired": [[], [CUT, REPAIR]],
  "repaired-nothing-planted": [[], [REPAIR], undefined, true],
};
function copy(name, [caddy, script, commit, limits]) {
  const root = at(`./copies/${name}/projects/yaarian/`);
  mkdirSync(`${root}scripts`, { recursive: true });
  cpSync(`${REAL}infra/server`, `${root}infra/server`, { recursive: true });
  for (const file of ["package.json", "scripts/server-set.ts", "scripts/server-logs-search.ts"]) cpSync(REAL + file, root + file);
  const source = (path) => commit && path.startsWith("scripts/")
    ? execFileSync("git", ["show", `${commit}:projects/yaarian/${path}`], { cwd: at("../../"), encoding: "utf8" })
    : readFileSync(REAL + path, "utf8");
  const change = (path, changes) => writeFileSync(root + path, changes.reduce((text, one) => one(text), source(path)));
  change("infra/server/front-door/Caddyfile", caddy);
  change("scripts/try-front-door.ts", [...(limits ? FAST.slice(1) : FAST), ...script]);
  return `${root}scripts/try-front-door.ts`;
}
const run = (name) => new Promise((resolve) => {
  const child = spawn("npx", ["--no-install", "tsx", copy(name, faults[name]), "yaarian-backend:t051-h9a"], { cwd: REAL });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    const rows = out.split("\n");
    console.log(`######## ${name}: exit ${code}, ${rows.filter((row) => row.startsWith("ok ")).length} ok\n${rows.filter((row) =>
      /^FAIL|the door's log|unchanged|allowed paths|over HTTP\/2: less|FAILED|all checks ok|rror/.test(row)).join("\n")}`);
    resolve();
  });
});
for (const name of process.argv.slice(2)) await run(name);

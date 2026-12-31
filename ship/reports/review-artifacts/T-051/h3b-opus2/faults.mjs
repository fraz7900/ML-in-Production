// Planted faults, each in a COPY of the scripts and the front door under data/h3b-review2/copies/<name>/; the tracked files
// are only read. The copies leave out the slow limits (60 s) and shorten the 70 s of silence to 1 s: no fault here is
// about them. Three runs at a time. Prints for each run the FAIL lines and the two log lines.
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const REAL = at("../../projects/yaarian/");
const put = (from, to) => (text) => {
  if (text.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  return text.replace(from, () => to);
};
const FAST = [put("    await limits();\n", ""), put("await sleep(70_000);", "await sleep(1_000);")];
const RULE = '\t\t\t\terror regexp "identifier: .*" "identifier: -"\n';
const noFilter = (text) => {
  const [from, to] = [text.indexOf("\t\tformat filter {"), text.indexOf("\t}\n\tservers {")];
  if (from < 0 || to < from) throw new Error("no filter block");
  return text.slice(0, from) + text.slice(to);
};
const DATA = 'socket.on("data", (chunk: Buffer) => got.push(chunk));';
const HELLO = 'for (const name of [DOMAIN, mark("server name")]) {';

// name: [changes of the Caddyfile, changes of the script, which call of `docker logs` ends with 1]
const faults = {
  "filter-out": [[noFilter], []],
  "error-rule-out": [[put(RULE, "")], []],
  "first-log-exit-1": [[], [], 1],
  "second-log-exit-1": [[], [], 2],
  "ping-alone": [[], [put(DATA, 'socket.on("data", () => got.push(Buffer.from([0x89, 0])));')]],
  "event-of-another-request": [[], [put(DATA, 'socket.on("data", (chunk: Buffer) => got.push(Buffer.from('
    + 'chunk.toString("latin1").replace(/("id":")(.)/g, (_, a, b) => a + (b === "0" ? "1" : "0")), "latin1")));')]],
  "post-sent-again": [[put("\t\ttransport http {", "\t\tlb_retries 2\n\t\tlb_retry_match {\n\t\t\tmethod POST\n\t\t}\n\t\ttransport http {")], []],
  "port-80-passes-on": [[put("\tredir https://{$DOOR_DOMAIN}:{$DOOR_HTTPS_PORT}{uri} 308\n",
    "\treverse_proxy 127.0.0.1:{$DOOR_SERVER_PORT} {\n\t\t@any status 1xx 2xx 3xx 4xx 5xx\n\t\thandle_response @any {\n"
    + "\t\t\tredir https://{$DOOR_DOMAIN}:{$DOOR_HTTPS_PORT}{uri} 308\n\t\t}\n\t}\n")], []],
  // Is it noticed when the door never writes its row about the handshake? The filter is out as well: nothing protects.
  "row-never-written": [[noFilter], [put('secure(["acme-tls/1"]', 'secure(["acme-tls/1", "h2"]')]],
  // No fault: the shipped door, and one more name in the try-out's own handshake.
  "name-with-line-break": [[], [put(HELLO, 'for (const name of [DOMAIN, mark("server name"), `a.test\\n${mark("second line of a server name")}`]) {')]],
};

function copy(name, [caddy, script, badLog]) {
  const root = at(`./copies/${name}/projects/yaarian/`);
  mkdirSync(`${root}scripts`, { recursive: true });
  cpSync(`${REAL}infra/server`, `${root}infra/server`, { recursive: true });
  for (const file of ["package.json", "scripts/server-set.ts", "scripts/server-logs-search.ts"]) cpSync(REAL + file, root + file);
  const change = (path, changes) => writeFileSync(root + path, changes.reduce((text, one) => one(text), readFileSync(REAL + path, "utf8")));
  change("infra/server/front-door/Caddyfile", caddy);
  change("scripts/try-front-door.ts", [...FAST, ...script]);
  const shim = at(`./copies/${name}/shim`);
  if (badLog) {
    mkdirSync(shim, { recursive: true });
    // A `docker` that prints the whole log and then ends with 1, for one of the two readings only.
    writeFileSync(`${shim}/docker`, `#!/bin/sh\nif [ "$1" = logs ]; then\n  if mkdir '${shim}/asked-${process.pid}' 2>&-; then n=1; else n=2; fi\n`
      + `  /usr/bin/docker "$@"\n  [ $n = ${badLog} ] && exit 1\n  exit 0\nfi\nexec /usr/bin/docker "$@"\n`, { mode: 0o755 });
  }
  return { script: `${root}scripts/try-front-door.ts`, path: badLog ? `${shim}:${process.env.PATH}` : process.env.PATH };
}

const run = (name) => new Promise((resolve) => {
  const { script, path } = copy(name, faults[name]);
  const child = spawn("npx", ["--no-install", "tsx", script, "yaarian-backend:t051-h9a"], { cwd: REAL, env: { ...process.env, PATH: path } });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    const rows = out.split("\n");
    const ok = rows.filter((row) => row.startsWith("ok ")).length;
    console.log(`######## ${name}: exit ${code}, ${ok} ok\n${rows.filter((row) =>
      /^FAIL|^ok {3}the door's log|FAILED|all checks ok|rror/.test(row)).join("\n")}`);
    resolve();
  });
});
const wanted = process.argv.slice(2);
const queue = wanted.length ? wanted : Object.keys(faults);
await Promise.all([0, 1, 2].map(async () => { for (let name = queue.shift(); name; name = queue.shift()) await run(name); }));

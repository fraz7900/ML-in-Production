// Tries the server set of infra/server on this computer and says what holds (T-051 H3a). Downloads nothing, and stops
// and removes only the containers and network of its own project name. Usage: npm run try:server-set -- <image>
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const SET = at("../infra/server/docker-compose.yml");
const TRY = at("../infra/server/docker-compose.try.yml");
const EXAMPLE = at("../infra/server/server.env.example");
const SERVICES = ["postgres", "redis", "backend"];
const ROLE = "yaarian_server";
// After a stop, Docker may still be making what the ended `up` asked for: wait this long before asking what is left.
const SETTLE_AFTER_STOP_MS = 3_000;
const LOG_SETTINGS = {
  log_error_verbosity: "terse", log_min_error_statement: "panic", log_parameter_max_length: "0",
  log_parameter_max_length_on_error: "0", log_statement: "none", log_min_duration_statement: "-1",
  log_min_duration_sample: "-1", log_duration: "off", log_connections: "off", log_disconnections: "off",
  log_min_messages: "log", log_transaction_sample_rate: "0",
};

type Result = { code: number; out: string };
// `answer`: stdin stays open, and `send` is written once `once` has been printed.
type Options = { env?: Record<string, string>; input?: string; cleaning?: boolean; answer?: { once: string; send: string } };
const running = new Set<ChildProcess>();
const secrets: string[] = [];
let stopping = false;
let failed = 0;
// A closed terminal or pipe must not end the script before it has cleaned up.
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => undefined);

const hide = (text: string): string => secrets.reduce((all, secret) => all.replaceAll(secret, "***"), text);
const line = (ok: boolean, name: string, seen: string): void => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${hide(seen).replace(/\s+/g, " ").trim().slice(0, 300)}`);
};

// Only what docker itself needs comes from this shell: a PORT or YAARIAN_* set here must not steer the set.
const baseEnv = Object.fromEntries(["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CONTEXT", "XDG_RUNTIME_DIR"]
  .flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]!]])));

function exec(command: string, args: string[], options: Options = {}): Promise<Result> {
  if (stopping && !options.cleaning) return Promise.reject(new Error("stopped"));
  return new Promise((resolve) => {
    // Its own process group: Ctrl-C reaches this script only, which then ends its children itself.
    const child = spawn(command, args, { env: { ...baseEnv, ...options.env }, detached: true });
    let out = "";
    let answered = false;
    const timer = setTimeout(() => child.kill("SIGKILL"), 180_000);
    const done = (code: number) => {
      clearTimeout(timer);
      running.delete(child);
      resolve({ code, out });
    };
    // A child of the clean-up is never one that a signal ends.
    if (!options.cleaning) running.add(child);
    // A program that is not there.
    child.on("error", (error) => {
      out += error.message;
      done(-1);
    });
    const read = (chunk: Buffer) => {
      out += chunk.toString();
      if (!answered && options.answer && out.includes(options.answer.once)) {
        answered = true;
        child.stdin.write(options.answer.send);
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.stdin.on("error", () => undefined);
    if (!options.answer) child.stdin.end(options.input ?? "");
    child.on("close", (code) => done(code ?? -1));
  });
}

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = createServer().on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address() as { port: number };
    server.close(() => resolve(port));
  });
});

const image = process.argv[2];
if (image === undefined) {
  console.error("usage: npm run try:server-set -- <image>");
  process.exit(1);
}

const project = `yaarian-set-try-${randomBytes(4).toString("hex")}`;
let scratch = "";
let envFile = "";

const [pgPort, redisPort, port, webhookPort] = [await freePort(), await freePort(), await freePort(), await freePort()];
const password = (): string => {
  const value = randomBytes(24).toString("hex");
  secrets.push(value);
  return value;
};
const values: Record<string, string> = {
  YAARIAN_BACKEND_IMAGE: image,
  YAARIAN_DB_ADMIN_PASSWORD: password(),
  YAARIAN_DB_PASSWORD: password(),
  YAARIAN_PG_PORT: String(pgPort),
  YAARIAN_REDIS_PORT: String(redisPort),
  PORT: String(port),
  LIVEKIT_WEBHOOK_PORT: String(webhookPort),
  DISCOVERY_CURSOR_SECRET: password(),
  LIVEKIT_API_KEY: "tryout", // pragma: allowlist secret
  LIVEKIT_API_SECRET: password(),
};

const compose = (settings: string, args: string[], options: Options = {}): Promise<Result> =>
  exec("docker", ["compose", "-p", project, "--env-file", settings, "-f", SET, "-f", TRY, ...args],
    { ...options, env: { YAARIAN_SERVER_ENV: settings, ...options.env } });
const set = (args: string[], options: Options = {}) => compose(envFile, args, options);
const inside = (service: string, command: string[], options: Options = {}) =>
  set(["exec", "-T", service, ...command], options);
// SQL goes in on stdin, and the password stays inside the container.
const psql = (user: "admin" | "role", sql: string) => inside("postgres", ["sh", "-c", user === "admin"
  ? "psql -X -A -t -v ON_ERROR_STOP=1 -U postgres -d yaarian"
  : `PGPASSWORD="$YAARIAN_DB_PASSWORD" psql -X -A -t -h 127.0.0.1 -U ${ROLE} -d yaarian`], { input: sql });

const containerId = async (service: string): Promise<string> => (await set(["ps", "-a", "-q", service])).out.trim();
type Inspected = {
  State: { Status: string; ExitCode: number; Health?: { Status: string } };
  Config: { StopTimeout?: number; Healthcheck?: { Test: string[] } };
  HostConfig: { Memory: number; RestartPolicy: { Name: string }; LogConfig: { Type: string; Config: Record<string, string> } };
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[] | null> };
};
const inspect = async (service: string): Promise<Inspected> =>
  (JSON.parse((await exec("docker", ["inspect", await containerId(service)])).out) as Inspected[])[0]!;

const readyz = async (): Promise<number> => {
  try {
    return (await fetch(`http://127.0.0.1:${port}/readyz`, { signal: AbortSignal.timeout(3_000) })).status;
  } catch {
    return 0;
  }
};
// An answer of /readyz may be 1 s old.
const readyzBecomes = async (status: number): Promise<number> => {
  let seen = await readyz();
  for (let tries = 0; seen !== status && tries < 30 && !stopping; tries += 1) {
    await sleep(1_000);
    seen = await readyz();
  }
  return seen;
};

// The addresses that listen on one port of this machine, from the kernel's own tables.
function listeners(wanted: number): string[] {
  const hex = wanted.toString(16).toUpperCase().padStart(4, "0");
  return ["tcp", "tcp6"].flatMap((table) => readFileSync(`/proc/net/${table}`, "utf8").split("\n").slice(1)
    .map((row) => row.trim().split(/\s+/))
    .filter((fields) => fields[3] === "0A" && fields[1]?.endsWith(`:${hex}`))
    .map((fields) => fields[1]!.split(":")[0]!));
}
const LOOPBACK = ["0100007F", "00000000000000000000000001000000"];

// The staff command wants a real terminal: util-linux `script` gives it one. It is left with `q` once its menu is up.
const staff = (): Promise<Result> => exec("script", ["-qec", `docker compose -p ${project} --env-file '${envFile}' `
  + `-f '${SET}' -f '${TRY}' exec -e STAFF_NAME=s1 backend node dist/staff/main.js`, "/dev/null"],
{ env: { YAARIAN_SERVER_ENV: envFile, TERM: "xterm" }, answer: { once: "q leave", send: "q\r" } });

async function check(name: string, run: () => Promise<[boolean, string]>): Promise<void> {
  if (stopping) return;
  try {
    const [ok, seen] = await run();
    // What a check saw while it was being stopped says nothing.
    if (!stopping) line(ok, name, seen);
  } catch (error) {
    if (!stopping) line(false, name, error instanceof Error ? error.message : "failed");
  }
}

const lastWords = (result: Result): string => result.out.trim().split("\n").slice(-3).join(" ");

type Service = {
  pull_policy?: string; ports?: { published: string }[]; environment?: Record<string, string>;
};
// The set as compose reads it. It holds secrets: nothing of it is printed.
const rendered = async (env: Record<string, string> = {}): Promise<Record<string, Service>> => {
  const { out } = await set(["config", "--format", "json"], { env });
  return (JSON.parse(out.slice(out.indexOf("{"))) as { services: Record<string, Service> }).services;
};

async function refusals(): Promise<void> {
  await check("refuses the example file as it is", async () => {
    // The shell wins over the file: the image and free ports, so that nothing else can be the reason.
    const env = { YAARIAN_BACKEND_IMAGE: image!, YAARIAN_PG_PORT: String(pgPort), YAARIAN_REDIS_PORT: String(redisPort) };
    const up = await compose(EXAMPLE, ["up", "-d", "--wait", "--pull", "never"], { env });
    const logs = (await compose(EXAMPLE, ["logs", "--no-color", "postgres"], { env })).out;
    await compose(EXAMPLE, ["down", "--remove-orphans"], { env });
    const said = logs.includes("settings_placeholder_left");
    return [up.code !== 0 && said, `exit ${up.code}, ${said ? "settings_placeholder_left" : lastWords(up)}`];
  });
  await check("refuses one password for both database logins", async () => {
    // The shell wins over the file here too.
    const env = { YAARIAN_DB_PASSWORD: values.YAARIAN_DB_ADMIN_PASSWORD! };
    const up = await set(["up", "-d", "--wait", "--pull", "never"], { env });
    const said = (await set(["logs", "--no-color", "postgres"], { env })).out.includes("settings_passwords_equal");
    await set(["down", "--remove-orphans"], { env });
    return [up.code !== 0 && said, `exit ${up.code}, ${said ? "settings_passwords_equal" : lastWords(up)}`];
  });
  await check("the backend image is never fetched", async () => {
    const policy = (await rendered()).backend?.pull_policy;
    return [policy === "never", `pull_policy ${policy}`];
  });
  await check("the server's addresses follow the ports and the password", async () => {
    // Other values from the shell, which wins: the published port and the address must move together.
    const moved = { YAARIAN_PG_PORT: "1111", YAARIAN_REDIS_PORT: "2222", YAARIAN_DB_PASSWORD: "moved" }; // pragma: allowlist secret
    const { postgres, redis, backend } = await rendered(moved);
    const ports = [postgres?.ports?.[0]?.published, redis?.ports?.[0]?.published];
    const ok = ports.join(" ") === "1111 2222"
      && backend?.environment?.DATABASE_URL === `postgresql://${ROLE}:moved@127.0.0.1:1111/yaarian`
      && backend.environment.REDIS_URL === "redis://127.0.0.1:2222";
    return [ok, ok ? "one value each" : `published ${ports.join(" ")}, an address does not follow`];
  });
  await check("refuses to start without an image tag", async () => {
    const result = await set(["config", "--quiet"], { env: { YAARIAN_BACKEND_IMAGE: "" } });
    return [result.code !== 0 && result.out.includes("YAARIAN_BACKEND_IMAGE"), `exit ${result.code} ${lastWords(result)}`];
  });
}

async function checks(): Promise<void> {
  const up = await set(["up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never"]);
  const states = await Promise.all(SERVICES.map(async (service) => {
    const { State } = await inspect(service).catch(() => ({ State: undefined }));
    return [service, State?.Health?.Status ?? State?.Status ?? "no container"] as const;
  }));
  if (stopping) return;
  const healthy = up.code === 0 && states.every(([, state]) => state === "healthy");
  line(healthy, "all three healthy in time", states.map((pair) => pair.join("=")).join(" "));
  if (!healthy) {
    console.log(hide((await set(["logs", "--no-color", "--tail", "15"])).out));
    return;
  }

  await check("/readyz", async () => {
    const status = await readyz();
    return [status === 200, `status ${status}`];
  });
  await check("the health checks ask what matters", async () => {
    const [server, database] = await Promise.all(["backend", "postgres"].map(async (service) =>
      (await inspect(service)).Config.Healthcheck?.Test.join(" ") ?? ""));
    const ready = server!.includes("'/readyz')");
    const usable = ["-h 127.0.0.1", `-U ${ROLE}`, "-d yaarian", "SELECT 1"].every((part) => database!.includes(part));
    return [ready && usable, `backend ${ready ? "/readyz" : "not /readyz"}, postgres ${usable ? "as the server's role" : database}`];
  });
  await check("all three restart unless stopped", async () => {
    const seen = await Promise.all(SERVICES.map(async (service) =>
      [service, (await inspect(service)).HostConfig.RestartPolicy.Name] as const));
    return [seen.every(([, name]) => name === "unless-stopped"), seen.map((pair) => pair.join("=")).join(" ")];
  });
  await check("published ports on 127.0.0.1 only", async () => {
    const bound = await Promise.all(["postgres", "redis"].map(async (service) =>
      Object.values((await inspect(service)).NetworkSettings.Ports).flatMap((all) => all ?? [])));
    const all = bound.flat();
    return [bound.every((one) => one.length > 0) && all.every((one) => one.HostIp === "127.0.0.1"),
      all.map((one) => `${one.HostIp}:${one.HostPort}`).join(" ")];
  });
  await check("server listens on loopback only", async () => {
    const seen = [port, webhookPort].map((one) => [one, listeners(one)] as const);
    return [seen.every(([, on]) => on.length > 0 && on.every((address) => LOOPBACK.includes(address))),
      seen.map(([one, on]) => `port ${one} on ${on.join(",") || "nothing"}`).join(", ")];
  });
  await check("backend is given no database password of the settings file", async () => {
    const script = "console.log(['YAARIAN_DB_ADMIN_PASSWORD','YAARIAN_DB_PASSWORD'].filter((n)=>process.env[n]).join(' ')||'none')";
    const seen = (await inside("backend", ["node", "-e", script])).out.trim();
    return [seen === "none", seen === "none" ? "both empty" : `set: ${seen}`];
  });
  await check("backend is not root", async () => {
    const uid = (await inside("backend", ["id", "-u"])).out.trim();
    return [/^[1-9][0-9]*$/.test(uid), `uid ${uid}`];
  });
  await check("backend cannot write its root file system", async () => {
    // /tmp is writable by everyone: only the read-only file system stops this.
    const probe = "try{require('fs').writeFileSync('/tmp/probe','x');console.log('written')}catch(e){console.log(e.code)}";
    const seen = (await inside("backend", ["node", "-e", probe])).out.trim();
    return [seen === "EROFS", seen];
  });
  await check("backend has no capabilities and gets no new privileges", async () => {
    const status = (await inside("backend", ["cat", "/proc/1/status"])).out;
    const seen = ["CapPrm", "CapEff", "CapBnd", "NoNewPrivs"]
      .map((name) => [name, new RegExp(`^${name}:\\s*(\\w+)`, "m").exec(status)?.[1] ?? "?"] as const);
    return [seen.every(([name, value]) => (name === "NoNewPrivs" ? value === "1" : /^0+$/.test(value))),
      seen.map((pair) => pair.join("=")).join(" ")];
  });
  await check("backend limits: memory, stop time, restart", async () => {
    const { Config, HostConfig } = await inspect("backend");
    const seen = `memory ${HostConfig.Memory}, stop ${Config.StopTimeout} s, restart ${HostConfig.RestartPolicy.Name}`;
    return [HostConfig.Memory === 512 * 1024 * 1024 && Config.StopTimeout === 60
      && HostConfig.RestartPolicy.Name === "unless-stopped", seen];
  });
  await check("container logs are limited in size", async () => {
    const seen = await Promise.all(SERVICES.map(async (service) => {
      const { Type, Config } = (await inspect(service)).HostConfig.LogConfig;
      return [Config["max-size"] === "10m" && Config["max-file"] === "5",
        `${service}=${Type} ${Config["max-size"] ?? "no size"}x${Config["max-file"] ?? "no count"}`] as const;
    }));
    return [seen.every(([ok]) => ok), seen.map(([, text]) => text).join(" ")];
  });
  await check("the server's database role is no superuser and makes no role or database", async () => {
    const flags = (await psql("admin",
      `SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = '${ROLE}';\n`
      + `SELECT count(*) FROM pg_auth_members WHERE member = '${ROLE}'::regrole;\n`
      + "SELECT DISTINCT usename FROM pg_stat_activity WHERE datname = 'yaarian' AND application_name LIKE 'yaarian%';\n"
      + "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'yaarian';\n")).out.trim().split("\n");
    const role = (await psql("role", "CREATE ROLE try_other;\n")).out.trim();
    const database = (await psql("role", "CREATE DATABASE try_other;\n")).out.trim();
    const [rights, memberships, ...users] = flags;
    return [rights === "f|f|f|f|f" && memberships === "0" && users.join(" ") === `${ROLE} ${ROLE}`
      && role.includes("permission denied") && database.includes("permission denied"),
    `rights ${rights}, member of ${memberships} roles, connected and owner ${users.join(" ")}; `
      + `${role.split("\n")[0]}; ${database.split("\n")[0]}`];
  });
  await check("Postgres log settings", async () => {
    const names = Object.keys(LOG_SETTINGS);
    const seen = (await psql("admin", names.map((name) => `SELECT setting FROM pg_settings WHERE name = '${name}';`)
      .join("\n"))).out.trim().split("\n");
    const wrong = names.flatMap((name, index) => seen[index] === LOG_SETTINGS[name as keyof typeof LOG_SETTINGS]
      ? [] : [`${name}=${seen[index]}`]);
    return [wrong.length === 0, wrong.length === 0 ? `all ${names.length} as wanted` : wrong.join(" ")];
  });
  await check("a wrong password for the server's role is refused", async () => {
    // From the server's container, over the network it really uses: inside Postgres's own, 127.0.0.1 is trusted.
    const probe = "const {Client}=require('pg');const t=async(u)=>{const c=new Client(u);try{await c.connect();"
      + "await c.end();return 'connected'}catch(e){return e.code??e.message}};(async()=>{"
      + "const u=new URL(process.env.DATABASE_URL);const own=await t(u.href);u.password='wrong';console.log(own,await t(u.href))})()"; // pragma: allowlist secret
    const seen = (await inside("backend", ["node", "-e", probe])).out.trim();
    return [seen === "connected 28P01", `own password, then a wrong one: ${seen}`];
  });
  await check("no value of a statement reaches any log", async () => {
    const markers = [1, 2, 3].map(() => `marker${randomBytes(8).toString("hex")}`);
    const [refusedRow, wrongType, committed] = markers;
    const answer = (await psql("role", "CREATE TABLE try_refused (word text CHECK (word = ''));\n"
      + `INSERT INTO try_refused VALUES ('${refusedRow}');\n`
      + "CREATE TABLE try_number (id integer);\n"
      + `INSERT INTO try_number VALUES ($1) \\bind '${wrongType}' \\g\n`
      + `BEGIN;\nCREATE TABLE try_kept AS SELECT '${committed}'::text AS word;\nCOMMIT;\n`)).out;
    await sleep(1_000);
    const logs = (await set(["logs", "--no-color"])).out;
    // The client is told of both refusals and of the commit. The refused login above shows that the log is being read.
    const happened = answer.includes(refusedRow!) && answer.includes(`type integer: "${wrongType}"`) && answer.includes("COMMIT")
      && logs.includes("password authentication failed");
    const leaked = logs.split("\n").filter((one) => markers.some((marker) => one.includes(marker))).length;
    // Nor do the passwords and secrets this run made. Only the number of lines is said.
    const told = logs.split("\n").filter((one) => secrets.some((secret) => one.includes(secret))).length;
    return [happened && leaked === 0 && told === 0,
      `${happened ? "two refused, one committed" : "the statements did not run as meant"}, markers in ${leaked} log lines, `
      + `secrets in ${told}`];
  });
  await check("Redis keeps nothing on disk", async () => {
    const seen = (await inside("redis", ["redis-cli", "CONFIG", "GET", "save", "appendonly"])).out;
    const files = (await inside("redis", ["ls", "-A", "/data"])).out.trim();
    const pairs = seen.split("\n");
    const value = (name: string) => pairs[pairs.indexOf(name) + 1];
    return [value("save") === "" && value("appendonly") === "no" && files === "",
      `save "${value("save")}", appendonly ${value("appendonly")}, files "${files}"`];
  });
  await check("/readyz follows Redis", async () => {
    await set(["stop", "redis"]);
    const down = await readyzBecomes(503);
    // The configured health check itself, run as Docker runs it.
    const [, ...probe] = (await inspect("backend")).Config.Healthcheck?.Test ?? [];
    const failing = (await inside("backend", probe)).code !== 0;
    await set(["start", "redis"]);
    const back = await readyzBecomes(200);
    return [down === 503 && failing && back === 200,
      `stopped ${down}, health check ${failing ? "fails" : "still passes"}, started again ${back}`];
  });
  await check("staff command in the container", async () => {
    const result = await staff();
    const menu = result.out.includes("q leave");
    return [menu && result.code === 0, `exit ${result.code}, ${menu ? "menu shown and left" : lastWords(result)}`];
  });
  await check("erase check in the container", async () => {
    const result = await inside("backend", ["node", "dist/safety/erase/main.js", "check"]);
    return [result.code === 0 && result.out.includes("result=ok"), `exit ${result.code}, ${lastWords(result)}`];
  });
  await check("stopping the server", async () => {
    await set(["stop", "backend"]);
    const { State } = await inspect("backend");
    return [State.Status === "exited" && State.ExitCode === 0, `${State.Status}, exit ${State.ExitCode}`];
  });
}

// What Docker still has under this run's project name; undefined when it cannot be asked.
async function left(): Promise<string | undefined> {
  const filter = ["--filter", `label=com.docker.compose.project=${project}`];
  const asked = await Promise.all([["ps", "-a", "-q"], ["network", "ls", "-q"], ["volume", "ls", "-q"]]
    .map((what) => exec("docker", [...what, ...filter], { cleaning: true })));
  return asked.every((one) => one.code === 0) ? asked.map((one) => one.out.trim()).join(" ").trim() : undefined;
}
const REMOVE = `docker compose -p ${project} down --remove-orphans`;

// Never with the option that removes volumes. A second signal changes nothing while this runs.
let cleaned: Promise<void> | undefined;
const cleanUp = (): Promise<void> => cleaned ??= (async () => {
  if (!envFile) return;
  let remains: string | undefined;
  // A child that was just ended may still have left Docker at work: ask, and take down once more.
  for (let tries = 0; tries < 2 && remains !== ""; tries += 1) {
    await compose(envFile, ["down", "--remove-orphans", "--timeout", "60"], { cleaning: true });
    if (stopping) await sleep(SETTLE_AFTER_STOP_MS);
    remains = await left();
  }
  // The settings file goes only when nothing is left that it belongs to.
  if (remains === "") {
    rmSync(scratch, { recursive: true, force: true });
    return;
  }
  // On stderr: stdout may be what takes nothing, and this names what is left.
  failed += 1;
  console.error(`FAIL cleanup: something may be left: ${REMOVE}; then remove ${scratch}`);
})();

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log(`stopped by ${signal}, removing ${project}; this can take up to a minute`);
    const ended = [...running].map((child) => new Promise((resolve) => {
      child.on("close", resolve);
      try {
        process.kill(-child.pid!, "SIGTERM");
      } catch {
        // It has ended, or never started.
      }
    }));
    void Promise.all(ended).then(cleanUp).then(() => process.exit(1));
  });
}

async function missingTools(): Promise<string[]> {
  // `docker version` also asks the daemon.
  const tools = [["docker compose", "docker", ["compose", "version"]], ["the Docker daemon", "docker", ["version"]],
    ["script", "script", ["--version"]]] as const;
  const answers = await Promise.all(tools.map(([, tool, args]) => exec(tool, [...args])));
  return tools.filter((_, index) => answers[index]!.code !== 0).map(([name]) => name);
}

function writeSettings(): void {
  // The example, filled in: a setting it does not name, or a placeholder left over, is a fault of the example.
  const filled = Object.entries(values).reduce((text, [name, value]) => {
    const setting = new RegExp(`^${name}=.*$`, "m");
    if (!setting.test(text)) throw new Error(`the example does not name ${name}`);
    return text.replace(setting, () => `${name}=${value}`);
  }, readFileSync(EXAMPLE, "utf8"));
  const data = at("../../../data");
  mkdirSync(data, { recursive: true });
  scratch = mkdtempSync(join(data, "server-set-try-"));
  envFile = join(scratch, "server.env");
  writeFileSync(envFile, filled, { mode: 0o600 });
  console.log(`settings file in ${scratch}; after a kill -9: ${REMOVE}; then remove that folder`);
}

async function tryOut(): Promise<void> {
  const tools = await missingTools();
  // A stop may have ended those questions: nothing is missing then, and nothing may be made.
  if (stopping) return;
  if (tools.length > 0) {
    line(false, "needed programs", `missing: ${tools.join(", ")}; nothing was made`);
    return;
  }
  writeSettings();
  const wanted = [image!, ...[...readFileSync(SET, "utf8").matchAll(/^\s*image: ((?:postgres|redis):\S+)$/gm)].map((m) => m[1]!)];
  const absent: string[] = [];
  for (const one of wanted) if ((await exec("docker", ["image", "inspect", one])).code !== 0) absent.push(one);
  line(wanted.length === 3 && absent.length === 0, "all images are on this computer",
    absent.length === 0 ? `${wanted.length} found` : `missing, and nothing is downloaded: ${absent.join(" ")}`);
  if (failed === 0) {
    await refusals();
    await checks();
  }
}

try {
  console.log(`project ${project}, image ${image}`);
  await tryOut();
} catch (error) {
  if (!stopping) line(false, "try-out", error instanceof Error ? error.message : "failed");
} finally {
  if (!stopping) {
    await cleanUp();
    // A stop may have come while cleaning up: then the signal handler has the last word.
    if (!stopping) {
      console.log(failed === 0 ? "all checks ok" : `${failed} check(s) FAILED`);
      process.exitCode = failed === 0 ? 0 : 1;
    }
  }
}

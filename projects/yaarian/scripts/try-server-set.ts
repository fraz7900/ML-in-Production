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
const LOG_SETTINGS = {
  log_error_verbosity: "terse", log_min_error_statement: "panic", log_parameter_max_length: "0",
  log_parameter_max_length_on_error: "0", log_statement: "none", log_min_duration_statement: "-1",
  log_min_duration_sample: "-1", log_duration: "off", log_connections: "off", log_disconnections: "off",
};

type Result = { code: number; out: string };
type Options = { env?: Record<string, string>; input?: string; cleaning?: boolean };
const running = new Set<ChildProcess>();
const secrets: string[] = [];
let stopping = false;
let failed = 0;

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
    running.add(child);
    child.stdout.on("data", (chunk: Buffer) => { out += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { out += chunk.toString(); });
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
    const timer = setTimeout(() => child.kill("SIGKILL"), 180_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(child);
      resolve({ code: code ?? -1, out });
    });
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

const [pgPort, redisPort, port, webhookPort] = [await freePort(), await freePort(), await freePort(), await freePort()];
const password = (): string => {
  const value = randomBytes(24).toString("hex");
  secrets.push(value);
  return value;
};
const rolePassword = password();
const values: Record<string, string> = {
  YAARIAN_BACKEND_IMAGE: image,
  YAARIAN_DB_ADMIN_PASSWORD: password(),
  YAARIAN_DB_PASSWORD: rolePassword,
  YAARIAN_PG_PORT: String(pgPort),
  YAARIAN_REDIS_PORT: String(redisPort),
  PORT: String(port),
  LIVEKIT_WEBHOOK_PORT: String(webhookPort),
  DATABASE_URL: `postgresql://${ROLE}:${rolePassword}@127.0.0.1:${pgPort}/yaarian`,
  REDIS_URL: `redis://127.0.0.1:${redisPort}`,
  DISCOVERY_CURSOR_SECRET: password(),
  LIVEKIT_API_KEY: "tryout", // pragma: allowlist secret
  LIVEKIT_API_SECRET: password(),
};
// The example, filled in: a setting it does not name, or a placeholder left over, is a fault of the example.
const filled = Object.entries(values).reduce((text, [name, value]) => {
  const setting = new RegExp(`^${name}=.*$`, "m");
  if (!setting.test(text)) throw new Error(`the example does not name ${name}`);
  return text.replace(setting, () => `${name}=${value}`);
}, readFileSync(EXAMPLE, "utf8"));
const data = at("../../../data");
mkdirSync(data, { recursive: true });
const scratch = mkdtempSync(join(data, "server-set-try-"));
const envFile = join(scratch, "server.env");
writeFileSync(envFile, filled, { mode: 0o600 });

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
  Config: { StopTimeout?: number };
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
function staff(): Promise<Result> {
  const command = `docker compose -p ${project} --env-file '${envFile}' -f '${SET}' -f '${TRY}' `
    + "exec -e STAFF_NAME=s1 backend node dist/staff/main.js";
  return new Promise((resolve) => {
    const child = spawn("script", ["-qec", command, "/dev/null"],
      { env: { ...baseEnv, YAARIAN_SERVER_ENV: envFile, TERM: "xterm" }, detached: true });
    let out = "";
    let left = false;
    running.add(child);
    child.stdin.on("error", () => undefined);
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      if (!left && out.includes("q leave")) {
        left = true;
        child.stdin.write("q\r");
      }
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(child);
      resolve({ code: code ?? -1, out });
    });
  });
}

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
      return [Boolean(Config["max-size"] && Config["max-file"]),
        `${service}=${Type} ${Config["max-size"] ?? "no size"}x${Config["max-file"] ?? "no count"}`] as const;
    }));
    return [seen.every(([ok]) => ok), seen.map(([, text]) => text).join(" ")];
  });
  await check("the server's database role is no superuser and makes no role or database", async () => {
    const flags = (await psql("admin",
      `SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = '${ROLE}';\n`
      + "SELECT DISTINCT usename FROM pg_stat_activity WHERE datname = 'yaarian' AND application_name LIKE 'yaarian%';\n"
      + "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'yaarian';\n")).out.trim().split("\n");
    const role = (await psql("role", "CREATE ROLE try_other;\n")).out.trim();
    const database = (await psql("role", "CREATE DATABASE try_other;\n")).out.trim();
    const [rights, ...users] = flags;
    return [rights === "f|f|f|f|f" && users.join(" ") === `${ROLE} ${ROLE}` && role.includes("permission denied")
      && database.includes("permission denied"),
    `rights ${rights}, connected and owner ${users.join(" ")}; ${role.split("\n")[0]}; ${database.split("\n")[0]}`];
  });
  await check("Postgres log settings", async () => {
    const names = Object.keys(LOG_SETTINGS);
    const seen = (await psql("admin", names.map((name) => `SELECT setting FROM pg_settings WHERE name = '${name}';`)
      .join("\n"))).out.trim().split("\n");
    const wrong = names.flatMap((name, index) => seen[index] === LOG_SETTINGS[name as keyof typeof LOG_SETTINGS]
      ? [] : [`${name}=${seen[index]}`]);
    return [wrong.length === 0, wrong.length === 0 ? `all ${names.length} as wanted` : wrong.join(" ")];
  });
  await check("a refused insert leaves its row in no log", async () => {
    const marker = `marker${randomBytes(8).toString("hex")}`;
    const answer = (await psql("role", "CREATE TABLE try_refused (word text CHECK (word = ''));\n"
      + `INSERT INTO try_refused VALUES ('${marker}');\n`)).out;
    await sleep(1_000);
    const logs = (await set(["logs", "--no-color"])).out;
    // The client is told the row: the insert did carry it. The log says that it was refused, and no more.
    const refused = answer.includes(marker) && logs.includes("violates check constraint");
    const leaked = logs.split("\n").filter((one) => one.includes(marker)).length;
    return [refused && leaked === 0, `${refused ? "refused and logged" : "no refusal seen"}, marker in ${leaked} log lines`];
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
    await set(["start", "redis"]);
    const back = await readyzBecomes(200);
    return [down === 503 && back === 200, `stopped ${down}, started again ${back}`];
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

// Never with the option that removes volumes. A second Ctrl-C changes nothing while this runs.
let cleaned: Promise<void> | undefined;
const cleanUp = (): Promise<void> => cleaned ??= (async () => {
  const down = await compose(envFile, ["down", "--remove-orphans", "--timeout", "60"], { cleaning: true });
  if (down.code !== 0) line(false, "cleanup", `${project}: ${lastWords(down)}`);
  rmSync(scratch, { recursive: true, force: true });
})();

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log(`stopped by ${signal}, removing ${project}`);
    const ended = [...running].map((child) => new Promise((resolve) => {
      child.on("close", resolve);
      process.kill(-child.pid!, "SIGTERM");
    }));
    void Promise.all(ended).then(cleanUp).then(() => process.exit(1));
  });
}

try {
  console.log(`project ${project}, image ${image}`);
  const wanted = [image, ...[...readFileSync(SET, "utf8").matchAll(/^\s*image: ((?:postgres|redis):\S+)$/gm)].map((m) => m[1]!)];
  const absent: string[] = [];
  for (const one of wanted) if ((await exec("docker", ["image", "inspect", one])).code !== 0) absent.push(one);
  line(wanted.length === 3 && absent.length === 0, "all images are on this computer",
    absent.length === 0 ? `${wanted.length} found` : `missing, and nothing is downloaded: ${absent.join(" ")}`);
  if (failed === 0) {
    await refusals();
    await checks();
  }
} catch (error) {
  if (!stopping) line(false, "try-out", error instanceof Error ? error.message : "failed");
} finally {
  if (!stopping) {
    await cleanUp();
    console.log(failed === 0 ? "all checks ok" : `${failed} check(s) FAILED`);
    process.exitCode = failed === 0 ? 0 : 1;
  }
}

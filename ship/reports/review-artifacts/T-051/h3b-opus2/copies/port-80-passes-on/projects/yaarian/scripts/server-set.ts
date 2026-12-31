// Starts the server set of infra/server under a name and ports of its own, talks to it, and stops and removes only the
// containers and network of that name (T-051 H3a). Used by try-server-set.ts and try-server-logs.ts.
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
export const EXAMPLE = at("../infra/server/server.env.example");
export const SERVICES = ["postgres", "redis", "backend"];
export const ROLE = "yaarian_server";
// After a stop, Docker may still be making what the ended `up` asked for: wait this long before asking what is left.
const SETTLE_AFTER_STOP_MS = 3_000;

export type Result = { code: number; out: string };
// `answer`: stdin stays open, and each `send` is written once its `once` has been printed, in this order.
export type Answer = { once: string; send: string };
export type Options = { env?: Record<string, string>; input?: string; cleaning?: boolean; answer?: Answer[] };
const running = new Set<ChildProcess>();
export const secrets: string[] = [];
export let stopping = false;
let failed = 0;
// A closed terminal or pipe must not end the script before it has cleaned up.
for (const stream of [process.stdout, process.stderr]) stream.on("error", () => undefined);

export const hide = (text: string): string => secrets.reduce((all, secret) => all.replaceAll(secret, "***"), text);
export const line = (ok: boolean, name: string, seen: string): void => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${hide(seen).replace(/\s+/g, " ").trim().slice(0, 300)}`);
};

// Only what docker itself needs comes from this shell: a PORT or YAARIAN_* set here must not steer the set.
const baseEnv = Object.fromEntries(["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CONTEXT", "XDG_RUNTIME_DIR"]
  .flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]!]])));

export function exec(command: string, args: string[], options: Options = {}): Promise<Result> {
  if (stopping && !options.cleaning) return Promise.reject(new Error("stopped"));
  return new Promise((resolve) => {
    // Its own process group: Ctrl-C reaches this script only, which then ends its children itself.
    const child = spawn(command, args, { env: { ...baseEnv, ...options.env }, detached: true });
    let out = "";
    let answered = 0;
    let readFrom = 0;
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
      const next = options.answer?.[answered];
      const found = next ? out.indexOf(next.once, readFrom) : -1;
      if (next && found >= 0) {
        answered += 1;
        readFrom = found + next.once.length;
        child.stdin.write(next.send);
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

export const image = process.argv[2];
export function needImage(usage: string): void {
  if (image !== undefined) return;
  console.error(usage);
  process.exit(1);
}

export const project = `yaarian-set-try-${randomBytes(4).toString("hex")}`;
let scratch = "";
let envFile = "";

export const [pgPort, redisPort, port, webhookPort] = [await freePort(), await freePort(), await freePort(), await freePort()];
export const password = (): string => {
  const value = randomBytes(24).toString("hex");
  secrets.push(value);
  return value;
};
export const values: Record<string, string> = {
  YAARIAN_BACKEND_IMAGE: image ?? "",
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

export const compose = (settings: string, args: string[], options: Options = {}): Promise<Result> =>
  exec("docker", ["compose", "-p", project, "--env-file", settings, "-f", SET, "-f", TRY, ...args],
    { ...options, env: { YAARIAN_SERVER_ENV: settings, ...options.env } });
export const set = (args: string[], options: Options = {}) => compose(envFile, args, options);
export const inside = (service: string, command: string[], options: Options = {}) =>
  set(["exec", "-T", service, ...command], options);
// SQL goes in on stdin, and the password stays inside the container.
export const psql = (user: "admin" | "role", sql: string) => inside("postgres", ["sh", "-c", user === "admin"
  ? "psql -X -A -t -v ON_ERROR_STOP=1 -U postgres -d yaarian"
  : `PGPASSWORD="$YAARIAN_DB_PASSWORD" psql -X -A -t -h 127.0.0.1 -U ${ROLE} -d yaarian`], { input: sql });

export const containerId = async (service: string): Promise<string> => (await set(["ps", "-a", "-q", service])).out.trim();
export type Inspected = {
  State: { Status: string; ExitCode: number; Health?: { Status: string } };
  Config: { StopTimeout?: number; Healthcheck?: { Test: string[] } };
  HostConfig: { Memory: number; RestartPolicy: { Name: string }; LogConfig: { Type: string; Config: Record<string, string> } };
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[] | null> };
};
export const inspect = async (service: string): Promise<Inspected> =>
  (JSON.parse((await exec("docker", ["inspect", await containerId(service)])).out) as Inspected[])[0]!;

export const readyz = async (): Promise<number> => {
  try {
    return (await fetch(`http://127.0.0.1:${port}/readyz`, { signal: AbortSignal.timeout(3_000) })).status;
  } catch {
    return 0;
  }
};
// An answer of /readyz may be 1 s old.
export const readyzBecomes = async (status: number): Promise<number> => {
  let seen = await readyz();
  for (let tries = 0; seen !== status && tries < 30 && !stopping; tries += 1) {
    await sleep(1_000);
    seen = await readyz();
  }
  return seen;
};

// The staff command wants a real terminal: util-linux `script` gives it one. It is left with `q` once its menu is up.
export const staff = (answer: Answer[] = [{ once: "q leave", send: "q\r" }]): Promise<Result> =>
  exec("script", ["-qec", `docker compose -p ${project} --env-file '${envFile}' `
    + `-f '${SET}' -f '${TRY}' exec -e STAFF_NAME=s1 backend node dist/staff/main.js`, "/dev/null"],
  { env: { YAARIAN_SERVER_ENV: envFile, TERM: "xterm" }, answer });

export async function check(name: string, run: () => Promise<[boolean, string]>): Promise<void> {
  if (stopping) return;
  try {
    const [ok, seen] = await run();
    // What a check saw while it was being stopped says nothing.
    if (!stopping) line(ok, name, seen);
  } catch (error) {
    if (!stopping) line(false, name, error instanceof Error ? error.message : "failed");
  }
}

export const lastWords = (result: Result): string => result.out.trim().split("\n").slice(-3).join(" ");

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

function writeSettings(settings: Record<string, string>): void {
  // The example, filled in: a setting it does not name, or a placeholder left over, is a fault of the example.
  const filled = Object.entries(settings).reduce((text, [name, value]) => {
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

// The programs, the settings file and the images: false when the set cannot be started.
export async function prepare(changed: Record<string, string> = {}): Promise<boolean> {
  const tools = await missingTools();
  // A stop may have ended those questions: nothing is missing then, and nothing may be made.
  if (stopping) return false;
  if (tools.length > 0) {
    line(false, "needed programs", `missing: ${tools.join(", ")}; nothing was made`);
    return false;
  }
  writeSettings({ ...values, ...changed });
  const wanted = [image!, ...[...readFileSync(SET, "utf8").matchAll(/^\s*image: ((?:postgres|redis):\S+)$/gm)].map((m) => m[1]!)];
  const absent: string[] = [];
  for (const one of wanted) if ((await exec("docker", ["image", "inspect", one])).code !== 0) absent.push(one);
  line(wanted.length === 3 && absent.length === 0, "all images are on this computer",
    absent.length === 0 ? `${wanted.length} found` : `missing, and nothing is downloaded: ${absent.join(" ")}`);
  return failed === 0;
}

// Runs one command on the set, cleans up whatever happens, and says how it went.
export async function run(name: string, command: () => Promise<void>): Promise<void> {
  try {
    console.log(`project ${project}, image ${image}`);
    await command();
  } catch (error) {
    if (!stopping) line(false, name, error instanceof Error ? error.message : "failed");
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
}

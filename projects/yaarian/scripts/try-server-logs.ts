// Shows by trying that no private value reaches a log of the server set, also when parts of it are down (T-051 H4a).
// Starts and removes the set as try-server-set.ts does. Usage: npx tsx scripts/try-server-logs.ts <image>
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import { findMarks, type Log, type Mark } from "./server-logs-search.js";
import {
  check, containerId, exec, inside, inspect, line, needImage, port, prepare, project, psql, readyzBecomes, ROLE,
  run, secrets, SERVICES, set, staff, stopping, values, webhookPort,
} from "./server-set.js";

needImage("usage: npx tsx scripts/try-server-logs.ts <image>");

// One log file of the set holds 10 MB: a log well under that has never been rotated.
const ONE_FILE_HOLDS = 5_000_000;
const PROTOCOL = "yaarian.v1";

const marks: Mark[] = [];
// A marked value is also hidden in whatever this command prints.
const mark = (kind: string, value: string): string => {
  marks.push({ kind, value });
  secrets.push(value);
  return value;
};
// Letters only, as a bio or a handle may hold them: digits could be taken for a phone number.
const word = (prefix: string, length = 12): string =>
  prefix + Array.from({ length }, () => String.fromCharCode(97 + randomInt(26))).join("");
// One address of each range for documentation, the last number of three digits: no mark can be taken for another.
const [claimed, forwardedClient, forwardedProxy] = ["192.0.2", "198.51.100", "203.0.113"]
  .map((range) => `${range}.${randomInt(100, 255)}`) as [string, string, string];

const userAgent = mark("user agent", word("mkagent"));
const forwardedFor = mark("x-forwarded-for", claimed);
const forwarded = mark("forwarded", `for=${forwardedClient};by=${forwardedProxy}`);
mark("forwarded", forwardedClient);
mark("forwarded", forwardedProxy);
// The address the server itself sees: a loopback address of this run's own, so that it can be searched for.
const caller = mark("caller's address", `127.77.${randomInt(1, 255)}.${randomInt(1, 255)}`);
const COMMON = { "User-Agent": userAgent, "X-Forwarded-For": forwardedFor, Forwarded: forwarded, "Client-Version": "1.0.0" };

type Reply = { status: number; json: Record<string, unknown> };
type Call = { key?: string; body?: unknown; raw?: string; headers?: Record<string, string>; at?: number };

// The app's public HTTP interface. Status 0: no answer came.
function call(method: string, path: string, { key, body, raw, headers, at = port }: Call = {}): Promise<Reply> {
  const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  return new Promise((resolve) => {
    const none = () => resolve({ status: 0, json: {} });
    const request = httpRequest({ host: "127.0.0.1", port: at, method, path, localAddress: caller, agent: false,
      timeout: 20_000, headers: { ...COMMON, ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(sent === undefined ? {} : { "Content-Type": "application/json" }), ...headers } }, (response) => {
      let text = "";
      response.on("data", (chunk) => { text += chunk; });
      response.on("error", none);
      response.on("end", () => {
        let json: Record<string, unknown> = {};
        // The error for a reply that is no JSON would quote it: nothing of it is printed.
        try { if (text.startsWith("{")) json = JSON.parse(text) as Record<string, unknown>; } catch { json = {}; }
        resolve({ status: response.statusCode ?? 0, json });
      });
    });
    request.on("timeout", () => request.destroy());
    request.on("error", none);
    request.end(sent);
  });
}

const need = (reply: Reply, status: number, what: string): Reply => {
  if (reply.status !== status) throw new Error(`${what}: status ${reply.status}, not ${status}`);
  return reply;
};

type Events = { socket: WebSocket; frames: () => number };
async function events(key: string): Promise<Events> {
  // Node's WebSocket also takes headers, which its types do not say.
  const options = { protocols: [PROTOCOL, key], headers: COMMON } as unknown as string[];
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, options);
  let frames = 0;
  socket.addEventListener("message", () => { frames += 1; });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("the WebSocket did not open")));
  });
  return { socket, frames: () => frames };
}

// A WebSocket by hand, to send what a real client would not. Says the status of the upgrade, and for one that was
// given, sends a frame that is not masked (which a server must refuse) and waits to be closed.
function upgrade(key: string, frame: string): Promise<{ status: number; closed: boolean }> {
  return new Promise((resolve) => {
    // A connection of its own: the server closes one after it has refused an upgrade.
    const request = httpRequest({ host: "127.0.0.1", port, path: "/v1/events", localAddress: caller, agent: false,
      timeout: 10_000, headers: { ...COMMON, Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"), "Sec-WebSocket-Protocol": `${PROTOCOL}, ${key}` } });
    request.on("response", (response) => {
      response.resume();
      resolve({ status: response.statusCode ?? 0, closed: true });
    });
    request.on("upgrade", (response, socket) => {
      const timer = setTimeout(() => { socket.destroy(); resolve({ status: 101, closed: false }); }, 5_000);
      socket.on("error", () => undefined);
      socket.on("close", () => { clearTimeout(timer); resolve({ status: response.statusCode ?? 0, closed: true }); });
      socket.resume();
      socket.write(Buffer.concat([Buffer.from([0x81, frame.length]), Buffer.from(frame)]));
    });
    request.on("error", () => resolve({ status: 0, closed: true }));
    request.end();
  });
}

// The staff command makes the code, as on the server: menu 3, a new person, and the word that confirms it.
async function invitationCode(): Promise<string> {
  const { out } = await staff([
    { once: "q leave", send: "3\r" }, { once: "(yes/no) ", send: "no\r" }, { once: "Type new to do it", send: "new\r" },
    { once: "written it down: ", send: "\r" }, { once: "q leave", send: "q\r" },
  ]);
  const shown = /Invitation code \(valid \d+ days\):\s*([0-9A-Z -]+)/.exec(out)?.[1]?.trim() ?? "";
  const code = shown.replace(/[^0-9A-Z]/g, "");
  // The output holds the code: it is never printed.
  if (code.length !== 16) throw new Error("the staff command showed no invitation code");
  mark("invitation code", code);
  if (shown !== code) mark("invitation code", shown);
  return code;
}

type Person = { key: string; id: string };
async function signUp(): Promise<Person> {
  const code = await invitationCode();
  const made = need(await register(code), 201, "sign-up");
  const key = mark("session key", String(made.json.sessionToken));
  // A key that a log cut short.
  mark("session key", key.slice(4, 20));
  const id = mark("account id", String(made.json.accountId));
  need(await writeBio(key), 200, "bio");
  return { key, id };
}
const writeBio = (key: string): Promise<Reply> => call("PUT", "/v1/me/profile",
  { key, body: { interests: ["chess"], languages: ["en"], bio: mark("bio", word("mkbio")) } });
const register = (code: string): Promise<Reply> => call("POST", "/v1/accounts", { headers: { "Invitation-Code": code },
  body: { installId: mark("install id", randomUUID()), clientVersion: "1.0.0", handle: mark("handle", word("zq", 10)),
    declaredAdult: true, acceptedTermsVersion: "2026-12-16" } });
const report = (key: string, target: string, context: string, more: Record<string, string> = {}): Promise<Reply> =>
  call("POST", "/v1/reports", { key, body: { targetAccountId: target, context, category: "other",
    text: mark("report text", word("mkreport")), ...more } });

// spare: an invitation code not yet used, for a sign-up while a part is down.
type Pair = { a: Person; b: Person; friendship: string; message: string; socket: Events; spare: string };
const say = (pair: { friendship: string }, from: Person, text: string): Promise<Reply> =>
  call("POST", `/v1/friendships/${pair.friendship}/messages`,
    { key: from.key, body: { friendshipId: pair.friendship, text } });
const text = (): string => mark("message text", word("mktext"));

// Two people: sign-up, friend request, accept, chat both ways, and an open WebSocket.
async function newPair(): Promise<Pair> {
  const a = await signUp();
  const b = await signUp();
  const socket = await events(b.key);
  const asked = need(await call("POST", "/v1/friend-requests",
    { key: a.key, body: { to: b.id, introPromptId: "say_salaam" } }), 201, "friend request");
  const id = String(asked.json.id);
  const accepted = need(await call("POST", `/v1/friend-requests/${id}/actions`,
    { key: b.key, body: { requestId: id, action: "accept" } }), 200, "accept");
  const friendship = String((accepted.json.friendship as { id: string }).id);
  const message = need(await say({ friendship }, a, text()), 201, "message");
  need(await say({ friendship }, b, text()), 201, "message back");
  const spare = mark("invitation code", await invitationCode());
  return { a, b, friendship, message: String(message.json.id), socket, spare };
}

async function allWell(): Promise<[boolean, string]> {
  const pair = await newPair();
  const { a, b } = pair;
  need(await call("GET", `/v1/profiles/${a.id}`, { key: b.key }), 200, "the other's profile");
  need(await call("GET", `/v1/friendships/${pair.friendship}/messages`, { key: b.key }), 200, "the chat");
  need(await report(b.key, a.id, "chat", { messageId: pair.message }), 204, "report");
  need(await call("POST", "/v1/blocks", { key: b.key, body: { accountId: a.id } }), 204, "block");
  await sleep(1_000);
  pair.socket.socket.close();
  return [pair.socket.frames() > 0,
    `sign-up, request, accept, chat, bio, report, block; ${pair.socket.frames()} WebSocket frames`];
}

async function wrongRequests(pair: Pair): Promise<[boolean, string]> {
  const { key } = pair.a;
  const stray = (): string => mark("wrong request text", word("mkwrong"));
  const wrongKey = mark("session key (wrong)", `yr1_${word("mkkey", 40)}`);
  const altered = mark("session key (wrong)", `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`);
  const seen = {
    broken: (await call("POST", "/v1/reports", { key, raw: `{"text":"${stray()}` })).status,
    large: (await call("POST", "/v1/reports", { key, body: { text: stray().repeat(2_000) } })).status,
    path: (await call("GET", `/v1/${stray()}`, { key })).status,
    // The key itself goes in Authorization alone, never in an address.
    query: (await call("GET", `/v1/friendships?q=${mark("query", word("mkquery"))}`, { key })).status,
    key: (await call("GET", "/v1/friendships", { key: wrongKey })).status,
    altered: (await call("GET", "/v1/friendships", { key: altered })).status,
    field: (await call("PUT", "/v1/me/profile", { key,
      body: { interests: [], languages: ["en"], [stray()]: stray() } })).status,
    used: (await register(marks.find((one) => one.kind === "invitation code")!.value)).status,
    webhook: (await call("POST", "/internal/livekit", { at: webhookPort, raw: `{"event":"${stray()}"}`,
      headers: { Authorization: stray(), "Content-Type": "application/webhook+json" } })).status,
    socketKey: (await upgrade(wrongKey, "")).status,
  };
  const broken = await upgrade(key, stray());
  const ok = seen.broken === 400 && seen.large === 413 && seen.path === 404 && seen.query === 200
    && seen.key === 401 && seen.altered === 401
    && seen.field === 400 && seen.used === 403 && seen.webhook >= 400 && seen.socketKey === 401
    && broken.status === 101 && broken.closed;
  return [ok, `${Object.entries(seen).map(([name, status]) => `${name} ${status}`).join(", ")}, `
    + `broken frame ${broken.status} then ${broken.closed ? "closed" : "kept open"}`];
}

// What the app would be doing while a part is down.
async function busy(pair: Pair): Promise<number[]> {
  const sent = await say(pair, pair.a, text());
  const read = await call("GET", `/v1/friendships/${pair.friendship}/messages`, { key: pair.a.key });
  const opened = await upgrade(pair.a.key, text());
  const signed = await register(pair.spare);
  const bio = await writeBio(pair.a.key);
  const told = await report(pair.a.key, pair.b.id, "profile");
  return [sent.status, read.status, opened.status, signed.status, bio.status, told.status];
}
const BUSY = "message, chat, WebSocket, sign-up, bio, report";

// The pair's WebSocket is open when a part goes away, opened anew where it had closed.
async function watching(pair: Pair): Promise<boolean> {
  if (pair.socket.socket.readyState !== WebSocket.OPEN) pair.socket = await events(pair.b.key);
  return pair.socket.socket.readyState === WebSocket.OPEN;
}
const failing = (statuses: number[]): boolean => statuses.some((status) => status >= 500 || status === 0);

async function healthy(service: string): Promise<void> {
  for (let tries = 0; tries < 60 && !stopping; tries += 1) {
    if ((await inspect(service)).State.Health?.Status === "healthy") return;
    await sleep(1_000);
  }
  throw new Error(`${service} did not become healthy`);
}
// The data here lie in memory: a stopped Postgres begins empty, and only a starting server makes its tables.
async function backendAnew(): Promise<void> {
  await set(["restart", "backend"]);
  await healthy("backend");
}

type Held = { reply: Promise<Reply>; open: () => boolean; took: () => number; pid: string; done: Promise<unknown> };

const LOCK = "BEGIN;\nLOCK TABLE messages IN EXCLUSIVE MODE;\nSELECT pg_sleep(60);\nCOMMIT;\n";
// A locked table holds a message before Postgres has its values; a trigger that sleeps holds it after.
const TRIGGER = "CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(60); RETURN NEW; END $$;\n"
  + "CREATE TRIGGER hold BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION hold();\n";

// Holds every new message back, so that one is surely under way. The lock ends with release(), or with Postgres.
async function held(pair: Pair, hold = LOCK): Promise<Held> {
  const done = psql("admin", hold);
  // Nobody waits for it yet: a stop in between must not leave it unhandled.
  done.catch(() => undefined);
  await sleep(1_000);
  let took: number | undefined;
  const sent = Date.now();
  const reply = say(pair, pair.a, text()).finally(() => { took = Date.now() - sent; });
  for (let tries = 0; tries < 10; tries += 1) {
    const pid = (await psql("admin", "SELECT pid FROM pg_stat_activity WHERE wait_event_type IN ('Lock', 'Timeout') "
      + `AND usename = '${ROLE}' AND query LIKE 'INSERT INTO messages%';\n`)).out.trim();
    if (/^[0-9]+$/.test(pid)) return { reply, open: () => took === undefined, took: () => took ?? Infinity, pid, done };
  }
  throw new Error("no message was seen being written");
}
const release = () => psql("admin",
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE 'SELECT pg_sleep%';\n");

// A message counts as cut short only if its reply was still open right before the command, the command did its
// work, and the reply came less than 10 s after the message was sent: the server itself gives up at 12 s, so an
// earlier end can only come from outside.
async function cutShort(waiting: Held, command: () => Promise<boolean>): Promise<{ under: boolean; status: number }> {
  const open = waiting.open();
  const did = await command();
  const { status } = await waiting.reply;
  return { under: open && did && waiting.took() < 10_000, status };
}
const now = (): string => (Date.now() / 1_000).toFixed(3);
// Docker prints a line for this container once it has sent the signal.
const signalled = async (id: string, since: string): Promise<boolean> => {
  const { code, out } = await exec("docker", ["events", "--since", since, "--until", now(), "--filter", `container=${id}`,
    "--filter", "event=kill"]);
  // A failed command prints too: its message is no sign.
  return code === 0 && out.includes(" container kill ");
};
const killContainer = async (service: string): Promise<() => Promise<boolean>> => {
  const id = await containerId(service);
  return async () => (await exec("docker", ["kill", id])).code === 0;
};
const sayUnder = (under: boolean): string => under ? "under way" : "NOT under way";

const logOf = async (id: string): Promise<string> => (await exec("docker", ["logs", id])).out;
const serviceLog = async (service: string): Promise<string> => logOf(await containerId(service));
const count = (log: string, part: string): number => log.split(part).length - 1;

const sayOpen = (open: boolean): string => `WebSocket ${open ? "open" : "NOT open"} before`;

// Postgres refuses the statement, which holds a private value, while all else is well.
async function cancelled(pair: Pair): Promise<[boolean, string]> {
  const waiting = await held(pair, TRIGGER);
  const { under, status } = await cutShort(waiting, async () =>
    (await psql("admin", `SELECT pg_cancel_backend(${waiting.pid});\n`)).out.trim() === "t");
  await waiting.done;
  await psql("admin", "DROP TRIGGER hold ON messages;\nDROP FUNCTION hold();\n");
  return [under && status >= 500, `${sayUnder(under)}, got ${status}`];
}

async function redisStopped(pair: Pair): Promise<[boolean, string]> {
  const open = await watching(pair);
  await set(["stop", "redis"]);
  const down = await readyzBecomes(503);
  const seen = await busy(pair);
  await set(["start", "redis"]);
  const back = await readyzBecomes(200);
  return [open && down === 503 && failing(seen) && back === 200,
    `${sayOpen(open)}, /readyz ${down}, ${BUSY} ${seen.join(" ")}, again ${back}`];
}

async function postgresStopped(pair: Pair): Promise<[boolean, string]> {
  const open = await watching(pair);
  await set(["stop", "postgres"]);
  const seen = await busy(pair);
  const down = await readyzBecomes(503);
  await set(["start", "postgres"]);
  await healthy("postgres");
  await backendAnew();
  const said = (await serviceLog("postgres")).includes("database system is shut down");
  return [open && down === 503 && failing(seen) && said,
    `${sayOpen(open)}, /readyz ${down}, ${BUSY} ${seen.join(" ")}, `
    + `${said ? "Postgres said it shut down" : "no shutdown line"}`];
}

async function postgresKilled(pair: Pair): Promise<[boolean, string]> {
  const waiting = await held(pair);
  const { under, status } = await cutShort(waiting, await killContainer("postgres"));
  const seen = await busy(pair);
  await set(["start", "postgres"]);
  await healthy("postgres");
  await backendAnew();
  return [under && (status >= 500 || status === 0) && failing(seen),
    `container killed with a message ${sayUnder(under)}: ${status}, then ${seen.join(" ")}`];
}

async function processKilled(pair: Pair): Promise<[boolean, string]> {
  const waiting = await held(pair);
  // The process id is one inside this run's own Postgres container.
  const { under, status } = await cutShort(waiting,
    async () => (await inside("postgres", ["sh", "-c", `kill -9 ${waiting.pid}`])).code === 0);
  await healthy("postgres");
  const back = await readyzBecomes(200);
  const kept = await call("GET", `/v1/friendships/${pair.friendship}/messages`, { key: pair.a.key });
  const log = await serviceLog("postgres");
  const crashed = log.includes("was terminated by signal 9");
  const named = log.includes("Failed process was running");
  return [under && status >= 500 && back === 200 && kept.status === 200 && crashed,
    `message ${sayUnder(under)} got ${status}, ${crashed ? "Postgres wrote of signal 9" : "no crash line"}, statement `
    + `${named ? "named" : "not named"}, data in place ${kept.status}`];
}

// The server has its signal once Docker says it sent it and the server takes no new request. Only then is the
// lock ended (or after about 5 s without both, so that the run goes on: the check is then red).
async function backendStopped(pair: Pair): Promise<[boolean, string]> {
  const id = await containerId("backend");
  const waiting = await held(pair);
  const open = waiting.open();
  const since = now();
  const stopped = set(["stop", "backend"]);
  stopped.catch(() => undefined);
  let deaf = false;
  for (let tries = 0; tries < 50 && !deaf; tries += 1) {
    deaf = await signalled(id, since) && (await call("GET", "/health")).status !== 200;
    if (!deaf) await sleep(100);
  }
  const under = open && deaf && waiting.open();
  await release();
  const { status } = await waiting.reply;
  await stopped;
  await waiting.done;
  const { State } = await inspect("backend");
  await set(["start", "backend"]);
  await healthy("backend");
  return [under && State.Status === "exited",
    `${State.Status}, exit ${State.ExitCode}, a message ${sayUnder(under)} after the signal got ${status}`];
}

async function backendKilled(pair: Pair): Promise<[boolean, string]> {
  const waiting = await held(pair);
  const { under, status } = await cutShort(waiting, await killContainer("backend"));
  await release();
  await waiting.done;
  await set(["start", "backend"]);
  await healthy("backend");
  return [under && status === 0,
    `killed, a message ${sayUnder(under)} got ${status === 0 ? "no answer" : status}`];
}

async function wrongSetting(): Promise<[boolean, string]> {
  // A container of its own: the log of the server's container stays.
  const result = await set(["run", "-T", "--no-deps", "-e", `ERASING=${mark("wrong setting", word("mkset"))}`, "backend"]);
  const said = result.out.includes("startup_failed");
  return [result.code !== 0 && said, `exit ${result.code}, ${said ? "startup_failed" : "another word or none"}`];
}

// A wrong database password, from the server's container over the network it uses.
async function refusedLogin(): Promise<[boolean, string]> {
  const wrong = mark("database password (wrong)", word("mkpass"));
  const probe = "const {Client}=require('pg');const u=new URL(process.env.DATABASE_URL);"
    + `u.password='${wrong}';const c=new Client(u.href);c.connect().then(()=>c.end(),(e)=>console.log(e.code))`; // pragma: allowlist secret
  const seen = (await inside("backend", ["node", "-e", probe])).out.trim();
  // What came back is not printed: it could hold the password.
  const ok = seen === "28P01";
  return [ok, ok ? "refused with 28P01" : "not refused with 28P01"];
}

type Written = Log & { id: string; state: string };
// Every container of the run, the stopped and the one-off ones too.
async function allLogs(): Promise<Written[]> {
  const asked = await exec("docker", ["ps", "-a", "--no-trunc", "--filter", `label=com.docker.compose.project=${project}`, "--format",
    "{{.ID}} {{.Label \"com.docker.compose.service\"}} {{.Label \"com.docker.compose.oneoff\"}} {{.State}}"]);
  if (asked.code !== 0) throw new Error("the containers of the run cannot be listed");
  return Promise.all(asked.out.trim().split("\n").filter(Boolean).map(async (row) => {
    const [id, service, oneOff, state] = row.split(" ");
    const read = await exec("docker", ["logs", id!]);
    if (read.code !== 0) throw new Error(`the log of ${service} cannot be read`);
    return { container: oneOff === "True" ? `${service} (one-off)` : service!, text: read.out, id: id!, state: state! };
  }));
}

// What each container must have written for the situations above.
const LINES: Record<string, string[]> = {
  postgres: ["database system is shut down", "was terminated by signal 9", "password authentication failed"],
  redis: ["Redis is now ready to exit"],
  backend: ['"route":"/v1/accounts","status":201', '"route":"/v1/friendships/:id/messages","status":201',
    '"status":401', '"status":503'],
  "backend (one-off)": ["startup_failed"],
};
// The first line of a start, and how many starts this run made of each container that stays.
const STARTS: Record<string, [string, number]> = {
  postgres: ["The files belonging to this database system", 3],
  redis: ["Redis is starting", 2],
  backend: ['{"commit":', 5],
};

async function search(before: Map<string, string>, logs: Written[]): Promise<void> {
  await check("all stopped before the logs were read", async () => [logs.every((one) => one.state === "exited"),
    logs.map((one) => `${one.container} ${one.state}`).join(", ")]);
  const find = (name: string): string => logs.find((one) => one.container === name)?.text ?? "";
  await check("each container wrote of the situations", async () => {
    const missing = Object.entries(LINES).flatMap(([name, parts]) =>
      parts.filter((part) => !find(name).includes(part)).map((part) => `${name} lacks ${part}`));
    return [missing.length === 0, missing.length === 0
      ? logs.map((one) => `${one.container} ${one.text.split("\n").length - 1} lines`).join(", ") : missing.join("; ")];
  });
  await check("nothing is lost from any log", async () => {
    const same = SERVICES.map((service) => logs.find((one) => one.container === service)?.id === before.get(service));
    const starts = Object.entries(STARTS).map(([name, [part, wanted]]) => [name, count(find(name), part), wanted] as const);
    const size = Math.max(...logs.map((one) => Buffer.byteLength(one.text)));
    return [same.every(Boolean) && starts.every(([, seen, wanted]) => seen === wanted) && size < ONE_FILE_HOLDS,
      `${same.every(Boolean) ? "the same containers as at the start" : "a container was made anew"}, starts in the logs: `
      + `${starts.map(([name, seen, wanted]) => `${name} ${seen} of ${wanted}`).join(", ")}; largest ${size} bytes of 10 MB a file`];
  });
  privateValues(logs);
  line(true, "push token", "left out: the server has none");
}

// One line per kind of private value: the secrets of the settings, and all that was marked.
function privateValues(logs: Written[]): void {
  for (const [name, value] of [["database admin password", values.YAARIAN_DB_ADMIN_PASSWORD!],
    ["database password", values.YAARIAN_DB_PASSWORD!], ["cursor secret", values.DISCOVERY_CURSOR_SECRET!],
    ["livekit secret", values.LIVEKIT_API_SECRET!]] as const) mark(name, value);
  const found = findMarks(marks, logs);
  for (const kind of new Set(marks.map((one) => one.kind))) {
    const here = found.filter((one) => one.kind === kind);
    line(here.length === 0, `no log holds the ${kind}`, here.length === 0
      ? `${marks.filter((one) => one.kind === kind).length} searched`
      : here.map((one) => `${one.container}: ${one.lines} lines`).join(", "));
  }
}

// The proof that the search can be red: a mark written into each container's own output is found.
async function plantMarks(): Promise<string> {
  const plant = word("mkplant");
  // Postgres and Redis write it themselves: their output may not be opened from outside. The server's may.
  await psql("admin", `DO $$ BEGIN RAISE LOG '${plant}'; END $$;\n`);
  await inside("redis", ["redis-cli", "EVAL", `redis.log(redis.LOG_WARNING, '${plant}')`, "0"]);
  await inside("backend", ["sh", "-c", `echo ${plant} > /proc/1/fd/1`]);
  return plant;
}
async function planted(plant: string, logs: Written[]): Promise<[boolean, string]> {
  const found = findMarks([{ kind: "planted", value: plant }], logs);
  return [SERVICES.every((service) => found.some((one) => one.container === service && one.lines === 1)),
    found.map((one) => `${one.container}: ${one.lines} lines`).join(", ") || "found nowhere"];
}

async function situations(): Promise<void> {
  const up = await set(["up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never"]);
  line(up.code === 0, "all three healthy in time", `exit ${up.code}`);
  // A failed start is where an address with its password would be written.
  if (up.code !== 0) return privateValues(await allLogs());
  const before = new Map(await Promise.all(SERVICES.map(async (service) =>
    [service, await containerId(service)] as const)));
  await check("all well", allWell);
  await check("a wrong database password", refusedLogin);
  // Each of the outages leaves its pair behind: a new one after Postgres lost its data.
  let pair: Pair | undefined;
  const fresh = async (): Promise<Pair> => {
    pair?.socket.socket.close();
    pair = await newPair();
    return pair;
  };
  await check("wrong requests", async () => wrongRequests(await fresh()));
  await check("a message cancelled in Postgres", async () => cancelled(pair!));
  await check("Redis stopped", async () => redisStopped(pair!));
  await check("Postgres stopped", async () => postgresStopped(pair!));
  await check("Postgres killed during a write", async () => postgresKilled(await fresh()));
  await check("a Postgres process killed with signal 9", async () => processKilled(await fresh()));
  await check("backend stopped with a request under way", async () => backendStopped(await fresh()));
  await check("backend killed with a request under way", async () => backendKilled(await fresh()));
  await check("a wrong setting is refused", wrongSetting);
  await check("all well again", allWell);
  pair?.socket.socket.close();
  // Nothing may be written after the last look: all is stopped, then every log is read once.
  const plant = await plantMarks();
  await set(["stop"]);
  const logs = await allLogs();
  await search(before, logs);
  await check("a planted mark is found", async () => planted(plant, logs));
}

await run("log proof", async () => {
  // The key is random here, so that it can be searched for.
  const key = word("mkapikey");
  mark("livekit key", key);
  if (await prepare({ LIVEKIT_API_KEY: key })) await situations();
});

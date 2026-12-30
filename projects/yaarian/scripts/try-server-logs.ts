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
const mark = (kind: string, value: string): string => {
  marks.push({ kind, value });
  return value;
};
// Letters only, as a bio or a handle may hold them: digits could be taken for a phone number.
const word = (prefix: string, length = 12): string =>
  prefix + Array.from({ length }, () => String.fromCharCode(97 + randomInt(26))).join("");
const address = (): string => `203.0.113.${randomInt(1, 255)}`;

const userAgent = mark("user agent", word("mkagent"));
const forwardedFor = mark("x-forwarded-for", address());
const forwarded = mark("forwarded", `for=${address()};by=${address()}`);
const COMMON = { "User-Agent": userAgent, "X-Forwarded-For": forwardedFor, Forwarded: forwarded, "Client-Version": "1.0.0" };

type Reply = { status: number; json: Record<string, unknown> };
type Call = { key?: string; body?: unknown; raw?: string; headers?: Record<string, string>; at?: number };

// The app's public HTTP interface. Status 0: no answer came.
async function call(method: string, path: string, { key, body, raw, headers, at = port }: Call = {}): Promise<Reply> {
  const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  try {
    const response = await fetch(`http://127.0.0.1:${at}${path}`, {
      method,
      headers: { ...COMMON, ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(sent === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: sent ?? null,
      signal: AbortSignal.timeout(20_000),
    });
    const text = await response.text();
    return { status: response.status, json: text.startsWith("{") ? JSON.parse(text) as Record<string, unknown> : {} };
  } catch {
    return { status: 0, json: {} };
  }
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
    const request = httpRequest({ host: "127.0.0.1", port, path: "/v1/events", agent: false, timeout: 10_000, headers: { ...COMMON,
      Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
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

type Person = { key: string; id: string; bio: string };
async function signUp(): Promise<Person> {
  const code = await invitationCode();
  const made = need(await call("POST", "/v1/accounts", { headers: { "Invitation-Code": code }, body: {
    installId: mark("install id", randomUUID()), clientVersion: "1.0.0", handle: mark("handle", word("zq", 10)),
    declaredAdult: true, acceptedTermsVersion: "2026-12-16" } }), 201, "sign-up");
  const key = mark("session key", String(made.json.sessionToken));
  const bio = mark("bio", word("mkbio"));
  need(await call("PUT", "/v1/me/profile", { key, body: { interests: ["chess"], languages: ["en"], bio } }), 200, "bio");
  return { key, id: String(made.json.accountId), bio };
}

type Pair = { a: Person; b: Person; friendship: string; message: string; socket: Events };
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
  return { a, b, friendship, message: String(message.json.id), socket };
}

async function allWell(): Promise<[boolean, string]> {
  const pair = await newPair();
  const { a, b } = pair;
  need(await call("GET", `/v1/profiles/${a.id}`, { key: b.key }), 200, "the other's profile");
  need(await call("GET", `/v1/friendships/${pair.friendship}/messages`, { key: b.key }), 200, "the chat");
  need(await call("POST", "/v1/reports", { key: b.key, body: { targetAccountId: a.id, context: "chat",
    category: "other", text: mark("report text", word("mkreport")), messageId: pair.message } }), 204, "report");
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
    query: (await call("GET", `/v1/friendships?${stray()}=${stray()}&key=${key}`, { key })).status,
    key: (await call("GET", "/v1/friendships", { key: wrongKey })).status,
    altered: (await call("GET", "/v1/friendships", { key: altered })).status,
    field: (await call("PUT", "/v1/me/profile", { key,
      body: { interests: [], languages: ["en"], [stray()]: stray() } })).status,
    used: (await call("POST", "/v1/accounts", { headers: { "Invitation-Code": marks.find((one) => one.kind === "invitation code")!.value },
      body: { installId: mark("install id", randomUUID()), clientVersion: "1.0.0",
        handle: mark("handle", word("zq", 10)), declaredAdult: true, acceptedTermsVersion: "2026-12-16" } })).status,
    webhook: (await call("POST", "/internal/livekit", { at: webhookPort, raw: `{"event":"${stray()}"}`,
      headers: { Authorization: stray(), "Content-Type": "application/webhook+json" } })).status,
    socketKey: (await upgrade(wrongKey, "")).status,
  };
  const broken = await upgrade(key, stray());
  const ok = seen.broken === 400 && seen.large === 413 && seen.path === 404 && seen.key === 401 && seen.altered === 401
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
  return [sent.status, read.status, opened.status];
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

// Holds every new message back, so that one is surely under way. It ends by itself, or with Postgres.
async function held(pair: Pair, seconds: number): Promise<{ reply: Promise<Reply>; pid: string; done: Promise<unknown> }> {
  const done = psql("admin", `BEGIN;\nLOCK TABLE messages IN EXCLUSIVE MODE;\nSELECT pg_sleep(${seconds});\nCOMMIT;\n`);
  await sleep(1_000);
  const reply = say(pair, pair.a, text());
  for (let tries = 0; tries < 10; tries += 1) {
    const pid = (await psql("admin", "SELECT pid FROM pg_stat_activity WHERE wait_event_type = 'Lock' "
      + `AND usename = '${ROLE}' AND query LIKE 'INSERT INTO messages%';\n`)).out.trim();
    if (/^[0-9]+$/.test(pid)) return { reply, pid, done };
  }
  throw new Error("no message was seen being written");
}

const logOf = async (id: string): Promise<string> => (await exec("docker", ["logs", id])).out;
const serviceLog = async (service: string): Promise<string> => logOf(await containerId(service));
const count = (log: string, part: string): number => log.split(part).length - 1;

async function redisStopped(pair: Pair): Promise<[boolean, string]> {
  await set(["stop", "redis"]);
  const down = await readyzBecomes(503);
  const seen = await busy(pair);
  await set(["start", "redis"]);
  const back = await readyzBecomes(200);
  return [down === 503 && failing(seen) && back === 200,
    `/readyz ${down}, message, chat, WebSocket ${seen.join(" ")}, again ${back}`];
}

async function postgresStopped(pair: Pair): Promise<[boolean, string]> {
  await set(["stop", "postgres"]);
  const seen = await busy(pair);
  const down = await readyzBecomes(503);
  await set(["start", "postgres"]);
  await healthy("postgres");
  await backendAnew();
  const said = (await serviceLog("postgres")).includes("database system is shut down");
  return [down === 503 && failing(seen) && said,
    `/readyz ${down}, message, chat, WebSocket ${seen.join(" ")}, ${said ? "Postgres said it shut down" : "no shutdown line"}`];
}

async function postgresKilled(pair: Pair): Promise<[boolean, string]> {
  const { reply } = await held(pair, 60);
  const killed = (await exec("docker", ["kill", await containerId("postgres")])).code === 0;
  const { status } = await reply;
  const seen = await busy(pair);
  await set(["start", "postgres"]);
  await healthy("postgres");
  await backendAnew();
  return [killed && (status >= 500 || status === 0) && failing(seen),
    `container killed while a message was being written: ${status}, then ${seen.join(" ")}`];
}

async function processKilled(pair: Pair): Promise<[boolean, string]> {
  const { reply, pid } = await held(pair, 60);
  // The process id is one inside this run's own Postgres container.
  await inside("postgres", ["sh", "-c", `kill -9 ${pid}`]);
  const { status } = await reply;
  await healthy("postgres");
  const back = await readyzBecomes(200);
  const kept = await call("GET", `/v1/friendships/${pair.friendship}/messages`, { key: pair.a.key });
  const log = await serviceLog("postgres");
  const crashed = log.includes("was terminated by signal 9");
  const named = log.includes("Failed process was running");
  return [status !== 201 && back === 200 && kept.status === 200 && crashed,
    `message ${status}, ${crashed ? "Postgres wrote of signal 9" : "no crash line"}, statement `
    + `${named ? "named" : "not named"}, data in place ${kept.status}`];
}

async function backendStopped(pair: Pair): Promise<[boolean, string]> {
  const { reply, done } = await held(pair, 8);
  await set(["stop", "backend"]);
  const { State } = await inspect("backend");
  const { status } = await reply;
  await done;
  await set(["start", "backend"]);
  await healthy("backend");
  return [State.Status === "exited", `${State.Status}, exit ${State.ExitCode}, the request under way got ${status}`];
}

async function backendKilled(pair: Pair): Promise<[boolean, string]> {
  const { reply, done } = await held(pair, 8);
  const killed = (await exec("docker", ["kill", await containerId("backend")])).code === 0;
  const { status } = await reply;
  await done;
  await set(["start", "backend"]);
  await healthy("backend");
  return [killed && status === 0, `killed, the request under way got ${status === 0 ? "no answer" : status}`];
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
  return [seen === "28P01", `refused with ${seen}`];
}

type Written = Log & { id: string };
// Every container of the run, the stopped and the one-off ones too.
async function allLogs(): Promise<Written[]> {
  const asked = await exec("docker", ["ps", "-a", "--no-trunc", "--filter", `label=com.docker.compose.project=${project}`, "--format",
    "{{.ID}} {{.Label \"com.docker.compose.service\"}} {{.Label \"com.docker.compose.oneoff\"}}"]);
  if (asked.code !== 0) throw new Error("the containers of the run cannot be listed");
  return Promise.all(asked.out.trim().split("\n").map(async (row) => {
    const [id, service, oneOff] = row.split(" ");
    const read = await exec("docker", ["logs", id!]);
    if (read.code !== 0) throw new Error(`the log of ${service} cannot be read`);
    return { container: oneOff === "True" ? `${service} (one-off)` : service!, text: read.out, id: id! };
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

async function search(before: Map<string, string>): Promise<void> {
  const logs = await allLogs();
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
  line(true, "push token", "left out: the server has none");
}

// The proof that the search can be red: a mark written into each container's own output is found.
async function planted(): Promise<[boolean, string]> {
  const plant = word("mkplant");
  // Postgres and Redis write it themselves: their output may not be opened from outside. The server's may.
  await psql("admin", `DO $$ BEGIN RAISE LOG '${plant}'; END $$;\n`);
  await inside("redis", ["redis-cli", "EVAL", `redis.log(redis.LOG_WARNING, '${plant}')`, "0"]);
  await inside("backend", ["sh", "-c", `echo ${plant} > /proc/1/fd/1`]);
  await sleep(1_000);
  const found = findMarks([{ kind: "planted", value: plant }], await allLogs());
  return [SERVICES.every((service) => found.some((one) => one.container === service && one.lines === 1)),
    found.map((one) => `${one.container}: ${one.lines} lines`).join(", ") || "found nowhere"];
}

async function situations(): Promise<void> {
  const up = await set(["up", "-d", "--wait", "--wait-timeout", "120", "--pull", "never"]);
  line(up.code === 0, "all three healthy in time", `exit ${up.code}`);
  if (up.code !== 0) return;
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
  await check("Redis stopped", async () => redisStopped(pair!));
  await check("Postgres stopped", async () => postgresStopped(pair!));
  await check("Postgres killed during a write", async () => postgresKilled(await fresh()));
  await check("a Postgres process killed with signal 9", async () => processKilled(await fresh()));
  await check("backend stopped with a request under way", async () => backendStopped(await fresh()));
  await check("backend killed with a request under way", async () => backendKilled(await fresh()));
  await check("a wrong setting is refused", wrongSetting);
  await check("all well again", allWell);
  pair?.socket.socket.close();
  secrets.push(...marks.map((one) => one.value));
  await search(before);
  await check("a planted mark is found", planted);
}

await run("log proof", async () => {
  // The key is random here, so that it can be searched for.
  const key = word("mkapikey");
  mark("livekit key", key);
  if (await prepare({ LIVEKIT_API_KEY: key })) await situations();
});

// People on my own set, through the public HTTP interface, and the staff command in a real terminal (as scripts/server-set.ts).
// What a run has to remember (session keys of made-up people) lies in people.json here, private. Usage:
//   node people.mjs pair                two people, friends, one message each way; keeps a spare code
//   node people.mjs report <a|b> <category>   that person reports the other one
//   node people.mjs try <server|door>   what a phone does, with the statuses only; `door` goes through the front door
//   node people.mjs staff <steps.json>  the staff command with the steps, prints the screen without codes
import { spawn } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const letters = (prefix, n) => prefix + Array.from({ length: n }, () => String.fromCharCode(97 + randomInt(26))).join("");
const store = at("people.json");
const read = () => JSON.parse(readFileSync(store, "utf8"));
const keep = (value) => writeFileSync(store, JSON.stringify(value), { mode: 0o600 });

function call(method, path, { key, body, headers, where = "server" } = {}) {
  const door = where === "door";
  const sent = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve) => {
    const none = (error) => resolve({ status: 0, json: { error: error?.code ?? "timeout" } });
    const request = (door ? https : http).request({ host: "127.0.0.1", port: door ? 27795 : 27792, method, path, agent: false,
      timeout: 20_000, ...(door ? { servername: "door-rev2-o.test", rejectUnauthorized: false } : {}),
      headers: { "Client-Version": "1.0.0", ...(door ? { Host: "door-rev2-o.test" } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(sent === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(sent) }), ...headers } },
    (response) => {
      let text = "";
      response.on("data", (chunk) => { text += chunk; });
      response.on("end", () => {
        let json = {};
        try { json = JSON.parse(text); } catch { json = {}; }
        resolve({ status: response.statusCode, json });
      });
    });
    request.on("timeout", () => request.destroy());
    request.on("error", none);
    request.end(sent);
  });
}
const need = (reply, status, what) => {
  if (reply.status !== status) throw new Error(`${what}: ${reply.status} ${reply.json.error ?? ""}`);
  return reply.json;
};

// The guide's own command, word for word but for project, file and the compose file with the database in memory.
const STAFF = `env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV='${at("yaarian/server.env")}' docker compose -p yaarian-guide-rev2-o `
  + `--env-file '${at("yaarian/server.env")}' -f '${at("set/docker-compose.yml")}' exec -e STAFF_NAME=s1 backend node dist/staff/main.js`;
function staff(steps) {
  return new Promise((resolve) => {
    const child = spawn("script", ["-qec", STAFF, "/dev/null"], { env: { PATH: process.env.PATH, HOME: process.env.HOME, TERM: "xterm" } });
    let out = "", from = 0, step = 0;
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    const next = () => {
      const one = steps[step];
      const found = one ? out.indexOf(one.once, from) : -1;
      if (found < 0) return;
      step += 1;
      from = found + one.once.length;
      child.stdin.write(one.send);
    };
    child.stdout.on("data", (chunk) => { out += chunk; next(); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, step, all: steps.length }); });
  });
}
async function code() {
  const { out, code: ended } = await staff([{ once: "q leave", send: "3\r" }, { once: "(yes/no) ", send: "no\r" },
    { once: "Type new to do it", send: "new\r" }, { once: "written it down: ", send: "\r" }, { once: "q leave", send: "q\r" }]);
  const found = /Invitation code \(valid \d+ days\):\s*([0-9A-Z -]+)/.exec(out)?.[1]?.replace(/[^0-9A-Z]/g, "") ?? "";
  if (found.length !== 16) throw new Error(`no code; exit ${ended}`);
  return found;
}
const register = (invitation, where) => call("POST", "/v1/accounts", { where, headers: { "Invitation-Code": invitation },
  body: { installId: randomUUID(), clientVersion: "1.0.0", handle: letters("zq", 10), declaredAdult: true, acceptedTermsVersion: "2026-12-16" } });
async function person() {
  const made = need(await register(await code()), 201, "sign-up");
  const key = made.sessionToken;
  need(await call("PUT", "/v1/me/profile", { key, body: { interests: ["chess"], languages: ["en"], bio: letters("bio", 8) } }), 200, "bio");
  return { key, id: made.accountId };
}
const say = (friendship, key, where) => call("POST", `/v1/friendships/${friendship}/messages`,
  { key, where, body: { friendshipId: friendship, text: letters("text", 8) } });
const reportOn = (from, to, category, where) => call("POST", "/v1/reports",
  { key: from.key, where, body: { targetAccountId: to.id, context: "profile", category, text: letters("report", 8) } });

const [what, arg, more] = process.argv.slice(2);
if (what === "pair") {
  const a = await person(), b = await person();
  const asked = need(await call("POST", "/v1/friend-requests", { key: a.key, body: { to: b.id, introPromptId: "say_salaam" } }), 201, "request");
  const accepted = need(await call("POST", `/v1/friend-requests/${asked.id}/actions`, { key: b.key, body: { requestId: asked.id, action: "accept" } }), 200, "accept");
  const friendship = accepted.friendship.id;
  need(await say(friendship, a.key), 201, "message");
  need(await say(friendship, b.key), 201, "message back");
  keep({ a, b, friendship, spare: await code() });
  console.log("two people, friends, one message each way, one spare code");
} else if (what === "report") {
  const { a, b } = read();
  const sent = arg === "a" ? await reportOn(a, b, more) : await reportOn(b, a, more);
  console.log("report", sent.status, sent.json.error ?? "");
} else if (what === "try") {
  // The sign-up uses the spare code only while Redis is down: then it is refused before the code is looked at.
  const { a, b, friendship, spare } = read();
  const asA = (method, path, body) => call(method, path, { key: a.key, where: arg, body });
  const seen = {
    healthz: await call("GET", "/healthz", { where: arg }),
    friends: await asA("GET", "/v1/friendships"),
    requests: await asA("GET", "/v1/friend-requests"),
    chat: await asA("GET", `/v1/friendships/${friendship}/messages`),
    send: await say(friendship, a.key, arg),
    browse: await asA("GET", "/v1/discovery?languages=en&limit=5"),
    profile: await asA("GET", `/v1/profiles/${b.id}`),
    status: await asA("GET", "/v1/account/status"),
    ...(more === "all" ? { report: await reportOn(a, b, "other", arg), signup: await register(spare, arg) } : {}),
  };
  console.log(Object.entries(seen).map(([name, one]) => `${name} ${one.status}${one.json.error ? ` ${one.json.error}` : ""}`).join(", "));
} else if (what === "staff") {
  const { out, code: ended, step, all } = await staff(JSON.parse(readFileSync(arg, "utf8")));
  // eslint-disable-next-line no-control-regex
  console.log(out.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "\n").replace(/\r/g, "").replace(/\n{2,}/g, "\n"));
  console.log(`steps taken ${step} of ${all}; exit ${ended}`);
}

// Question 1 and half of 2: the real server (src/index.ts) on a world of living and ended people side by side, first with
// ERASING=off, then chats, then all. What changed in each run is written table by table, with names in place of ids.
// @ts-nocheck
import { spawn, spawnSync } from "node:child_process";
import { buildApp } from "@src/app.js";
import { createInvitation } from "@src/auth/invitations.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend";
const MINE = "/yaarian_t052sw2o_test";
let suite, app, people, sql;
const names = new Map();
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  const url = new URL(suite.config.DATABASE_URL);
  if (url.port !== "5433" || url.pathname !== MINE || !url.searchParams.get("options")?.includes("suite_")) throw new Error("not my database");
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
  sql = async (text, values = []) => (await suite.pool.query(text, values)).rows;
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const ok = async (reply, code) => { const r = await reply; if (r.statusCode !== code) throw new Error(`${r.statusCode} ${r.body}`); return r; };
async function person(name) {
  const p = await people.person();
  names.set(p.accountId, name);
  await sql(`UPDATE accounts SET bio = $2, interests = '{music}', languages = '{en,ur}', profile_set = true,
    quiet_hours = '{"startMinute":60,"endMinute":120}' WHERE id = $1`, [p.accountId, `bio-of-${name}`]);
  return p;
}
// Friends with messages of their own words, both consents, and a declined call.
// The helper of the suite takes any row of the pair; for a pair that was friends before, the open one is meant.
async function enabledAgain(a, b) {
  const { id: request } = await people.askFriend(a, b);
  await ok(people.send("POST", `/v1/friend-requests/${request}/actions`, b, { requestId: request, action: "accept" }), 200);
  const [{ id }] = await sql(`UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE account_a = $1 AND account_b = $2
    AND removed_at IS NULL RETURNING id`, [a.accountId, b.accountId].sort());
  for (const one of [a, b]) await people.send("POST", `/v1/friendships/${id}/messages`, one, { friendshipId: id, text: "hello" });
  for (const one of [a, b]) await ok(people.send("PUT", `/v1/friendships/${id}/call-consent`, one, { friendshipId: id, enabled: true }), 200);
  return id;
}
async function friends(a, b, name) {
  const id = name === "again-new" ? await enabledAgain(a, b) : await people.enabled(a, b);
  names.set(id, `f:${name}`);
  await sql("UPDATE messages SET text = $2 WHERE friendship_id = $1", [id, `words-of-${name}`]);
  const call = (await ok(people.send("POST", "/v1/calls", a, { friendshipId: id }), 201)).json().id;
  await ok(people.action(b, call, "decline"), 200);
  names.set(call, `c:${name}`);
  return { id, call };
}
const ago = (hours) => `now() - interval '${hours} hours'`;
const endPair = (f, hours) => sql(`UPDATE friendships SET removed_at = ${ago(hours)} WHERE id = $1`, [f.id]);
async function deleted(p, hours) {
  await ok(people.send("DELETE", "/v1/account", p), 200);
  await sql(`UPDATE accounts SET closed_at = ${ago(hours)} WHERE id = $1 AND closed_at IS NOT NULL`, [p.accountId]);
  await sql(`UPDATE account_erasures SET asked_at = ${ago(hours)}, due_at = ${ago(hours - 720)},
    sign_in_kept_until = ${ago(hours - 24)} WHERE account_id = $1`, [p.accountId]);
}
const suspended = (p, hours) => sql(`UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1`, [p.accountId])
  .then(() => sql(`ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at`))
  .then(() => sql(`UPDATE accounts SET barred_at = ${ago(hours)} WHERE id = $1`, [p.accountId]))
  .then(() => sql(`ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at`));
const oldRequests = (p, hours) => sql(`UPDATE friend_requests SET created_at = ${ago(hours + 336)}, expires_at = ${ago(hours)}
  WHERE sender = $1 OR recipient = $1`, [p.accountId]);
async function request(a, b, name, status, hours) {
  const id = `fr_${name}`;
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    VALUES ($1, $2, $3, 'new_here', $4, ${ago(hours + 336)}, ${ago(hours)})`, [id, a.accountId, b.accountId, status]);
}

const swap = (text) => { let out = text; for (const [id, name] of names) out = out.replaceAll(id, `<${name}>`); return out; };
async function snapshot() {
  const tables = (await sql("SELECT tablename AS t FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1")).map((r) => r.t);
  const all = {};
  for (const t of tables) all[t] = (await sql(`SELECT to_jsonb(x) AS row FROM ${t} x`)).map(({ row }) => row);
  return all;
}
const KEYS = { accounts: ["id"], friendships: ["id"], messages: ["id"], calls: ["id"], call_participants: ["call_id", "account_id"], consents: ["friendship_id", "account_id"],
  consent_owners: ["friendship_id", "account_id"], pair_notice: ["friendship_id"], friend_requests: ["id"], account_erasures: ["account_id"], reports: ["id"] };
function changes(before, after) {
  const out = [];
  for (const t of Object.keys(after)) {
    const key = (row) => swap((KEYS[t] ?? Object.keys(row)).map((k) => JSON.stringify(row[k])).join(","));
    const was = new Map(before[t].map((r) => [key(r), r])), is = new Map(after[t].map((r) => [key(r), r]));
    for (const [k, r] of was) {
      const now = is.get(k);
      if (!now) { out.push(`${t} GONE ${k}${t === "messages" ? ` ${r.text}` : ""}`); continue; }
      const cols = Object.keys(r).filter((c) => JSON.stringify(r[c]) !== JSON.stringify(now[c]));
      if (cols.length) out.push(`${t} CHANGED ${k}: ${cols.map((c) => `${c}=${/_at$|^line$/.test(c) && now[c] ? "(a time)" : JSON.stringify(now[c])}`).join(" ")}`);
    }
    for (const k of is.keys()) if (!was.has(k)) out.push(`${t} NEW ${k}`);
  }
  return out.sort();
}

async function serve(erasing, seconds) {
  const lines = [];
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { cwd: BACKEND, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL,
      LIVEKIT_URL: "ws://127.0.0.1:9", PORT: "0", CONSENT_ERA: "1", ERASING: erasing } });
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => lines.push(...String(d).trim().split("\n")));
  const exited = new Promise((r) => child.once("exit", r));
  try {
    await vi.waitFor(() => expect(lines.join()).toContain('"commit"'), { timeout: 60_000, interval: 100 });
    await new Promise((r) => setTimeout(r, seconds * 1000));
    const asked = performance.now();
    child.kill("SIGTERM");
    const code = await exited;
    return { code, stopMs: Math.round(performance.now() - asked), words: [...new Set(lines)] };
  } finally { child.kill("SIGKILL"); }
}

function command(erasing, ...args) {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", ...args], { cwd: BACKEND, encoding: "utf8", timeout: 60_000,
    env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL, ERASING: erasing } });
  console.log(`$ ERASING=${erasing} erase ${args.join(" ")} -> ${r.status}\n${r.stdout}${r.stderr}`);
}

it("the real server: off, chats, all", async () => {
  const P = {};
  for (const n of ["alive1", "alive2", "alive3", "alive4", "day1", "day2", "goneDay", "goneDayFriend", "blocker", "blocked",
    "deleted29", "friendOfDeleted", "askedWhileBarred", "friendOfAsked", "barred", "friendOfBarred", "replaced", "friendOfReplaced",
    "deleted10", "friendOf10", "again1", "again2", "heldDeleted", "friendOfHeld", "codeDeleted", "deleted27", "both1", "both2"]) P[n] = await person(n);
  const F = {};
  const pair = async (a, b) => { F[`${a}+${b}`] = await friends(P[a], P[b], `${a}+${b}`); return F[`${a}+${b}`]; };
  // People who are still there.
  await pair("alive1", "alive2");
  await pair("alive1", "alive3");
  // Ended for a day only.
  await endPair(await pair("day1", "day2"), 24);
  await pair("goneDay", "goneDayFriend"); await deleted(P.goneDay, 24);
  // A block between two living people, 72 hours ago, with a report of each kind first.
  const bb = await pair("blocker", "blocked");
  const [m] = await sql("SELECT id FROM messages WHERE friendship_id = $1 AND sender = $2", [bb.id, P.blocked.accountId]);
  await ok(people.send("POST", "/v1/reports", P.blocker, { targetAccountId: P.blocked.accountId, category: "other", context: "chat", messageId: m.id }), 204);
  await ok(people.send("POST", "/v1/reports", P.blocker, { targetAccountId: P.blocked.accountId, category: "other", context: "call", callId: bb.call }), 204);
  await ok(people.block(P.blocker, P.blocked), 204); await endPair(bb, 72);
  // Deleted 29 days ago: a friend who is alive and has a friend of their own.
  await pair("deleted29", "friendOfDeleted"); await pair("friendOfDeleted", "alive4");
  await ok(people.send("POST", "/v1/reports", P.friendOfDeleted, { targetAccountId: P.deleted29.accountId, category: "other", context: "profile" }), 204);
  await ok(people.block(P.deleted29, P.alive3), 204);
  await deleted(P.deleted29, 29 * 24); await oldRequests(P.deleted29, 370);
  // Suspended, and deleted by its person while suspended.
  await pair("askedWhileBarred", "friendOfAsked"); await suspended(P.askedWhileBarred, 800);
  await deleted(P.askedWhileBarred, 29 * 24); await oldRequests(P.askedWhileBarred, 370);
  // Suspended for 800 hours, not deleted.
  await pair("barred", "friendOfBarred"); await suspended(P.barred, 800);
  // Replaced by a new account of the same phone, 29 days ago.
  await pair("replaced", "friendOfReplaced");
  const reply = await (await people.closing(P.replaced, "the_new_one"))();
  if (reply.statusCode !== 201) throw new Error(reply.body);
  names.set(reply.json().accountId, "newOfReplaced");
  await sql(`UPDATE accounts SET closed_at = ${ago(29 * 24)} WHERE id = $1`, [P.replaced.accountId]); await oldRequests(P.replaced, 370);
  // Deleted 10 days ago.
  await pair("deleted10", "friendOf10"); await deleted(P.deleted10, 240);
  // Ended 72 hours ago and friends again since.
  await endPair(await pair("again1", "again2"), 72);
  names.set(F["again1+again2"].id, "f:again-old"); names.set(F["again1+again2"].call, "c:again-old");
  F.new = await friends(P.again1, P.again2, "again-new");
  await sql("UPDATE messages SET text = 'words-of-again-old' WHERE friendship_id = $1", [F["again1+again2"].id]);
  // Deleted 29 days ago, with a call that open room work holds.
  const held = await pair("heldDeleted", "friendOfHeld"); await deleted(P.heldDeleted, 29 * 24); await oldRequests(P.heldDeleted, 370);
  await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, received_at, retry_at)
    VALUES ('ev_held', 'participant_joined', 0, $1, 'RM_x', 'ident', 'PA_x', ${ago(2)}, now() + interval '1 day')`, [held.call]);
  // Deleted 29 days ago, and staff made a linked code that is still good.
  await deleted(P.codeDeleted, 29 * 24);
  await sql(`INSERT INTO invitations (code_hash, expires_at, after_account_id) VALUES (repeat('a', 64), now() + interval '5 days', $1)`, [P.codeDeleted.accountId]);
  // Deleted 27 days ago: the profile is not due yet.
  await deleted(P.deleted27, 27 * 24);
  // Two friends who both deleted, 29 days and 3 days ago.
  await pair("both1", "both2"); await deleted(P.both1, 29 * 24); await deleted(P.both2, 72); await oldRequests(P.both1, 370);
  // Requests of living people: every outcome, long after, and just before the 48 hours.
  for (const [status, hours] of [["declined", 60], ["accepted", 60], ["expired", 60], ["cancelled", 60], ["declined", 47], ["expired", 47], ["pending", -100]]) {
    await request(P.alive3, P.alive4, `${status}_${hours}`, status, hours);
  }
  await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");

  const start = await snapshot();
  const off = await serve("off", 63);
  const afterOff = await snapshot();
  console.log("OFF", JSON.stringify(off), "\n" + changes(start, afterOff).join("\n"));
  const chats = await serve("chats", 63);
  const afterChats = await snapshot();
  console.log("CHATS", JSON.stringify(chats), "\n" + changes(afterOff, afterChats).join("\n"));
  command("chats", "check"); command("chats", "dry-run");
  const all = await serve("all", 125);
  command("all", "check"); command("all", "dry-run");
  const afterAll = await snapshot();
  const diff = changes(afterChats, afterAll);
  console.log("ALL", JSON.stringify(all), "\n" + diff.join("\n"));

  // What is left of each deleted person, table by table: every row that names the id, and the person's own words.
  for (const n of ["deleted29", "askedWhileBarred", "replaced", "heldDeleted", "codeDeleted", "both1", "both2", "deleted10", "deleted27", "goneDay"]) {
    const left = [];
    for (const [t, rows] of Object.entries(afterAll)) for (const r of rows) {
      const text = JSON.stringify(r);
      if (text.includes(P[n].accountId)) left.push(`${t} ${t === "accounts" ? swap(text) : swap(text).slice(0, 260)}`);
      else if (text.includes(`bio-of-${n}"`) || new RegExp(`words-of-(${n}\\+|[^"]*\\+${n}")`).test(text)) left.push(`${t} WORDS ${swap(text).slice(0, 200)}`);
    }
    console.log(`LEFT OF ${n}\n  ${left.join("\n  ")}`);
  }
  // Nothing of those who are still there, or who ended a day ago, may have changed.
  const safe = ["alive1", "alive2", "alive3", "alive4", "day1", "day2", "goneDay", "goneDayFriend", "barred", "friendOfBarred", "again-new", "friendOfDeleted+alive4", "newOfReplaced"];
  const harmed = diff.filter((line) => safe.some((s) => line.includes(`<${s}>`) || line.includes(`:${s}>`) || line.includes(`:${s}+`) || line.includes(`+${s}>`)))
    .filter((line) => !/^friend_requests GONE "fr_/.test(line));
  console.log("HARMED", JSON.stringify(harmed, null, 1));
  console.log("LINE of alive accounts", JSON.stringify(afterAll.accounts.filter((a) => a.erased_at).map((a) => names.get(a.id))));
  expect(harmed).toEqual([]);
  expect([off.code, chats.code, all.code]).toEqual([0, 0, 0]);
});

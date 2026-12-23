// Review scratch, PR #175: (A) 022 -> 024 while an old process (requests and maintenance) runs, with a lock-order trace of every
// transaction; (B) 021 -> 024 with one call transaction open.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { idleMedia, PairLockScenario } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { createAppPool } from "../../projects/yaarian/services/backend/src/app.js";

const suite = await isolatedDatabase();
const scenario = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true } as never);
const setup = scenario.role("setup");
const traces = new Map<string, number>();
const patched = new WeakSet<object>();
const connect = setup.pool.connect.bind(setup.pool) as () => Promise<any>;
(setup.pool as any).connect = async (cb?: unknown) => {
  if (cb) return (connect as any)(cb);
  const client = await connect();
  if (!patched.has(client)) {
    patched.add(client);
    const query = client.query.bind(client);
    let tx: string[] | undefined;
    client.query = (request: any, ...rest: any[]) => {
      const text = (typeof request === "string" ? request : request.text ?? "").replace(/\s+/g, " ").trim();
      if (/^BEGIN/.test(text)) tx = [];
      else if (/^(COMMIT|ROLLBACK)/.test(text)) { if (tx) { const k = tx.join(" > "); traces.set(k, (traces.get(k) ?? 0) + 1); } tx = undefined; }
      else if (tx) {
        const write = /\b(?:INSERT INTO|UPDATE|DELETE FROM) (blocks|friend_requests|friendships)\b/.exec(text);
        if (/\b(?:FROM|JOIN|UPDATE|INTO) accounts\b/.test(text)) tx.push("accounts");
        if (write) tx.push(`W:${write[1]}`);
      }
      return query(request, ...rest);
    };
  }
  return client;
};

const app = buildApp({ config: { ...suite.config, CONSENT_V3_ENABLED: true, LIVEKIT_WEBHOOK_ENABLED: false } as never, pool: setup.pool,
  redisPrefix: suite.redisPrefix, media: idleMedia, maintenance: true, push: { standard: async () => undefined, voip: async () => undefined } });
const logs: string[] = [];
await app.ready();
const role = { ...setup, app };
const send = (method: any, url: string, user?: any, payload?: object) => scenario.send(role, method, url, user, payload);

const downgrade = async () => {
  await suite.pool.query(`BEGIN; LOCK TABLE accounts IN ACCESS EXCLUSIVE MODE; DROP INDEX blocks_by_target, friend_requests_by_sender, friend_requests_by_recipient, friendships_by_account_b;
    ALTER TABLE accounts DROP COLUMN created_at; DELETE FROM schema_migrations WHERE filename >= '023'; COMMIT`);
};
const migrator = createAppPool(suite.config.DATABASE_URL, 2);
const statuses = new Map<string, number>();
const note = (what: string, r: { statusCode: number }) => { const k = `${what} ${r.statusCode}`; statuses.set(k, (statuses.get(k) ?? 0) + 1); return r as any; };
const ROUNDS = 6;
try {
  for (let round = 0; round < ROUNDS; round++) {
    const users = await scenario.users(16);
    const enabled = await Promise.all([0, 2, 4].map((i) => scenario.callEnabled(users[i]!, users[i + 1]!)));
    await downgrade();
    let stop = false;
    let done = 0;
    const jobs = [
      ...enabled.map((id, i) => async (n: number) => {
        const [a, b] = [users[i * 2]!, users[i * 2 + 1]!];
        if (n < 5) note("call", await send("POST", "/v1/calls", a, { friendshipId: id }));
        note("consent", await send("PUT", `/v1/friendships/${id}/call-consent`, b, { friendshipId: id, enabled: n % 2 === 0 }));
        if (n < 25) note("chat", await send("POST", `/v1/friendships/${id}/messages`, a, { friendshipId: id, text: "x" }));
        note("friends", await send("GET", "/v1/friendships", a));
      }),
      ...[6, 8, 10].map((i) => async (n: number) => {
        const [a, b] = [users[i]!, users[i + 1]!];
        note("profile", await send("PUT", "/v1/me/profile", a, { interests: [], languages: ["en"] }));
        if (n >= 9) return;
        const r = note("request", await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" }));
        if (r.statusCode === 201) {
          const id = r.json().id;
          note(n === 8 ? "accept" : "cancel", await send("POST", `/v1/friend-requests/${id}/actions`, n === 8 ? b : a, { requestId: id, action: n === 8 ? "accept" : "cancel" }));
        }
      }),
      async (n: number) => { // blocks (block is not rate limited): each user blocks the next ones in both orders
        const a = users[12 + (n % 4)]!, b = users[(n * 5 + round) % 12]!;
        if (n < 40 && n % 8 === 0) note("block", await send("POST", "/v1/blocks", a, { accountId: b.accountId }));
        await new Promise((r) => setTimeout(r, 5));
        if (n < 2) note("register", await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `r${randomUUID().replace(/[^a-f]/g, "")}`.slice(0, 18),
          clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }));
      },
    ];
    const traffic = jobs.map(async (job) => { for (let n = 0; !stop; n++) { await job(n); done++; } });
    await new Promise((r) => setTimeout(r, 150));
    const before = done, started = Date.now();
    const migrated = await migrate(migrator).then(() => "ok", (e) => e.code ?? e.message);
    const ms = Date.now() - started, during = done - before;
    await new Promise((r) => setTimeout(r, 1200)); // at least one maintenance tick
    stop = true;
    await Promise.all(traffic);
    console.log(`A round ${round}: 022->024 ${migrated} in ${ms} ms, ${during} jobs finished meanwhile`);
  }
  console.log("A statuses", Object.fromEntries([...statuses].sort()));
  console.log("A transaction traces (accounts reads and social writes, in order):");
  for (const [k, n] of [...traces].filter(([k]) => k.includes("W:")).sort((x, y) => y[1] - x[1])) {
    const parts = k.split(" > "), write = parts.findIndex((p) => p.startsWith("W:"));
    const unsafe = !parts.slice(0, write).includes("accounts") && parts.slice(write).includes("accounts");
    console.log(`  ${unsafe ? "CYCLE POSSIBLE" : "ok"} x${n}  ${k.slice(0, 160)}`);
  }

  // (B) from 021, with the lock order of a call transaction: accounts (plain read) first, then calls FOR UPDATE.
  const schema = `${suite.redisPrefix}_old`;
  const url = new URL(suite.config.DATABASE_URL);
  url.searchParams.set("options", `-c search_path=${schema}`);
  await suite.pool.query(`CREATE SCHEMA ${schema}`);
  const old = createAppPool(url.href, 4);
  try {
    await old.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    const directory = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
    for (const file of (await readdir(directory)).sort().filter((f) => f < "022")) {
      await old.query(await readFile(new URL(file, directory), "utf8"));
      await old.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    const call = await old.connect();
    await call.query("BEGIN");
    await call.query("SELECT lock_seq FROM accounts WHERE id = 'x'");
    const migrating = migrate(old).then(() => "ok", (e) => e.code ?? e.message);
    for (;;) {
      const waiting = await old.query("SELECT 1 FROM pg_locks WHERE relation = 'accounts'::regclass AND NOT granted AND mode = 'AccessExclusiveLock'");
      if (waiting.rowCount) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const request = await call.query("SELECT * FROM calls WHERE state IN ('ringing','accepted') ORDER BY id FOR UPDATE").then(() => "ok", (e: any) => e.code);
    await call.query("ROLLBACK");
    call.release();
    console.log(`B 021->024 with an open call transaction: migration ${await migrating}, request ${request}`);
    console.log(`B restart after the old transaction ended: ${await migrate(old).then(() => "ok", (e) => e.code)}`);
  } finally {
    await old.end();
    await suite.pool.query(`DROP SCHEMA ${schema} CASCADE`);
  }
} finally {
  await app.close();
  await migrator.end();
  await scenario.finish();
  await suite.close();
  if (logs.length) console.log(logs);
}
process.exit(0);

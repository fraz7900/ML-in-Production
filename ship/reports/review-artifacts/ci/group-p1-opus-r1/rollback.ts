// Review scratch: 025 database with friend calls -> migrations 026-028 of the group -> the server of 50b8f35e on the result.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

import { buildApp as buildOld } from "./app.js";
import { readConfig } from "./config.js";
import { migrate as migrateOld } from "./db.js";
import { roomStub } from "./test-room-media.js";

const NEW = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/services/backend/src";
const { migrate: migrateNew } = await import(`${NEW}/db.ts`) as { migrate: typeof migrateOld };
const { buildApp: buildNew } = await import(`${NEW}/app.ts`) as { buildApp: typeof buildOld };
const { readConfig: readNewConfig } = await import(`${NEW}/config.ts`) as { readConfig: typeof readConfig };

const PORT = "39871";
const schema = `gp1_rollback_${randomBytes(6).toString("hex")}`;
const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
url.pathname = "/yaarian_t009_test";
const owner = new Pool({ connectionString: url.href });
await owner.query(`CREATE SCHEMA ${schema}`);
url.searchParams.set("options", `-c search_path=${schema}`);
const pool = new Pool({ connectionString: url.href });
const env = { DEPLOY_ENV: "test", DATABASE_URL: url.href, CALL_RING_TIMEOUT_SECONDS: "2" };
const say = (label: string, value: unknown) => console.log(`${label}: ${JSON.stringify(value)}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const sql = async (text: string, args: unknown[] = []) => (await pool.query(text, args)).rows as Array<Record<string, unknown>>;
type App = ReturnType<typeof buildOld>;
interface User { id: string; auth: string }

async function user(app: App, handle: string): Promise<User> {
  const res = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle,
    clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  const body = res.json() as { accountId?: string; account?: { id: string }; sessionToken?: string; token?: string };
  const id = (await sql("SELECT id FROM accounts WHERE handle = $1", [handle]))[0]!.id as string;
  const token = body.sessionToken ?? body.token;
  if (!token) throw new Error(`no token: ${res.statusCode} ${Object.keys(body).join()}`);
  return { id, auth: `Bearer ${token}` };
}
async function befriend(a: User, b: User): Promise<string> {
  const id = newOpaqueId("fshp");
  const [x, y] = [a.id, b.id].sort();
  await sql("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,clock_timestamp(),clock_timestamp())", [id, x, y]);
  await sql("INSERT INTO consents (friendship_id, account_id) VALUES ($1,$2),($1,$3)", [id, x, y]);
  return id;
}
const ring = (app: App, me: User, friendshipId: string) =>
  app.inject({ method: "POST", url: "/v1/calls", headers: { authorization: me.auth }, payload: { friendshipId } });
const act = (app: App, me: User, callId: string, action: string) =>
  app.inject({ method: "POST", url: `/v1/calls/${callId}/actions`, headers: { authorization: me.auth }, payload: { callId, action } });
const get = (app: App, me: User, callId: string) =>
  app.inject({ method: "GET", url: `/v1/calls/${callId}`, headers: { authorization: me.auth } });
const token = (app: App, me: User, callId: string) =>
  app.inject({ method: "POST", url: `/v1/calls/${callId}/token`, headers: { authorization: me.auth } });
const short = (r: { statusCode: number; body: string }) => {
  const body = r.body ? r.json() as Record<string, unknown> : {};
  return [r.statusCode, body.error ?? body.state ?? (body.token ? "token" : "")];
};
const logs: string[] = [];
const make = (build: typeof buildOld, read: typeof readConfig, maintenance: boolean) => build({ config: read(env), media: roomStub().media,
  redisPrefix: schema, maintenance, log: (line) => logs.push(line), push: { standard: async () => undefined, voip: async () => undefined } });

try {
  await migrateOld(pool);
  say("migrations before", (await sql("SELECT max(filename) AS last, count(*)::int AS n FROM schema_migrations"))[0]);
  const old = make(buildOld, readConfig, false);
  await old.ready();
  const tag = randomBytes(3).toString("hex");
  const [a, b, c, d, e, f] = await Promise.all("abcdef".split("").map((n) => user(old, `gp_${n}_${tag}`))) as [User, User, User, User, User, User];
  const [ab, ac, de, df] = [await befriend(a, b), await befriend(a, c), await befriend(d, e), await befriend(d, f)];
  // Old server: a's accepted call with b, then c rings a. The old schema allows both to live.
  const first = (await ring(old, a, ab)).json() as { id: string };
  say("old/025 accept", short(await act(old, b, first.id, "accept")));
  const second = (await ring(old, c, ac)).json() as { id: string };
  // An ended, a declined and a cancelled call.
  const done = (await ring(old, d, de)).json() as { id: string };
  say("old/025 decline", short(await act(old, e, done.id, "decline")));
  say("live before", await sql("SELECT state, count(*)::int AS n FROM calls GROUP BY state ORDER BY state"));
  await old.close();

  await migrateNew(pool);
  say("migrations after", (await sql("SELECT max(filename) AS last, count(*)::int AS n FROM schema_migrations"))[0]);
  say("calls after", await sql("SELECT kind, state, end_kind, ended_at IS NOT NULL AS ended_at FROM calls ORDER BY state"));
  say("switches", await sql("SELECT kind, enabled FROM call_kind_switches ORDER BY kind"));
  say("emails confirmed", (await sql("SELECT count(email_confirmed_at)::int AS n FROM accounts"))[0]);

  // The shipped entry point of 50b8f35e on the upgraded schema. LiveKit points at a closed port: nothing outside is touched.
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { env: { ...process.env, ...env,
    DEPLOY_ENV: "development", PORT, LIVEKIT_URL: "ws://127.0.0.1:9" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
  let health = 0;
  for (let i = 0; i < 60 && !health; i += 1) {
    await sleep(250);
    health = await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.status, () => 0);
  }
  await sleep(3_000);
  child.kill("SIGTERM");
  const code = await new Promise((resolve) => child.on("exit", resolve));
  say("old entry point", { health, exit: code, output: output.slice(0, 400) });

  const back = make(buildOld, readConfig, true);
  await back.ready();
  say("rollback GET kept call", short(await get(back, a, first.id)));
  say("rollback GET ended by 027", short(await get(back, c, second.id)));
  say("rollback token kept call", short(await token(back, b, first.id)));
  say("rollback c rings busy a", short(await ring(back, c, ac)));
  say("rollback a (busy) rings c", short(await ring(back, a, ac)));
  say("rollback end kept call", short(await act(back, a, first.id, "end")));
  const again = await ring(back, c, ac);
  say("rollback c rings free a", short(again));
  say("rollback a accepts", short(await act(back, a, (again.json() as { id: string }).id, "accept")));
  say("rollback a ends", short(await act(back, a, (again.json() as { id: string }).id, "end")));
  const late = (await ring(back, d, df)).json() as { id: string };
  await sleep(4_000);
  say("rollback ring times out", await sql("SELECT state FROM calls WHERE id = $1", [late.id]));
  const over = (await ring(back, d, de)).json() as { id: string };
  await act(back, e, over.id, "accept");
  await sql("UPDATE calls SET accepted_at = accepted_at - interval '10 hours', ring_expires_at = ring_expires_at - interval '10 hours', created_at = created_at - interval '10 hours' WHERE id = $1", [over.id]);
  await sleep(2_500);
  say("rollback over-age call ends", await sql("SELECT state, ended_at, end_kind FROM calls WHERE id = $1", [over.id]));
  await back.close();

  const forward = make(buildNew, readNewConfig, true);
  await forward.ready();
  say("forward again GET", short(await get(forward, d, over.id)));
  const last = await ring(forward, d, de);
  say("forward again ring", short(last));
  say("forward f rings busy d", short(await ring(forward, f, df)));
  say("forward d (busy) rings f", short(await ring(forward, d, df)));
  await forward.close();
  say("warnings logged", [...new Set(logs.map((line) => (JSON.parse(line) as { error?: string }).error).filter(Boolean))]);
} finally {
  await pool.end();
  await owner.query(`DROP SCHEMA ${schema} CASCADE`);
  await owner.end();
}

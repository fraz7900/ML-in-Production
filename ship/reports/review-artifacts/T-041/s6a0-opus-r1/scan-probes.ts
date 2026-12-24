// Probes of lock scan S0-13 on the real production sources plus one made-up file each. Run with tsx; no database.
import { readFileSync, readdirSync } from "node:fs";

import { s0Violations } from "./m/services/backend/src/lock-sites.js";

const SRC = new URL("./m/services/backend/src/", import.meta.url).pathname;
const production = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const run = (files: Record<string, string>) => {
  const sources = new Map(production);
  for (const [file, text] of Object.entries(files)) sources.set(file, text);
  return s0Violations(sources).map(({ rule, file, text }) => `${rule} [${file} ${text.slice(0, 40)}]`);
};
const show = (kind: string, name: string, files: Record<string, string>) => {
  const found = run(files);
  console.log(`${kind} | ${name}\n    ${found.length ? found.join("\n    ") : "-- nothing reported --"}`);
};
const fn = (...body: string[]) => `export async function askToTalk(db, a, b, c) {\n${body.join("\n")}\n}\n`;
const PAIR = 'await lockPairKeys(db, [a, b], "shared");';
const TALK = "await lockTalkKeys(db, a, b);";
const one = (...body: string[]) => ({ "talk/x.ts": fn(...body) });

console.log("== production alone:", run({}).length);
console.log("\n== WRONG forms: each should be reported");
show("wrong", "pair keys of others taken again behind the talk keys", one(PAIR, TALK, 'await lockPairKeys(db, [a, c], "shared");'));
show("wrong", "exclusive pair key behind the talk keys (lockMembership)", one(PAIR, TALK, "await lockMembership(db, a, c);"));
show("wrong", "account key exclusive behind the talk keys", one(PAIR, TALK, "await lockAccountForStatus(db, a);"));
show("wrong", "lockCall (keys + call row) behind the talk keys", one(PAIR, TALK, "await lockCall(db, c, undefined, true);"));
show("wrong", "pair keys of two other people before", one('await lockPairKeys(db, [a, c], "shared");', TALK));
show("wrong", "only one account key before", one('await lockPairKeys(db, [a], "shared");', TALK));
show("wrong", "taken in a loop", one(PAIR, "for (const x of c) await lockTalkKeys(db, a, x);"));
show("wrong", "table lock before", one(PAIR, 'await db.query("LOCK TABLE talk_requests IN SHARE MODE");', TALK));
show("wrong", "MERGE before", one(PAIR, 'await db.query("MERGE INTO talk_requests t USING x ON true WHEN MATCHED THEN DELETE");', TALK));
show("wrong", "row lock split by a template", one(PAIR, "await db.query(`SELECT id FROM talk_requests ${where} FOR UPDATE ${skip ? `SKIP LOCKED` : ``}`);", TALK));
show("wrong", "row lock with a comment in it", one(PAIR, "await db.query(`SELECT id FROM talk_requests FOR /* x */ UPDATE`);", TALK));
show("wrong", "row lock in a module constant", { "talk/x.ts": `const ROWS = "SELECT id FROM talk_requests FOR UPDATE";\n${fn(PAIR, "await db.query(ROWS);", TALK)}` });
show("wrong", "taken inside a deliver() callback, no pair keys", one(PAIR, "deliver([a], async () => { await lockTalkKeys(db, a, b); });"));
show("wrong", "arrow helper with one plain parameter", { "talk/x.ts": `export const askToTalk = async db => {\n${TALK}\n};\n` });
show("wrong", "alias import, outside talk/", { "calls/x.ts": `import { lockTalkKeys as k } from "../db.js";\n${fn(PAIR, "await k(db, a, b);")}` });
show("wrong", "shape shared, lock_seq from the table", one('await db.query("SELECT pg_advisory_xact_lock_shared(lock_seq, 0) FROM accounts WHERE id = $1", [a]);'));
show("wrong", "shape exclusive, lock_seq from the table", one('await db.query("SELECT pg_advisory_xact_lock(lock_seq, 0) FROM accounts WHERE id = $1", [a]);'));
show("wrong", "shape shared in a module constant before the first function", { "talk/x.ts": `const K = "SELECT pg_advisory_xact_lock_shared($1::int, 0)";\n${fn("await db.query(K, [a]);")}` });
const db = production.get("db.ts")!;
const helper = /export async function lockTalkKeys[\s\S]*?\n}\n/.exec(db)![0];
const changed = (from: string, to: string) => {
  if (!helper.includes(from)) throw new Error(from);
  return { "db.ts": db.replace(helper, helper.replace(from, to)) };
};
show("wrong", "helper: two spaces before DESC", changed("ORDER BY lock_seq", "ORDER BY lock_seq  DESC"));
show("wrong", "helper: order left out", changed(" ORDER BY lock_seq", ""));
show("wrong", "helper: ordered by lock_seq % 7 first", changed("ORDER BY lock_seq", "ORDER BY id, lock_seq"));
show("wrong", "helper: only the first key", changed("of seqs)", "of seqs.slice(0, 1))"));

console.log("\n== RIGHT forms: nothing should be reported");
show("right", "people as members", one('await lockPairKeys(db, [ask.by, ask.to], "shared");', "await lockTalkKeys(db, ask.by, ask.to);"));
show("right", "people as elements", one('await lockPairKeys(db, people, "shared");', "await lockTalkKeys(db, people[0], people[1]);"));
show("right", "people with a non-null mark", one(PAIR, "await lockTalkKeys(db, a!, b!);"));
show("right", "trailing comma over lines", one(PAIR, "await lockTalkKeys(\n  db,\n  a,\n  b,\n);"));
// The create as design section 8 describes it, with the real names of the server's helpers.
const route = (before: string) => `import { change } from "../delivery.js";
export function registerTalk(app, services) {
  const { pool, config, rate, delivery } = services;
  const creates = new Admission(3);
  app.post("/v1/talk-requests", async (request, reply) => {
    const me = await viewer(pool, request);
    const body = parse(TalkRequestCreate, request.body);
    if (me === body.recipientId) throw new HttpError(400, "invalid_request");
    await rate.check("talkRequests", me);
    const other = body.recipientId;
    ${before}
    const early = await snapshot(pool, (db) => practiceFacts(db, me, other));
    const deadline = deadlineAfter(2000);
    const made = await creates.run("create", requestSignal(), deadline, () => change(pool, async (db, deliver) => {
      await lockPairKeys(db, [me, other], "shared");
      await lockTalkKeys(db, me, other);
      const rows = await db.query("SELECT id FROM talk_requests WHERE status = 'pending' AND requester = $1 ORDER BY id FOR UPDATE", [me]);
      const facts = await practiceFacts(db, me, other);
      await db.query("UPDATE talk_requests SET status = 'expired' WHERE id = ANY($1)", [rows]);
      const row = await one(db, "INSERT INTO talk_requests (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id", [me]);
      if (!row) throw new HttpError(503, "internal", false, "talk_insert_met_row");
      deliver([other], (account) => delivery.event([account], { type: "talk.request.received", request: row }));
      return row;
    }, remainingMs(deadline)));
    return reply.code(201).send(made);
  });
}
`;
const facts = 'export async function practiceFacts(db, me, other) {\n  return one(db, "SELECT 1 FROM accounts WHERE id = $1", [me, other]);\n}\n';
show("right", "the create in its route (design section 8)", { "talk/routes.ts": route(""), "talk/facts.ts": facts });
show("right", "an earlier committed transaction that writes", { "talk/routes.ts": route('await change(pool, async (db) => { await db.query("UPDATE talk_requests SET status = $1", [me]); });'), "talk/facts.ts": facts });
show("right", "a second create after the first one, own transactions", { "talk/x.ts": `export async function askAgain(pool, a, b) {\n  await transact(pool, (db) => askToTalk(db, a, b));\n  await transact(pool, (db) => askToTalk(db, a, b));\n}\n${fn(PAIR, TALK)}` });

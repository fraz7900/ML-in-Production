// Questions 2 to 4: another writer begins in every gap between two statements of the step, on real connections. A twin
// pair whose request is not due sees the same writer alone. accountUsage of both people must be the same in the end.
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { Pool } from "../../projects/yaarian/node_modules/@types/pg/index.d.ts";
import { accountUsage } from "../../projects/yaarian/services/backend/src/auth/replace.ts";
import { transact } from "../../projects/yaarian/services/backend/src/db.ts";
import { Delivery, type Deliver } from "../../projects/yaarian/services/backend/src/delivery.ts";
import { expireRequests } from "../../projects/yaarian/services/backend/src/friends.ts";
import { eraseProfileStep } from "../../projects/yaarian/services/backend/src/safety/erase/profile-step.ts";
import { eraseRequestStep } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { finish, people, pool, request, setLine, sql } from "./common.mts";

type Someone = Awaited<ReturnType<typeof people.person>>;
interface World { sender: Someone; recipient: Someone; id: string }
const silent: Deliver = Object.assign(() => undefined, { required: () => undefined });
const failures: string[] = [];
const words: Record<string, number> = {};
const count = (word: string) => { words[word] = (words[word] ?? 0) + 1; };

const GAPS = ["ORDER BY expires_at, id LIMIT 1", "SELECT id FROM accounts a", "FOR NO KEY UPDATE NOWAIT",
  "FOR UPDATE NOWAIT", "UPDATE accounts a SET used", "DELETE FROM friend_requests", "SET CONSTRAINTS", "COMMIT"];

// Runs `before` once, when the step is about to send the statement that holds `match`.
function gated(match: string, before: () => Promise<void>): Pool {
  let done = false;
  return { connect: async () => {
    const client = await pool.connect();
    const send = client.query;
    const release = client.release;
    Object.assign(client, {
      query: async (...args: Parameters<typeof send>) => {
        const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
        if (!done && text.includes(match)) { done = true; await before(); }
        return Reflect.apply(send, client, args);
      },
      release: (error?: Error | boolean) => { Object.assign(client, { query: send, release }); Reflect.apply(release, client, [error]); },
    });
    return client;
  } } as unknown as Pool;
}

const old = "closed_at = now() - interval '30 days', line_id = COALESCE(line_id, gen_random_uuid()), install_hash = NULL";
const WRITERS: Record<string, (w: World, due: boolean) => Promise<unknown>> = {
  replaceSender: async (w) => (await (await people.closing(w.sender))()).statusCode,
  replaceRecipient: async (w) => (await (await people.closing(w.recipient))()).statusCode,
  block: async (w) => (await people.block(w.recipient, w.sender)).statusCode,
  profileRecipient: (w) => sql("UPDATE accounts SET profile_set = true, bio = 'x' WHERE id = $1", [w.recipient.accountId]),
  sweep: () => transact(pool, (db) => expireRequests(db, silent, new Delivery(undefined))),
  suspendRecipient: (w) => sql("UPDATE accounts SET status = 'suspended', suspended_until = now() + interval '1 day' WHERE id = $1", [w.recipient.accountId]),
  statusAccepted: (w) => sql("UPDATE friend_requests SET status = 'accepted' WHERE id = $1 AND status = 'pending'", [w.id]),
  statusDeclined: (w) => sql("UPDATE friend_requests SET status = 'declined' WHERE id = $1 AND status = 'pending'", [w.id]),
  closeAndEraseSender: async (w) => { await sql(`UPDATE accounts SET status = 'closed', ${old} WHERE id = $1`, [w.sender.accountId]); return eraseProfileStep(pool, w.sender.accountId); },
  closeAndEraseRecipient: async (w) => { await sql(`UPDATE accounts SET status = 'closed', ${old} WHERE id = $1`, [w.recipient.accountId]); return eraseProfileStep(pool, w.recipient.accountId); },
  // A younger due request of the same two people the other way round, erased by a second step.
  secondStep: async (w, due) => {
    await request(w.recipient.accountId, w.sender.accountId, "declined", false, due ? 60 : 40);
    return due ? eraseRequestStep(pool) : undefined;
  },
};

const usage = async (w: World) => [await accountUsage(pool, w.sender.accountId), await accountUsage(pool, w.recipient.accountId)];
async function world(status: string, held: boolean, hours: number): Promise<World> {
  const make = async () => {
    // By SQL: 120 registrations a minute is the limit of one server.
    const accountId = `acct_${randomBytes(16).toString("base64url")}`;
    const sessionToken = `yr1_${randomBytes(32).toString("base64url")}`;
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)",
      [accountId, `p_${randomBytes(6).toString("hex")}`]);
    await sql("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')",
      [createHash("sha256").update(sessionToken).digest("hex"), accountId]);
    return { accountId, sessionToken } as Someone;
  };
  const [sender, recipient] = [await make(), await make()];
  return { sender, recipient, id: await request(sender.accountId, recipient.accountId, status, held, hours) };
}

await setLine(48);
let cases = 0;
const only = process.argv[2]?.split(",");
for (const status of only ?? ["pending", "accepted", "declined"]) {
  const untouched = JSON.stringify(await usage(await world(status, false, 40)));
  await sql("DELETE FROM friend_requests");
  for (const [name, writer] of Object.entries(WRITERS)) {
    const twin = await world(status, false, 40);
    const alone = await writer(twin, false);
    const want = JSON.stringify(await usage(twin));
    await sql("DELETE FROM friend_requests");
    for (const gap of GAPS) {
      cases++;
      const w = await world(status, false, 50);
      let running: Promise<unknown> = Promise.resolve("never reached");
      const about = `${status} ${name} before ${gap}`;
      let word = await eraseRequestStep(gated(gap, async () => {
        running = writer(w, true).catch((error: { code?: string; message?: string }) => `error ${error.code} ${error.message}`);
        await Promise.race([running, pause(60)]);
      }));
      count(word);
      const answer = await running;
      if (typeof answer === "string" && answer.startsWith("error")) failures.push(`${about}: ${answer}`);
      if (typeof answer === "number" && answer !== alone) failures.push(`${about}: answered ${answer}, alone ${alone as number}`);
      for (let again = 0; word !== "nothing_due" && again < 8; again++) word = await eraseRequestStep(pool);
      if ((await sql("SELECT 1 FROM friend_requests WHERE id = $1", [w.id])).rowCount) failures.push(`${about}: request stayed (${word})`);
      const got = JSON.stringify(await usage(w));
      // A status written after the delete found no row: then the act never happened, and nobody counts for it.
      const none = name.startsWith("status") && (answer as { rowCount: number }).rowCount === 0;
      if (none) count("status written too late");
      if (got !== (none ? untouched : want)) failures.push(`${about}: ${got} instead of ${want}`);
      await sql("DELETE FROM friend_requests");
    }
  }
}
console.log(JSON.stringify({ cases, firstWord: words }));
await finish(failures);

// Questions 1, 3, 4, 6: unknown against never existed; odd lines; a refused oldest request; the staff events.
import { setTimeout as pause } from "node:timers/promises";
import { transact } from "../../projects/yaarian/services/backend/src/db.ts";
import { Delivery, type Deliver } from "../../projects/yaarian/services/backend/src/delivery.ts";
import { cancelRequests, endRequestsOf } from "../../projects/yaarian/services/backend/src/friends.ts";
import { eraseRequestStep, requestEraseLateSql, requestEraseWorkSql } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { endedListener } from "../../projects/yaarian/services/backend/src/staff/tell.ts";
import { app, finish, newOpaqueId, people, pool, request, setLine, sql } from "./common.mts";

const failures: string[] = [];
const same = (about: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures.push(`${about}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);
};
const exists = async (id: string) => (await sql("SELECT 1 FROM friend_requests WHERE id = $1", [id])).rowCount === 1;

// 1. Unknown against an id that never existed: status, body and headers, for every caller and every malformed form.
await setLine(48);
let answers = 0;
for (const status of ["pending", "accepted", "declined", "expired"]) for (const held of [false, true]) {
  const [sender, recipient, stranger] = [await people.person(), await people.person(), await people.person()];
  const id = await request(sender.accountId, recipient.accountId, status, held, 49);
  const missing = newOpaqueId("freq");
  for (const mode of ["active", "suspended", "closedSession"]) {
    if (mode === "suspended") await sql("UPDATE accounts SET status = 'suspended', suspended_until = now() + interval '1 day' WHERE id = ANY($1)", [[sender.accountId, recipient.accountId, stranger.accountId]]);
    if (mode === "closedSession") await sql("DELETE FROM sessions WHERE account_id = ANY($1)", [[sender.accountId, recipient.accountId, stranger.accountId]]);
    for (const [who, person] of Object.entries({ sender, recipient, stranger, nobody: undefined })) {
      const forms: Record<string, (id: string) => object> = {
        accept: (r) => ({ requestId: r, action: "accept" }), decline: (r) => ({ requestId: r, action: "decline" }),
        cancel: (r) => ({ requestId: r, action: "cancel" }), wrongWord: (r) => ({ requestId: r, action: "like" }),
        extraKey: (r) => ({ requestId: r, action: "accept", x: 1 }), otherId: () => ({ requestId: newOpaqueId("freq"), action: "accept" }) };
      for (const [form, body] of Object.entries(forms)) {
        const ask = async (r: string) => {
          const reply = await people.send("POST", `/v1/friend-requests/${r}/actions`, person, body(r));
          const { date: _date, ...headers } = reply.headers;
          return { status: reply.statusCode, body: reply.body, headers };
        };
        answers++;
        const got = await ask(id);
        same(`${status} held ${held} ${mode} ${who} ${form}`, got, await ask(missing));
        if (mode === "active" && person && ["accept", "decline", "cancel"].includes(form) && got.status !== 404) failures.push(`${who} got ${got.status}`);
      }
    }
  }
}
console.log("answers compared", answers);
await sql("DELETE FROM friend_requests");

// 2. Odd lines.
const [a, b] = [await people.person(), await people.person()];
const listed = async (who: typeof a) => (await people.send("GET", "/v1/friend-requests", who)).json<{ items: { id: string }[] }>().items.map((i) => i.id);
const ask = async () => { const r = await people.send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" }); return { code: r.statusCode, id: r.json<{ id: string }>().id }; };
const act = async (id: string, action: string) => (await people.send("POST", `/v1/friend-requests/${id}/actions`, b, { requestId: id, action })).statusCode;
for (const [name, hours] of [["47 h behind", 47], ["now", 0], ["12 h ahead", -12], ["13 days ahead", -312]] as const) {
  await setLine(hours);
  const made = await ask();
  same(`line ${name}: made`, made.code, 201);
  same(`line ${name}: listed`, [await listed(a), await listed(b)], [[made.id], [made.id]]);
  same(`line ${name}: step`, await eraseRequestStep(pool), "nothing_due");
  same(`line ${name}: decline`, await act(made.id, "decline"), 200);
  await sql("DELETE FROM friend_requests");
}
await setLine(-15 * 24);
const lost = await ask();
console.log("line 15 days ahead: made", lost.code, "listed", (await listed(a)).length, "decline", await act(lost.id, "decline"),
  "asked again", (await ask()).code, "step", await eraseRequestStep(pool), "kept", await exists(lost.id));
await sql("DELETE FROM friend_requests");
await setLine(48);
const old = await request(a.accountId, b.accountId, "declined", false, 90);
await sql("DELETE FROM erase_line");
same("no line: step", await eraseRequestStep(pool), "nothing_due");
same("no line: kept and listed", [await exists(old), await listed(a)], [true, [old]]);
same("no line: work and late", (await sql(`SELECT ${requestEraseWorkSql} AS work, ${requestEraseLateSql} AS late`)).rows, [{ work: false, late: true }]);
await sql("INSERT INTO erase_line (id, line) VALUES (1, now() - interval '48 hours')");
await sql("DELETE FROM friend_requests");

// 3. The oldest due request, refused as long as its row or an account is held.
const [c, d, e, f] = [await people.person(), await people.person(), await people.person(), await people.person()];
const first = await request(c.accountId, d.accountId, "declined", false, 60);
const second = await request(e.accountId, f.accountId, "declined", false, 50);
for (const [what, hold, args] of [["account", "SELECT 1 FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [c.accountId]],
  ["request", "SELECT 1 FROM friend_requests WHERE id = $1 FOR UPDATE", [first]],
  ["key share only", "SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [c.accountId]]] as const) {
  const holder = await pool.connect();
  await holder.query("BEGIN");
  await holder.query(hold, [...args]);
  const seen = [];
  const started = performance.now();
  for (let at = 0; at < 3; at++) { seen.push(await eraseRequestStep(pool)); await pause(5); }
  console.log(`oldest held (${what}):`, seen.join(" "), "second kept", await exists(second), `${Math.round(performance.now() - started)} ms`);
  await holder.query("ROLLBACK");
  holder.release();
}
await sql("DELETE FROM friend_requests");

// 4. Who is told: a staff decision, a block and a closing, for a known and an unknown request.
const events: string[] = [];
const delivery = new Delivery(undefined);
delivery.event = ((to: string[], event: { type: string }) => { events.push(`${event.type}:${to.join()}`); return Promise.resolve(); }) as unknown as typeof delivery.event;
for (const [hours, told] of [[47, 2], [49, 0]] as const) {
  const [g, h] = [await people.person(), await people.person()];
  const id = await request(g.accountId, h.accountId, "expired", false, hours);
  events.length = 0;
  await endedListener(pool, delivery)(`friend:${id}`);
  await pause(50);
  same(`staff event at ${hours} h`, events.length, told);
  for (const [name, end] of Object.entries({ block: (db: never, deliver: Deliver) => cancelRequests(db, deliver, delivery, g.accountId, h.accountId),
    closing: (db: never, deliver: Deliver) => endRequestsOf(db, deliver, delivery, h.accountId) })) {
    await sql("DELETE FROM friend_requests");
    const open = await request(g.accountId, h.accountId, "pending", false, hours);
    const audiences: string[][] = [];
    const deliver: Deliver = Object.assign((to: string[]) => { audiences.push(to); }, { required: () => undefined });
    await transact(pool, (db) => end(db as never, deliver));
    same(`${name} at ${hours} h`, audiences.flat().length, hours === 47 ? (name === "block" ? 2 : 1) : 0);
    same(`${name} at ${hours} h stored`, (await sql("SELECT status FROM friend_requests WHERE id = $1", [open])).rows, [{ status: "expired" }]);
  }
}
void app;
await finish(failures);

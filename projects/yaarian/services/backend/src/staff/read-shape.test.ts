// T-053 K3a: nothing but what staff may see comes out. Every column of every table gets a marker value, except the ones named
// in KEPT, which the reading needs or shows. A new column gets a marker without a change here.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { findByHandle, inForce, listReports } from "./read.js";
import { readReport } from "./report.js";

const KEPT: Record<string, string> = {
  accounts: "id line_id handle status interests languages created_at suspended_until status_reason closed_at",
  account_erasures: "account_id asked_at",
  blocks: "blocker target",
  calls: "id kind caller accepted_at created_at",
  friendships: "account_a account_b since removed_at",
  reports: "id reporter target context category text call_id created_at preserved evidence_text evidence_sent_at opened_at "
    + "closed_at closed_by outcome note bio call_kind call_at call_answered call_caller",
  staff_log: "n at action account_id reason suspended_until",
};

// Marker values, one for each column: `zzm`, a year of the 1800s, a fixed uuid start or a number from 31000.
const YEAR = 1800;
const MARKER = /zzm|"18\d\d-|aaaaaaaa-0000|[:[,"]31\d{3}\b/;
function marker(type: string, n: number): string {
  const word = `'zzm${n}'`;
  const day = `'${YEAR + (n % 100)}-03-04 05:06:07+00'`;
  const values: Record<string, string> = {
    text: word, character: word, "character varying": word,
    uuid: `'aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}'`,
    "timestamp with time zone": `${day}::timestamptz`, date: `'${YEAR + (n % 100)}-03-04'::date`,
    integer: `${31000 + n}`, bigint: `${31000 + n}`, smallint: `${31000 + n}`,
    jsonb: `'{"zzm${n}": ${31000 + n}}'::jsonb`, ARRAY: `ARRAY[${word}]`, bytea: `convert_to(${word}, 'UTF8')`,
    // Cannot hold a marker: the strict shape is all that guards these.
    boolean: "true",
  };
  const value = values[type];
  if (value === undefined) throw new Error(`no marker for a column of type ${type}`);
  return value;
}

describe.skipIf(skipDbTests)("the shape of what staff see", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 40_000);
  afterAll(async () => { await db?.close(); });
  const sql = async (text: string, args: unknown[] = []) => (await db.pool.query(text, args)).rows;

  it("gives out no value of any other column, row or account", async () => {
    const [me, reporter, reported, third] = [1, 2, 3, 4].map(() => newOpaqueId("acct"));
    // Every person has a line id, which is kept for the queries and must never come out.
    for (const [i, [id, handle]] of [[me, "the_reader"], [reporter, "the_reporter"], [reported, "the_reported"],
      [third, "third_one"]].entries()) {
      await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id)
        VALUES ($1, $2, '2026-12-16', true, $3)`, [id, handle, `bbbbbbbb-0000-4000-8000-00000000000${i}`]);
    }
    const pair = async (a: string, b: string) => {
      const id = newOpaqueId("fshp");
      await sql("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())", [id, ...[a, b].sort()]);
      return id;
    };
    const friendship = await pair(reporter!, reported!);
    // The reported person's other friend and other block: neither is for staff.
    await pair(reported!, third!);
    await sql("INSERT INTO blocks VALUES ($1, $2), ($3, $4)", [reporter, reported, reported, third]);
    const [message, call, report] = [newOpaqueId("msg"), newOpaqueId("call"), newOpaqueId("rpt")];
    await sql("INSERT INTO messages VALUES ($1, $2, $3, 'another message', now())", [message, friendship, reported]);
    await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      VALUES ($1, $2, $3, $4, 'ended', now(), now(), now())`, [call, friendship, reported, reporter]);
    await sql(`INSERT INTO reports (id, reporter, target, context, category, text, call_id, message_id, created_at,
      retain_until, evidence_text, evidence_sent_at, call_kind, call_at, call_answered, call_caller)
      VALUES ($1, $2, $3, 'call', 'other', 'the words', $4, $5, now(), now() + interval '30 days', 'the message', now(),
        'friend', now(), true, $3)`,
    [report, reporter, reported, call, message]);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [reported]);
    await sql("INSERT INTO staff_log (staff, action, account_id, reason) VALUES ('s1', 'suspend', $1, 'rules')", [reported]);
    await sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now())", [reported]);

    // Without constraints and triggers every column can take a marker.
    // A constraint trigger ('t') cannot be dropped this way; it is switched off with the triggers below.
    for (const { table, name } of await sql(`SELECT conrelid::regclass::text AS table, conname AS name FROM pg_constraint
      WHERE connamespace = current_schema()::regnamespace AND conrelid <> 0 AND contype <> 't' ORDER BY contype = 'f' DESC`)) {
      await sql(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS "${name}" CASCADE`);
    }
    for (const { name } of await sql(`SELECT indexrelid::regclass::text AS name FROM pg_index i JOIN pg_class c
      ON c.oid = i.indrelid WHERE c.relnamespace = current_schema()::regnamespace AND indisunique`)) {
      await sql(`DROP INDEX ${name}`);
    }
    const columns = await sql(`SELECT c.table_name AS table, c.column_name AS column, c.data_type AS type,
      c.identity_generation AS identity FROM information_schema.columns c JOIN information_schema.tables t
      USING (table_schema, table_name) WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
      AND c.is_generated = 'NEVER' ORDER BY 1, 2`) as { table: string; column: string; type: string; identity: string | null }[];
    const kept = (table: string) => KEPT[table]?.split(" ") ?? [];
    for (const [table, names] of Object.entries(KEPT)) {
      for (const name of names.split(" ")) expect(columns).toContainEqual(expect.objectContaining({ table, column: name }));
    }
    let n = 0;
    for (const table of new Set(columns.map((c) => c.table))) {
      const own = columns.filter((c) => c.table === table);
      await sql(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
      for (const c of own.filter((c) => c.identity)) await sql(`ALTER TABLE ${table} ALTER COLUMN ${c.column} DROP IDENTITY`);
      if ((await sql(`SELECT 1 FROM ${table} LIMIT 1`)).length === 0) {
        await sql(`INSERT INTO ${table} (${own.map((c) => `"${c.column}"`).join()})
          VALUES (${own.map((c) => marker(c.type, ++n % 900)).join()})`);
      }
      for (const c of own.filter((c) => !kept(table).includes(c.column))) {
        await sql(`UPDATE ${table} SET "${c.column}" = ${marker(c.type, ++n % 900)}`);
        expect((await sql(`SELECT 1 FROM ${table} WHERE "${c.column}" IS NOT NULL LIMIT 1`)).length).toBe(1);
      }
    }

    // The reading writes its own lines, which need the database's number and time.
    await sql("ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp");
    const reader = { staff: "s1", account: me! };
    const answers = [await listReports(db.pool, reader), await readReport(db.pool, reader, report, { confirmed: true }),
      await inForce(db.pool, reader), await findByHandle(db.pool, reader, "the_reported")];
    expect(answers.map((a) => a.answer)).toEqual(["shown", "shown", "shown", "shown"]);
    const out = JSON.stringify(answers);
    expect(out.match(MARKER)?.[0]).toBeUndefined();
    // Stored bytes are in no answer: not as a Buffer, and not as the hex or base64 of a marker.
    expect(out).not.toMatch(/"type":"Buffer"|7[aA]7[aA]6[dD]|enpt/);
    expect(out).not.toContain("bbbbbbbb-0000");
    expect(out).toContain("the words");
    expect(out).toContain("the message");
    for (const hidden of ["another message", "third_one", "the_reader", me!, reporter!, third!, friendship, message, call]) {
      expect(out).not.toContain(hidden);
    }
    expect(new Set(out.match(/acct_[A-Za-z0-9_-]+/g))).toEqual(new Set([reported]));
  });
});

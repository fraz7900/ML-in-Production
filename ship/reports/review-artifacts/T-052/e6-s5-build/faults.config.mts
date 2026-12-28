const faults: Record<string, [string, string, string]> = {
  "clock-only": ["ended.ts", "${ended} < ${eraseLineSql} AND ", ""],
  "line-only": ["ended.ts", " AND ${ended} <= statement_timestamp() - interval '48 hours'", ""],
  "barred-is-permanent": ["ended.ts", "export const endedForGoodAtSql = (friendship: string): string => `LEAST(", ""],
  "wrong-kind": ["call-step.ts", " AND c.kind = 'friend'", ""],
  "no-cleanup": ["call-step.ts", "AND NOT EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id)", ""],
  "no-inbox": ["call-step.ts", "AND NOT EXISTS (SELECT 1 FROM livekit_inbox WHERE room_name = c.id AND state = 'pending')", ""],
  "calls-first": ["call-step.ts", "await db.query(`DELETE FROM ${participants} WHERE call_id = ANY($2) AND ${due}`, values);", ""],
  "no-participants-due": ["call-step.ts", "WHERE call_id = ANY($2) AND ${due}", "WHERE call_id = ANY($2) AND $1::text IS NOT NULL"],
  "no-calls-due": ["call-step.ts", "WHERE c.id = ANY($2) AND ${due} AND ${ready}", "WHERE c.id = ANY($2) AND $1::text IS NOT NULL AND ${ready}"],
  "no-deadlock-retry": ["call-step.ts", "const ATTEMPTS = 2", "const ATTEMPTS = 1"],
  "no-pair-lock": ["call-step.ts", "if (!await lockErasePair(db, friendshipId)) return result(\"nothing_left\");", ""],
  "callee-answered": ["../routes.ts", "c.accepted_at IS NOT NULL AS answered", "(c.accepted_at IS NOT NULL OR c.callee = $2) AS answered"],
};
export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "s5-single-fault",
    enforce: "pre",
    transform(source: string, id: string) {
      const fault = process.env.S5_FAULT ?? "";
      const [file, before, after] = faults[fault]!;
      if (!id.endsWith(file === "../routes.ts" ? "/safety/routes.ts" : `/safety/erase/${file}`)) return;
      if (!source.includes(before)) throw new Error(`S5 fault missed: ${fault}`);
      if (fault === "barred-is-permanent") {
        source = source.replace(before, `${before}\n  (SELECT min(a.barred_at) FROM accounts a
    WHERE a.id IN (\${friendship}.account_a, \${friendship}.account_b)),`);
      } else {
        source = source.replace(before, after);
        if (fault === "calls-first") source = source.replace("if (deleted.rowCount", `${before}\n        if (deleted.rowCount`);
      }
      process.stdout.write(`S5 fault loaded: ${fault}\n`);
      return source;
    },
  }],
};

// Each edit: file below src/, the text that must be there exactly once, what replaces it. SQL faults go through db.ts,
// which reads the migration files.
const ROUTES = "safety/routes.ts";
const REPORT = "staff/report.ts";
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';
const sql = (from, to) => [["db.ts", READ, `{ let text = await readFile(new URL(file, directory), "utf8");
  if (file === "043_report_call_facts.sql") {
    if (text.split(${JSON.stringify(from)}).length !== 2) throw new Error("sql fault does not fit");
    text = text.replace(${JSON.stringify(from)}, () => ${JSON.stringify(to)});
    process.stderr.write("APPLIED SQL\\n");
  }
  await db.query(text); }`]];

export const FAULTS = {
  kindFixed: { edits: [[ROUTES, "SELECT c.kind, COALESCE(", "SELECT 'friend' AS kind, COALESCE("]] },
  callerIsTarget: { edits: [[ROUTES, "call?.answered, call?.caller]", "call?.answered, call && target]"]] },
  millis: { edits: [[ROUTES, "COALESCE(c.accepted_at, c.created_at)::text AS at",
    "date_trunc('milliseconds', COALESCE(c.accepted_at, c.created_at))::text AS at"]] },
  noZone: { edits: [[ROUTES, "COALESCE(c.accepted_at, c.created_at)::text AS at",
    "(COALESCE(c.accepted_at, c.created_at) AT TIME ZONE 'UTC')::text AS at"]] },
  screenReadsCall: { edits: [[REPORT, "const result = found.outcome === null",
    `if (!await one(db, "SELECT 1 FROM calls WHERE id = $1", [found.callId])) found.callCaller = null;
    const result = found.outcome === null`]] },
  bySwapped: { edits: [[REPORT, 'by.includes(found.callCaller) ? "reporter" : "reported"', 'by.includes(found.callCaller) ? "reported" : "reporter"']] },
  checkNoPractice: { edits: sql("call_kind IN ('friend', 'practice', 'open')", "call_kind IN ('friend')") },
  checkNoCaller: { edits: sql(" AND call_caller IN (reporter, target)", "") },
  fillAnsweredTrue: { edits: sql("call_answered = c.accepted_at IS NOT NULL", "call_answered = true") },
  fillCreated: { edits: sql("COALESCE(c.accepted_at, c.created_at)", "c.created_at") },
  notValidated: { edits: sql("ALTER TABLE reports VALIDATE CONSTRAINT reports_call_facts_check;", "") },

  // Not a fault: the repair I propose, tried. The screen reads the call while it is there; a trigger refreshes the copy
  // in the statement that deletes the call.
  repair: { edits: [
    [REPORT, `const found = (await select())!;`, `const found = (await select())!;
    const live = found.callId === null ? undefined : await one<{ kind: string; at: Date; answered: boolean; caller: string }>(db,
      "SELECT kind, COALESCE(accepted_at, created_at) AS at, accepted_at IS NOT NULL AS answered, caller FROM calls WHERE id = $1", [found.callId]);
    if (live) Object.assign(found, { callKind: live.kind, callAt: live.at, callAnswered: live.answered, callCaller: live.caller });`],
    ...sql("ALTER TABLE reports VALIDATE CONSTRAINT reports_call_facts_check;", `ALTER TABLE reports VALIDATE CONSTRAINT reports_call_facts_check;
      CREATE FUNCTION keep_call_facts() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        UPDATE reports SET call_kind = OLD.kind, call_at = COALESCE(OLD.accepted_at, OLD.created_at),
          call_answered = OLD.accepted_at IS NOT NULL, call_caller = OLD.caller WHERE call_id = OLD.id;
        RETURN OLD; END $$;
      CREATE TRIGGER calls_keep_facts BEFORE DELETE ON calls FOR EACH ROW EXECUTE FUNCTION keep_call_facts();`),
  ] },
};

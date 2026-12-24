// name: [[file under src, text that occurs once, replacement], ...]
const R = "talk/retention.ts";
export const FAULTS = {
  createdNotClosed: [[R, "r.closed_at <=", "r.created_at <="]],
  hoursIgnored: [[R, "$1 * interval '1 hour'", "($1::int * 0 + 24) * interval '1 hour'"]],
  appPasses24: [["app.ts", "deleteOldTalkRequests(maintenancePool, config.TALK_REQUEST_RETENTION_HOURS)",
    "deleteOldTalkRequests(maintenancePool, 24)"]],
  oneEndingLeftOut: [[R, "('pending', 'accepted')", "('pending', 'accepted', 'withdrawn_closed')"]],
  heldLeftOut: [[R, "r.status NOT IN", "NOT r.held AND r.status NOT IN"]],
  waitsForRow: [[R, " SKIP LOCKED", ""]],
  callNotLooked: [[R, "    AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.talk_request_id = r.id)\n", ""]],
  noRowCheck: [["talk/end.ts", "if (!row) throw new HttpError(404, \"not_found\");", ""]],
  ownWordMissing: [["app.ts", "warnNotice(\"talk_delete_failed\")", "logger.error(\"maintenance\")"]],
  insideThePass: [["app.ts", "await deleteExpiredReports(maintenancePool);",
    "await deleteExpiredReports(maintenancePool); await deleteOldTalkRequests(maintenancePool, 24);"],
  ["app.ts", ".then(() => deleteOldTalkRequests(maintenancePool, config.TALK_REQUEST_RETENTION_HOURS))", ".then(() => undefined)"]],
  onePortion: [[R, "DELETE_PORTIONS_PER_PASS = 10", "DELETE_PORTIONS_PER_PASS = 1"]],
  tenSecondsEarly: [[R, "<= statement_timestamp() -", "<= statement_timestamp() + interval '11 seconds' -"]],
};

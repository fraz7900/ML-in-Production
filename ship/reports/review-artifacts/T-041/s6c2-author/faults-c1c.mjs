const T = ["src/talk/accept.test.ts"];
const one = (file, from, to) => ({ tests: T, edits: [[file, from, to]] });
const A = "talk/accept.ts";

export const FAULTS = {
  "yes-without-its-limit": one(A, "      ACCEPT_BUDGET_MS)\n", "      undefined)\n"),
  "limit-of-ten-seconds": one(A, "const ACCEPT_BUDGET_MS = 3_000;", "const ACCEPT_BUDGET_MS = 10_000;"),
  "waiting-yes-is-a-conflict": one(A, "if (row.status === \"accepted\") return undefined;", ""),
  "repeat-reads-no-sign-in": one(A, "if (!await stillSignedIn(db, session.accountId, session.tokenHash)) throw", "if (false) throw"),
  "no-sweep-when-the-room-throws": { tests: T, edits: [[A, "  try {\n    if (call.state", "  {\n    if (call.state"],
    [A, "  } finally {\n    // The other", "    // The other"]] },
  "expired-yes-fails-on-a-refused-row": one(A, "tellEnd(deliver, services.delivery, ended!);",
    "talkUpdated(deliver, services.delivery, ended!);"),
  "action-fails-on-a-refused-row": { tests: T, edits: [["talk/end.ts", "  tellEnd(deliver, delivery, ended!);",
    "  talkUpdated(deliver, delivery, ended!);"]] },
  "expired-told-before-commit": one(A, "tellEnd(deliver, services.delivery, ended!);",
    "tellEnd(((who, run) => who.forEach((x) => void run(x))) as unknown as Deliver, services.delivery, ended!);"),
  "told-before-commit": one(A, "  talkUpdated(deliver, services.delivery, { ...row, status: \"accepted\"",
    "  talkUpdated(((who, run) => who.forEach((x) => void run(x))) as unknown as Deliver, services.delivery, { ...row, status: \"accepted\""),
  "cleanup-pending-ignored": one(A, " || call.cleanupPending) throw", ") throw"),
};

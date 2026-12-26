// My own faults: [file, text, instead]. Each has to fit exactly once.
const codes = ["src/staff/codes.test.ts"];
const reg = [...codes, "src/auth/invitations.test.ts"];
const old = "status !== \"closed\"";
export const FAULTS = {
  "use-ignores-the-link": { tests: reg, edits: [["auth/replace.ts", "linkedTo = result.afterAccountId;", "linkedTo = null;"]] },
  "use-takes-no-key": { tests: reg, edits: [["auth/replace.ts", "const key = await lockAccountForStatus(db, linkedTo);", "const key = true;"]] },
  "use-of-a-living-one": { tests: reg, edits: [["auth/replace.ts", `if (old?.${old}) throw new HttpError(403, "invitation_required");`, "if (!old) throw new HttpError(403, \"invitation_required\");"]] },
  "use-beside-a-living-one": { tests: reg, edits: [["auth/replace.ts", "if (await one(db, \"SELECT 1 FROM accounts WHERE line_id = $1 AND status <> 'closed'\", [lineId]))", "if (false as boolean)"]] },
  "use-carries-nothing": { tests: codes, edits: [["auth/replace.ts", "  await carryOver(db, oldId, response.accountId);\n", ""]] },
  "use-carries-no-restriction": { tests: codes, edits: [["auth/replace.ts", "FROM call_kind_restrictions WHERE account_id = $1", "FROM call_kind_restrictions WHERE account_id = $1 AND false"]] },
  "make-takes-no-key": { tests: codes, edits: [["staff/codes.ts", "const key = await lockAccountForStatus(db, after);", "const key = true;"]] },
  "make-names-the-one-typed": { tests: codes, edits: [["staff/codes.ts", "ORDER BY closed_at DESC NULLS LAST, id DESC LIMIT 1", "ORDER BY closed_at ASC LIMIT 1"]] },
  "make-for-a-barred-one": { tests: codes, edits: [["staff/codes.ts", "if (row.status === \"suspended\" || row.status === \"banned\") return { answer: \"barred\" };\n        if", "if"]] },
  "make-writes-no-line": { tests: codes, edits: [["staff/codes.ts", "      await writeStaffLog(db, { staff, action: \"invite\" });\n", ""]] },
  "make-unsure-is-not-stored": { tests: codes, edits: [["staff/codes.ts", "      await writeStaffLog(db, { staff, action: \"invite\" });\n      wrote = true;", "      await writeStaffLog(db, { staff, action: \"invite\" });"]] },
  "close-a-barred-one": { tests: codes, edits: [["staff/codes.ts", "      if (row.status === \"suspended\" || row.status === \"banned\") return { answer: \"barred\" };\n      const SILENT", "      const SILENT"]] },
  "close-writes-no-erasure": { tests: codes, edits: [["staff/codes.ts", "FROM (SELECT clock_timestamp() AS t) AS now`,\n          [accountId", "FROM (SELECT clock_timestamp() AS t) AS now WHERE false`,\n          [accountId"]] },
  "close-erases-after-a-year": { tests: codes, edits: [["staff/codes.ts", "const ERASE_WITHIN_SECONDS = 30 *", "const ERASE_WITHIN_SECONDS = 365 *"]] },
  "close-tells-nobody": { tests: codes, edits: [["staff/codes.ts", "        onEnded: (ended) => sayEnded(db, ended),\n", ""]] },
  "close-skips-the-call": { tests: codes, edits: [["staff/codes.ts", "heldCall: \"wait\"", "heldCall: \"skip\""]] },
  "close-unsure-is-not-stored": { tests: codes, edits: [["staff/codes.ts", "      wrote = true;\n      return { answer: \"done\" };\n    });", "      return { answer: \"done\" };\n    });"]] },
  // J3c
  "guard-loses-the-log-word": { tests: ["src/auth/close-account.test.ts"], edits: [["auth/close-account.ts", "false, error.logCode)", "false)"]] },
  "any-angle-is-refused": { tests: ["src/settings-list.test.ts"], edits: [["config.ts", "!/^\\s*<.*>\\s*$/.test(value)", "!/[<>]/.test(value)"]] },
  "quoted-placeholder-passes": { tests: ["src/settings-list.test.ts"], edits: [["config.ts", " && !readmePlaceholders.some((text) => value.includes(text))", ""]] },
  "any-word-in-quotes-passes": { tests: ["src/settings-list.test.ts"], edits: [["config.ts", ", \"<any word>\"]", "]"]] },
  "ready-late-answer-counts": { tests: ["src/ready.test.ts"], edits: [["ready.ts", "return good && left() > 0;", "return good;"]] },
  "upgrade-limit-3": { tests: ["src/upgrade.test.ts"], edits: [["app.ts", "UPGRADE_LIMIT_MS = 30_000", "UPGRADE_LIMIT_MS = 3_000"]] },
  "upgrade-limit-3-and-no-timer": { tests: ["src/upgrade.test.ts"], only: "lets go after the time limit|ends a permitted sign-in", edits: [
    ["app.ts", "UPGRADE_LIMIT_MS = 30_000", "UPGRADE_LIMIT_MS = 3_000"], ["app.ts", "    socket.setTimeout?.(UPGRADE_LIMIT_MS, () => socket.destroy());\n", ""]] },
  // Not a fault: the repair I propose for F-T-053-531. The newest closed account of the line, under its own key too.
  "repair-newest-at-the-use": { tests: codes, edits: [["auth/replace.ts",
    "      return { kind: \"created\", response: await succeed(db, input, linkedTo, lineId) };",
    "      const newest = (await one<{ id: string }>(db, \"SELECT id FROM accounts WHERE line_id = $1 AND status = 'closed' ORDER BY closed_at DESC, id DESC LIMIT 1\", [lineId]))!.id;\n      if (newest !== linkedTo) await lockAccountForStatus(db, newest);\n      return { kind: \"created\", response: await succeed(db, input, newest, lineId) };"]] },
  "upgrade-limit-20": { tests: ["src/upgrade.test.ts"], only: "ends a permitted sign-in", edits: [["app.ts", "UPGRADE_LIMIT_MS = 30_000", "UPGRADE_LIMIT_MS = 20_000"]] },
};

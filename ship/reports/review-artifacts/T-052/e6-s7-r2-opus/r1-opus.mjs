// Opus review of T-052 S7: plants ONE fault (S7O_FAULT) while a source is loaded; no file under src/ is changed.
// Each `from` must be found exactly once, else the load fails; each planted load adds a line to mark-<fault>.txt.
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const E = "src/safety/erase/";
const barredForGood = [["(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),",
  "(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b), (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_a), (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_b),"],
  ["SELECT id FROM accounts WHERE closed_at IS NOT NULL UNION", "SELECT id FROM accounts WHERE closed_at IS NOT NULL OR barred_at IS NOT NULL UNION"]];

export const FAULTS = {
  0: [],
  // a bar alone ends a chat for good
  1: [[E + "ended.ts", ...barredForGood[0]], [E + "ended.ts", ...barredForGood[1]]],
  // an account that was deleted while barred, and stays barred, is never due (only closed_at counts)
  2: [[E + "ended.ts", "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${account}.id)\n)`;", "  NULL\n)`;"]],
  // the chats of such an account never end for good
  3: [[E + "ended.ts", `  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = \${friendship}.account_a),
  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = \${friendship}.account_b)`, "  NULL"]],
  // the profile step leaves the content of the profile
  4: [[E + "profile-step.ts", "interests = '{}', languages = '{}', bio = '',", ""]],
  // the profile step does not raise `used`
  5: [[E + "profile-step.ts", "used = ${raisedUseMarkSql},", ""]],
  // the profile step takes the bar's reason, end and phone mark from somebody who is still barred
  6: [[E + "profile-step.ts", "receive_calls = false,", "receive_calls = false, status_reason = NULL, suspended_until = NULL, install_hash = NULL,"]],
  // a call goes although a webhook for its room still waits
  7: [[E + "call-step.ts", `["room_provisioning", "call_id", "started_at", ""],
  ["livekit_inbox", "room_name", "received_at", " AND state = 'pending'"]]`, `["room_provisioning", "call_id", "started_at", ""]]`]],
  // a held request is never erased
  8: [[E + "ended.ts", "`(${requestUnknownSql(request, line)} AND", "`(NOT ${request}.held AND ${requestUnknownSql(request, line)} AND"]],
  // the notice rows of an ended pair stay
  9: [[E + "consent-step.ts", `"consents", "pair_notice"]`, `"consents"]`]],
  // quiet hours and practice switch are left
  10: [[E + "profile-step.ts", "client_version = NULL, quiet_hours = NULL,", "client_version = NULL,"]],
  // an account closed without a deletion asked for (a new account on the same phone, staff) is never due
  11: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`LEAST("]],
  // its chats never end for good
  12: [[E + "ended.ts", `  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_a),
  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_b),`, ""]],
  // the clock instead of the line
  13: [[E + "ended.ts", `"(SELECT line FROM erase_line WHERE id = 1)"`, `"(statement_timestamp() - interval '48 hours')"`]],
  // reports of an old message end 20 h after a deletion, and 48 h after a block
  14: [["src/safety/routes.ts", "AND (${msgEnded} IS NULL OR ${msgEnded} >= ${eraseLineSql})\n      `, [body.messageId",
    "AND (${msgEnded} IS NULL OR ${msgEnded} >= ${eraseLineSql}) AND NOT EXISTS (SELECT 1 FROM accounts x WHERE x.id = $2 AND x.closed_at < now() - interval '30 hours')\n      `, [body.messageId"]],
  // a header tells a deleted account from a block
  15: [["src/profiles.ts", `app.get("/v1/profiles/:accountId", async (request) => {`, `app.get("/v1/profiles/:accountId", async (request, reply) => {`],
    ["src/profiles.ts", `if (!row) throw new HttpError(404, "not_found");
    return cardOf(row);
  });

  app.get("/v1/discovery"`, `if (!row && await one(pool, "SELECT 1 FROM accounts WHERE id = $1 AND status = 'closed'", [other])) reply.header("x-account", "closed");
    if (!row) throw new HttpError(404, "not_found");
    return cardOf(row);
  });

  app.get("/v1/discovery"`]],
  // a held room that settles: the call then goes, but its pair is no longer listed (the room word stays for ever)
  16: [[E + "last-step.ts", "AND NOT ${consentEraseWorkSql(friendship)} AND NOT ${callEraseWorkSql(friendship)})`",
    "AND NOT ${consentEraseWorkSql(friendship)} AND NOT ${callEraseWorkSql(friendship)} AND NOT EXISTS (SELECT 1 FROM room_cleanup))`"]],
  // the line moves by itself after a jump of up to 40 h
  17: [[E + "line.ts", "- line > interval '24 hours'", "- line > interval '40 hours'"]],
  // a bar alone makes the profile due (28 days)
  18: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`LEAST(\n  ${account}.closed_at, ${account}.barred_at,"],
    [E + "ended.ts", ...barredForGood[1]]],
  // the opener columns stay when the chat is erased
  20: [[E + "chat-step.ts", `SET opener_asked_by = NULL,
           opener_prompt_id = NULL,
           opener_language = NULL,
           opener_interest = NULL,
           chat_erased_at`, "SET chat_erased_at"]],
  // the bio alone stays (languages and interests are emptied)
  21: [[E + "profile-step.ts", "languages = '{}', bio = '',", "languages = '{}',"]],
  // the bare row of a pair goes when the second of the two is erased, not the first
  19: [[E + "last-step.ts", `EXISTS (SELECT 1 FROM accounts a
  WHERE a.id IN (\${friendship}.account_a, \${friendship}.account_b) AND a.profile_erased_at IS NOT NULL)`, `NOT EXISTS (SELECT 1 FROM accounts a
  WHERE a.id IN (\${friendship}.account_a, \${friendship}.account_b) AND a.profile_erased_at IS NULL)`]],
};

// S7O_FAULT="1,2": each fault is a project of its own in one run, so that two workers try two faults side by side.
FAULTS["00"] = [];
const wanted = (process.env.S7O_FAULT ?? "0").split(",");
for (const fault of wanted) if (!FAULTS[fault]) throw new Error(`no fault ${fault}`);

// S7O_PROBE=1: what the fixed run really reaches, read by the test's own eyes at the end of every round and at the close.
const PROBE = [
  ["    const first = last;\n", `    const first = last;
    { const s = (globalThis as any).__s7o ??= new Map(); const n = (k: string, c: boolean) => { if (c) s.set(k, (s.get(k) ?? 0) + 1); };
      for (const r of last.get("accounts")!.values()) {
        const era = last.get("account_erasures")!.get(r.id as string);
        n("round with a barred account", r.barred_at !== null && r.status !== "closed");
        n("barred over 48 h", r.barred_at !== null && r.status !== "closed" && Date.now() - Date.parse(r.barred_at as string) > 48 * 3.6e6);
        n("barred over 48 h with an open friendship", r.barred_at !== null && r.status !== "closed" && Date.now() - Date.parse(r.barred_at as string) > 48 * 3.6e6 && [...last.get("friendships")!.values()].some((f) => (f.account_a === r.id || f.account_b === r.id) && f.removed_at === null));
        n("deleted and still barred", Boolean(era) && r.closed_at === null);
        n("closed without asking", !era && r.closed_at !== null);
        n("profile_set", r.profile_set === true); n("bio", r.bio !== ""); n("interests", (r.interests as unknown[]).length > 0);
        n("quiet_hours", r.quiet_hours !== null); n("status_reason after deletion", Boolean(era) && r.status_reason !== null);
      }
      n("held request", [...last.get("friend_requests")!.values()].some((r) => r.held));
      n("pair_notice rows", last.get("pair_notice")!.size > 0); n("consent_ops rows", last.get("consent_ops")!.size > 0);
      n("pending inbox", [...last.get("livekit_inbox")!.values()].some((r) => r.state === "pending"));
      n("opener", [...last.get("friendships")!.values()].some((r) => r.opener_asked_by !== null));
      n("restriction", last.get("call_kind_restrictions")!.size > 0);
      n("round", true);
    }
`],
  ["  const close = async () => {\n", `  const close = async () => {
    (await import("node:fs")).appendFileSync(process.env.S7O_OUT!, JSON.stringify({ seed, stats: Object.fromEntries((globalThis as any).__s7o ?? []), count, heard: [...heard], log }, null, 1) + "\\n");
    (globalThis as any).__s7o = undefined;
`],
];

const planted = (fault, plan = FAULTS[fault]) => ({
  name: "s7o-faults", enforce: "pre",
  transform(code, id) {
    const file = id.split("?")[0];
    let text = code;
    for (const [target, from, to] of plan) {
      if (!file.endsWith("/services/backend/" + target)) continue;
      if (text.split(from).length !== 2) throw new Error(`fault ${fault}: the place in ${target} was found ${text.split(from).length - 1} times`);
      text = text.replace(from, () => to);
      appendFileSync(`${here}/mark-${fault}.txt`, `${target}\n`);
    }
    if (process.env.S7O_PROBE && file.endsWith(E + "test-s7-world.ts")) {
      for (const [from, to] of PROBE) {
        if (text.split(from).length !== 2) throw new Error("probe place not found once");
        text = text.replace(from, () => to);
      }
    }
    // S7O_WHY=file: the error that the loop swallows, so that a red by the bare word can be explained.
    if (process.env.S7O_WHY && file.endsWith(E + "queue.ts")) {
      const from = "try { result = await queue.step(item.id); } catch { turns.failed(); }";
      if (text.split(from).length !== 2) throw new Error("why place not found once");
      text = text.replace(from, () => `try { result = await queue.step(item.id); } catch (e: any) { (await import("node:fs")).appendFileSync(process.env.S7O_WHY!, JSON.stringify({ fault: ${JSON.stringify(fault)}, message: e?.message, code: e?.code, constraint: e?.constraint, detail: String(e?.detail).slice(0, 700) }) + "\\n"); turns.failed(); }`);
    }
    return text === code ? undefined : { code: text, map: null };
  },
});

// S7O_HOLD=1: which older tests of the repository hold a fault that S7 lets through.
const old = (...names) => names.map((name) => `**/safety/erase/${name}.test.ts`);
const HOLD = { 13: old("loop", "line", "f7-clock"), 18: ["**/safety/erase/[a-r]*.test.ts", "**/auth/*.test.ts", "**/staff/*.test.ts", "**/suspend*.test.ts"], 1: old("ended", "f7-story"), 2: old("profile-step"), 3: old("ended", "f7-story"), 5: old("profile-step"), 6: old("profile-step"),
  7: old("call-step"), 8: [...old("loop-all", "last-step-finish"), "**/friend-request-end.test.ts"], 10: old("profile-step"),
  11: old("profile-step"), 12: old("ended", "f7-story"), 14: old("f7-story", "reports-by-line"), 20: old("chat-step"), 21: old("profile-step") };

// S7O_SEEDS="21-28,29-36" with S7O_FAULT="0,00": seeds of my own choice, one range for each project.
const RANGES = (process.env.S7O_SEEDS ?? "").split(",").filter(Boolean).map((range) => range.split("-").map(Number));
const seeds = (i) => ({ name: "s7o-seeds", enforce: "pre", transform(code, id) {
  if (!RANGES[i] || !id.split("?")[0].endsWith(E + "s7-model.test.ts")) return undefined;
  const from = "process.env.S7_SEED ? [Number(process.env.S7_SEED)]";
  if (code.split(from).length !== 2) throw new Error("seed place not found once");
  const list = Array.from({ length: RANGES[i][1] - RANGES[i][0] + 1 }, (_, n) => RANGES[i][0] + n);
  return { code: code.replace(from, () => `true ? ${JSON.stringify(list)}`), map: null };
} });

export default { root: process.cwd(), test: { projects: wanted.map((fault, i) => ({ root: process.cwd(), plugins: [planted(fault), seeds(i)],
  // S7O_GAPS=1: my own cases, which stand beside this file, instead of the files under src/.
  test: { name: `fault${fault}`, ...(process.env.S7O_GAPS ? { dir: here, include: [`${here}/gaps.test.ts`], globals: true } : process.env.S7O_HOLD ? { dir: "src", include: HOLD[fault] } : { dir: "src" }), testTimeout: 15_000, hookTimeout: 15_000 } })) } };

// Opus, round 2 of T-052 S7. FAULTS="o1:cases,a:split:model,m3:model+cases": each entry is a project of its own, with one
// fault planted while a source is loaded; no file under src/ is changed. A `from` that is not found exactly once throws.
// Each planted load writes a line to marks.txt; the error that the loop swallows goes to why.txt.
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FAULTS as R1 } from "./r1-opus.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const E = "src/safety/erase/";
const RAW = "const friendship = (await one<FriendRow>(db, \"SELECT * FROM friendships WHERE id = $1\", [id]))!;";

const ASTRA = {
  split: [[E + "chat-step.ts", "if (batch.deleted > 0) {", `if (batch.deleted > 0) {
    await pool.query("UPDATE friendships SET opener_asked_by=NULL,opener_language=NULL,opener_interest=NULL,opener_prompt_id=NULL WHERE id=$1 AND opener_prompt_id IS NOT NULL",[friendshipId]);`]],
  hidden: [[E + "chat-step.ts", "if (batch.deleted > 0) {", `if (batch.deleted > 0) {
    const client=await pool.connect();
    try {
      await client.query("CREATE OR REPLACE FUNCTION pg_temp.flip() RETURNS integer LANGUAGE plpgsql AS $$ DECLARE n integer; BEGIN UPDATE accounts SET receive_calls = NOT receive_calls WHERE profile_erased_at IS NULL; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$");
      await client.query("SELECT pg_temp.flip() AS n"); await client.query("SELECT pg_temp.flip() AS n");
    } finally {client.release()}`]],
  hash: [["src/auth/small-clean.ts", "sign_in_kept_until <= clock_timestamp()", "sign_in_kept_until + interval '12 hours' <= clock_timestamp()"]],
  expiry: [["src/auth/invitations.ts", "WHERE expires_at <= clock_timestamp() - interval '24 hours'", "WHERE expires_at <= clock_timestamp() - interval '12 hours'"]],
  go: [[E + "main.ts", "const result = await goOnLine(pool);", `const result = await goOnLine(pool);
    await pool.query("UPDATE reports SET evidence_text=NULL,evidence_sent_at=NULL WHERE evidence_text IS NOT NULL");`]],
  temporary: [["src/consent/routes.ts", "const body = parse(CallConsentUpdate, request.body);", `const body = parse(CallConsentUpdate, request.body);
    if (!v2 && (await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount) {
      await pool.query(body.enabled?"INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING":"DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2",[id,me]);
      throw new HttpError(404,"not_found");
    }`]],
  endings: [["src/calls/end.ts", 'by === fresh.callee ? "declined" : "cancelled"', '"declined"']],
  line: [[E + "line.ts", "(now - interval '48 hours') AS target,", "(now - interval '48 hours') + interval '30 minutes' AS target,"]],
  room: [[E + "call-step.ts", "if (!rows.length) {", `if (!rows.length) {
    await db.query("DELETE FROM call_participants WHERE call_id IN (SELECT id FROM calls WHERE friendship_id=$1)",[friendshipId]);`]],
  evidence: [[E + "chat-step.ts", "if (batch.deleted > 0) {", `if (batch.deleted > 0) {
    await pool.query("UPDATE reports SET evidence_text='gone' WHERE evidence_text IS NOT NULL");`]],
  ids: [["src/friends.ts", "return listResponse(FriendRequest, rows.map((row) =>", `const accepted=rows.filter(r=>r.status==="accepted");
    if (accepted.length>1 && (await pool.query("SELECT 1 FROM accounts WHERE status='closed' AND id=ANY($1)", [accepted.map(r=>r.recipient)])).rowCount) {
      for (const r of accepted) r.id=accepted[0]!.id;
    }
    return listResponse(FriendRequest, rows.map((row) =>`]],
  // the call routes write for an erased pair: what the probe of round 1 (2111) never sent
  tokenAfter: [["src/calls/routes.ts", "@@token", ""]],
};

const early = (file) => [E + file, 'import { dueForChatEraseSql } from "./ended.js";', `import { dueForChatEraseSql as due0 } from "./ended.js";
const dueForChatEraseSql = (f: string, line = "(SELECT line + interval '1 hour' FROM erase_line WHERE id = 1)"): string => due0(f, line).replaceAll("48 hours", "47 hours");`];
const earlyList = [E + "all-queues.ts", "AND ${dueForChatEraseSql(friendship, line)} AND ${work}`;",
  "AND ${dueForChatEraseSql(friendship, \"(SELECT line + interval '1 hour' FROM erase_line WHERE id = 1)\").replaceAll(\"48 hours\", \"47 hours\")} AND ${work}`;"];

// Mine. Each breaks a sentence of the design or of the README.
const MINE = {
  // §5 "the earlier of asked_at and closed_at": closed_at first, so a lift that closes later puts the day off
  laterClosed: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`COALESCE(\n  ${account}.closed_at,"]],
  // §2 "the earliest of these times": the latest decides when a chat ended for good
  latestEnd: [[E + "ended.ts", "export const endedForGoodAtSql = (friendship: string): string => `LEAST(", "export const endedForGoodAtSql = (friendship: string): string => `GREATEST("]],
  // 433: the confirm of version 3 and of version 2, and the switch of version 3, no longer ask whether the pair is open
  v3confirm: [["src/consent/v3.ts", "const { scope } = await openPairRequest(db, services, id, me, false, arrival.arrivedAt);",
    "const scope = { era: await readServingEra(db, services.config.CONSENT_ERA) };"]],
  v2confirm: [["src/consent/routes.ts", "const friendship = await keyedActiveFriendship(db, id, me);\n      return CallConsentConfirmed", RAW + "\n      return CallConsentConfirmed"]],
  v3put: [["src/consent/v3.ts", "const request = await openPairRequest(db, services, id, me, !update.enabled, arrival.arrivedAt);",
    `${RAW}
  const request: PairRequest = { friendship, scope: { friendshipId: id, account: me, friend: otherFriend(friendship, me), era: await readServingEra(db, services.config.CONSENT_ERA) }, arrivedAt: arrival.arrivedAt };`]],
  // an hour early or late at each kind of row
  hashEarly: [["src/auth/small-clean.ts", "sign_in_kept_until <= clock_timestamp()", "sign_in_kept_until <= clock_timestamp() + interval '1 hour'"]],
  hashLate: [["src/auth/small-clean.ts", "sign_in_kept_until <= clock_timestamp()", "sign_in_kept_until <= clock_timestamp() - interval '1 hour'"]],
  codeEarly: [["src/auth/invitations.ts", "WHERE expires_at <= clock_timestamp() - interval '24 hours'", "WHERE expires_at <= clock_timestamp() - interval '23 hours'"]],
  codeLate: [["src/auth/invitations.ts", "WHERE expires_at <= clock_timestamp() - interval '24 hours'", "WHERE expires_at <= clock_timestamp() - interval '25 hours'"]],
  profileEarly: [[E + "ended.ts", "<= (SELECT LEAST(${line} + interval '48 hours', statement_timestamp()) - interval '672 hours'", "<= (SELECT LEAST(${line} + interval '48 hours', statement_timestamp()) - interval '671 hours'"]],
  profileLate: [[E + "ended.ts", "<= (SELECT LEAST(${line} + interval '48 hours', statement_timestamp()) - interval '672 hours'", "<= (SELECT LEAST(${line} + interval '48 hours', statement_timestamp()) - interval '721 hours'"]],
  consentEarly: [early("consent-step.ts"), earlyList],
  callEarly: [early("call-step.ts"), earlyList],
  requestEarly: [[E + "ended.ts", "`${request}.expires_at < ${line}`", "`${request}.expires_at < ${line} + interval '1 hour'`"],
    [E + "ended.ts", "AND ${request}.expires_at <= statement_timestamp() - interval '48 hours')`;", "AND ${request}.expires_at <= statement_timestamp() - interval '47 hours')`;"]],
  // `used`
  usedSenderOnly: [[E + "request-step.ts", "WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [[row.sender, row.recipient]]);", "WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [[row.sender]]);"]],
  usedAlways: [[E + "profile-step.ts", "used = ${raisedUseMarkSql},", "used = 'reached',"]],
  usedNoProfile: [["src/auth/replace.ts", "WHEN a.profile_set OR EXISTS", "WHEN EXISTS"]],
  usedNoAccepted: [["src/auth/replace.ts", "WHERE r.recipient = a.id AND NOT r.held AND r.status = 'accepted') THEN 3", "WHERE r.recipient = a.id AND NOT r.held AND r.status = 'nothing') THEN 3"]],
  usedClosedDeclined: [["src/auth/replace.ts", "WHEN a.status <> 'closed'\n    AND EXISTS", "WHEN EXISTS"]],
  usedLowered: [[E + "use-mark.ts", "[GREATEST(${storedRank}, (${observedUseRankSql}))]", "[(${observedUseRankSql})]"]],
  // a cancelled, an expired call is never erased
  callCancelled: [[E + "call-step.ts", "c.state IN ('ended', 'expired', 'declined', 'cancelled')", "c.state IN ('ended', 'expired', 'declined')"]],
  callExpired: [[E + "call-step.ts", "c.state IN ('ended', 'expired', 'declined', 'cancelled')", "c.state IN ('ended', 'declined', 'cancelled')"]],
  // go-on sets the line to the clock itself
  goFar: [[E + "line.ts", "SET line = GREATEST(j.line, j.target)", "SET line = CASE WHEN $2::boolean THEN j.target + interval '40 hours' ELSE GREATEST(j.line, j.target) END"]],
  // the write stamps of the consent stay on the row
  stampsStay: [[E + "consent-step.ts", 'zeroed: ["consent_generation_a", "consent_generation_b", "consent_write_stamp_a", "consent_write_stamp_b"]', 'zeroed: ["consent_generation_a", "consent_generation_b"]']],
  // the two worlds: a request of somebody who deleted vanishes from L's list, one of a blocker stays "cancelled"
  requestVanishes: [["src/friends.ts", "WHERE (sender = $1 OR (recipient = $1 AND NOT held)) AND ${knownRequest}", "WHERE (sender = $1 OR (recipient = $1 AND NOT held)) AND NOT EXISTS (SELECT 1 FROM accounts x WHERE x.id = r.sender AND x.id <> $1 AND x.status = 'closed') AND ${knownRequest}"]],
  // the time of a request read by L is moved by 20 minutes when the other one deleted
  twentyMinutes: [["src/friends.ts", "SELECT *, clock_timestamp() AS as_of FROM friend_requests r", "SELECT r.id, r.sender, r.recipient, r.intro_prompt_id, r.intro_language, r.intro_interest, r.status, r.created_at, r.held, r.expires_at + CASE WHEN EXISTS (SELECT 1 FROM accounts x WHERE x.id IN (r.sender, r.recipient) AND x.status = 'closed') THEN interval '20 minutes' ELSE interval '0' END AS expires_at, clock_timestamp() AS as_of FROM friend_requests r"]],
  none: [],
};

const FAULTS = { none: [] };
for (const [name, plan] of Object.entries(R1)) FAULTS[`o${name}`] = plan;
for (const [name, plan] of Object.entries(ASTRA)) if (name !== "tokenAfter") FAULTS[`a-${name}`] = plan;
for (const [name, plan] of Object.entries(MINE)) FAULTS[name] = plan;

const FILES = { model: ["**/s7-model.test.ts"], cases: ["**/s7-cases.test.ts"], worlds: ["**/s7-worlds.test.ts"],
  // the older tests of the area: does one of them hold what S7 lets through?
  old: ["**/safety/erase/[a-r]*.test.ts", "**/safety/*.test.ts", "**/auth/*.test.ts", "**/friend*.test.ts"],
  consent: ["**/safety/erase/f7-story.test.ts", "**/safety/erase/closings.test.ts", "**/consent*.test.ts", "**/consent/*.test.ts"] };

const GAPS = [here + "/gaps.test.ts"];
const planted = (name) => ({ name: "s7r2-faults", enforce: "pre", transform(code, id) {
  const file = id.split("?")[0];
  let text = code;
  for (const [target, from, to] of FAULTS[name]) {
    if (!file.endsWith("/services/backend/" + target)) continue;
    if (text.split(from).length !== 2) throw new Error(`fault ${name}: found ${text.split(from).length - 1} times in ${target}`);
    text = text.replace(from, () => to);
    appendFileSync(`${here}/marks.txt`, `${name} ${target}\n`);
  }
  if (file.endsWith(E + "queue.ts")) {
    const from = "try { result = await queue.step(item.id); } catch { turns.failed(); }";
    if (text.split(from).length !== 2) throw new Error("why place");
    text = text.replace(from, () => `try { result = await queue.step(item.id); } catch (e: any) { (await import("node:fs")).appendFileSync(${JSON.stringify(`${here}/why.txt`)}, ${JSON.stringify(name)} + " " + String(e?.message).slice(0, 200) + "\\n"); turns.failed(); }`);
  }
  if (process.env.S7R2_SEEDS && file.endsWith(E + "s7-model.test.ts")) {
    const from = "process.env.S7_SEED ? [Number(process.env.S7_SEED)]";
    if (text.split(from).length !== 2) throw new Error("seed place");
    text = text.replace(from, () => `true ? [${process.env.S7R2_SEEDS}]`);
  }
  return text === code ? undefined : { code: text, map: null };
} });

const wanted = (process.env.FAULTS ?? "none:cases").split(",").map((entry) => entry.split(":"));
export default { root: process.cwd(), test: { projects: wanted.map(([name, files]) => {
  if (!FAULTS[name]) throw new Error(`no fault ${name}`);
  return { root: process.cwd(), plugins: [planted(name)], test: { name: `${name}@${files}`, ...(files === "gaps" ? { dir: here, globals: true, include: GAPS } : { dir: "src", include: files.split("+").flatMap((file) => FILES[file]) }), testTimeout: 15_000, hookTimeout: 15_000 } };
}) } };

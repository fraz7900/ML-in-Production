// Fresh Opus, T-052 S5, question 7: the token door's answer for each state of a call, viewer and reason. The same file runs on the
// head and, with FAULT=baseDoor, on the two files of the base; the two lists must be equal.
import { writeFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import type { Media } from "@src/rooms/media.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const rooms = new Map<string, { sid: string; nonce: string }>();
let asked: string[] = [];
const media: Media = {
  probe: async (id) => { asked.push("probe"); return rooms.get(id) ?? null; },
  open: async (id, nonce) => { asked.push("open"); rooms.set(id, { sid: `RM_${id}`, nonce }); return `RM_${id}`; },
  occupied: async () => false, close: async (id) => { asked.push("close"); rooms.delete(id); }, rooms: async () => [], participants: async () => [], remove: async () => undefined,
};
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);
const set = (what: string) => (call: TestCall) => sql(`UPDATE calls SET ${what} WHERE id = $1`, [call.id]);
const account = (who: "caller" | "callee", what: string) => (call: TestCall) => sql(`UPDATE accounts SET ${what} WHERE id = $1`, [call[who].accountId]);
const pair = (what: string) => (call: TestCall) => sql(`UPDATE friendships SET ${what} WHERE id = $1`, [call.friendshipId]);
const consentOff = (who: "caller" | "callee") => (call: TestCall) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [call.friendshipId, call[who].accountId]);
const cases: Record<string, (call: TestCall) => Promise<unknown>> = {
  live: async () => undefined, ringing: set("state = 'ringing', accepted_at = NULL"),
  "ring over": set("state = 'ringing', accepted_at = NULL, created_at = created_at - interval '5 minutes', ring_expires_at = ring_expires_at - interval '5 minutes'"),
  "deadline over": set("created_at = created_at - interval '1 day', ring_expires_at = ring_expires_at - interval '1 day', accepted_at = accepted_at - interval '1 day'"),
  ended: set("state = 'ended'"), expired: set("state = 'expired'"), declined: set("state = 'declined'"), cancelled: set("state = 'cancelled'"),
  "another session accepted": set("accept_session_digest = translate(accept_session_digest, '0123456789abcdef', '123456789abcdef0')"),
  "blocked by callee": (call) => sql("INSERT INTO blocks VALUES ($1, $2)", [call.callee.accountId, call.caller.accountId]),
  "removed just now": pair("removed_at = now()"), "removed 47 hours ago": pair("removed_at = now() - interval '47 hours'"),
  "removed 49 hours ago": pair("removed_at = now() - interval '49 hours'"),
  "ended, removed 49 hours ago": async (call) => { await set("state = 'ended'")(call); await pair("removed_at = now() - interval '49 hours'")(call); },
  "caller suspended": account("caller", "status = 'suspended'"), "callee suspended": account("callee", "status = 'suspended'"),
  "callee banned": account("callee", "status = 'banned'"), "caller not adult": account("caller", "declared_adult = false"),
  "caller's consent off": consentOff("caller"), "callee's consent off": consentOff("callee"),
  "clean-up open": (call) => sql("INSERT INTO room_cleanup (call_id) VALUES ($1)", [call.id]),
  "provisioning open": (call) => sql("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'n' || $1, 'repair', 'ambiguous')", [call.id]),
  "room gone": async (call) => { rooms.delete(call.id); }, "room of another nonce": async (call) => { rooms.set(call.id, { sid: "RM_other", nonce: "other" }); },
};

it("answers", async () => {
  const people = callPeople(app, suite.pool);
  await sql("UPDATE erase_line SET line = now() - interval '48 hours'");
  const list: string[] = [];
  const ask = async (name: string, who: string, by: Person, id: string) => {
    asked = [];
    const reply = await people.send("POST", `/v1/calls/${id}/token`, by);
    const body = reply.json<Record<string, unknown>>();
    const shown = JSON.stringify(Object.fromEntries(Object.entries(body).map(([key, value]) => [key, /requestId|token|expires/i.test(key) ? "*" : value])))
      .replaceAll(id, "<id>").replaceAll(/cp_[\w-]+/g, "<identity>").replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>");
    list.push(`${name} | ${who} | ${reply.statusCode} ${shown} | ${asked.join(",")}`);
  };
  const stranger = await people.person();
  for (const [name, change] of Object.entries(cases)) {
    for (const who of ["caller", "callee", "stranger"] as const) {
      const call = await people.friendCall("accepted");
      await change(call);
      await ask(name, who, who === "stranger" ? stranger : call[who], call.id);
    }
  }
  for (const [name, state] of [["practice live", "accepted"], ["practice ended", "ended"]] as const) {
    for (const who of ["caller", "callee", "stranger"] as const) {
      const call = await people.practiceCall();
      if (state === "ended") await set("state = 'ended', ended_at = now(), end_kind = 'hangup'")(call);
      await ask(name, who, who === "stranger" ? stranger : call[who], call.id);
    }
  }
  await ask("never", "caller", stranger, newOpaqueId("call"));
  writeFileSync(new URL(`answers-${process.env.FAULT ?? "head"}.txt`, import.meta.url), `${list.join("\n")}\n`);
  expect(list.length).toBe(Object.keys(cases).length * 3 + 7);
}, 200_000);

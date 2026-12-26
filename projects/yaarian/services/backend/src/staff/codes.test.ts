// T-053 K3c1: linked invitation codes, registration with a linked code, and closing an account for its owner.
import { createHash } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { registrar } from "../auth/replace.js";
import { one } from "../db.js";
import { Delivery } from "../delivery.js";
import type { Services } from "../services.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeForPerson, makeInvitation } from "./codes.js";
import { ENDED_CHANNEL } from "./tell.js";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const STAFF = "s1";
const controller = () => new AbortController().signal;

describe.skipIf(skipDbTests)("T-053 K3c1: linked invitations and closeForPerson", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let services: Services;
  let register: ReturnType<typeof registrar>;

  beforeAll(async () => {
    suite = await isolatedDatabase();
    services = {
      pool: suite.pool,
      delivery: new Delivery(undefined),
      config: {
        INVITATION_REQUIRED: true,
        DISCOVERY_CURSOR_SECRET: "s".repeat(32),
      },
      rooms: { deleteRoom: async () => undefined },
    } as unknown as Services;
    register = registrar(services);
  });

  afterAll(() => suite.close());

  afterEach(async () => {
    await suite.pool.query(
      "TRUNCATE invitations, account_erasures, blocks, call_kind_restrictions, friendships, friend_requests, talk_requests, calls, sessions, accounts CASCADE",
    );
  });

  const logCount = async () => Number((await one<{ c: string }>(suite.pool, "SELECT count(*)::text AS c FROM staff_log"))!.c);
  const lastLog = async () => one<{ action: string; account_id: string | null; staff: string }>(
    suite.pool,
    "SELECT action, account_id, staff FROM staff_log ORDER BY n DESC LIMIT 1",
  );

  async function seedAccount(handle: string, status: "active" | "suspended" | "banned" | "closed" = "active", opts: {
    lineId?: string; closedAt?: Date; profileSet?: boolean; createdAt?: Date;
  } = {}) {
    const id = newOpaqueId("acct");
    const installHash = status === "closed" ? null : hash(`phone:${id}`);
    const lineId = opts.lineId ?? (status === "closed" ? "00000000-0000-4000-8000-" + id.slice(-12).padStart(12, "0") : null);
    await suite.pool.query(
      `INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, status, line_id, closed_at, profile_set, created_at)
       VALUES ($1, $2, $3, '1.0.0', '2026-12-01', true, $4, $5, $6, $7, COALESCE($8, clock_timestamp()))`,
      [id, installHash, handle, status, lineId, opts.closedAt ?? (status === "closed" ? new Date() : null), opts.profileSet ?? false, opts.createdAt ?? null],
    );
    return { id, handle, lineId, installHash };
  }

  describe("makeInvitation", () => {
    it("creates an unlinked code and writes one invite log line without account or code", async () => {
      const before = await logCount();
      const result = await makeInvitation(services, STAFF, { days: 14, after: "nobody" });
      expect(result.answer).toBe("done");
      if (result.answer !== "done") return;
      const row = await one<{ after_account_id: string | null }>(
        suite.pool,
        "SELECT after_account_id FROM invitations WHERE code_hash = $1",
        [hash(result.code)],
      );
      expect(row?.after_account_id).toBeNull();
      expect(await logCount()).toBe(before + 1);
      expect(await lastLog()).toEqual({ action: "invite", account_id: null, staff: STAFF });
    });

    it("refuses still_living for active accounts and closed accounts whose line has a living one, and barred for suspended/banned", async () => {
      const before = await logCount();
      const active = await seedAccount("living_one", "active");
      const suspended = await seedAccount("susp_one", "suspended");
      const banned = await seedAccount("ban_one", "banned");
      const lineId = "00000000-0000-4000-8000-000000000001";
      const oldClosed = await seedAccount("closed.old", "closed", { lineId });
      await seedAccount("new_living", "active", { lineId });

      expect(await makeInvitation(services, STAFF, { days: 14, after: active.id })).toEqual({ answer: "still_living" });
      expect(await makeInvitation(services, STAFF, { days: 14, after: oldClosed.id })).toEqual({ answer: "still_living" });
      expect(await makeInvitation(services, STAFF, { days: 14, after: suspended.id })).toEqual({ answer: "barred" });
      expect(await makeInvitation(services, STAFF, { days: 14, after: banned.id })).toEqual({ answer: "barred" });
      expect(await makeInvitation(services, STAFF, { days: 14, after: newOpaqueId("acct") })).toEqual({ answer: "not_found" });
      expect((await one<{ c: string }>(suite.pool, "SELECT count(*)::text AS c FROM invitations"))!.c).toBe("0");
      expect(await logCount()).toBe(before);
    });

    it("resolves an older closed account to the newest closed account of its line", async () => {
      const lineId = "00000000-0000-4000-8000-000000000002";
      const older = await seedAccount("closed.a", "closed", { lineId, closedAt: new Date("2026-12-01T00:00:00Z") });
      const newest = await seedAccount("closed.b", "closed", { lineId, closedAt: new Date("2026-12-10T00:00:00Z") });

      const result = await makeInvitation(services, STAFF, { days: 14, after: older.id });
      expect(result.answer).toBe("done");
      if (result.answer !== "done") return;
      const row = await one<{ after_account_id: string | null }>(
        suite.pool,
        "SELECT after_account_id FROM invitations WHERE code_hash = $1",
        [hash(result.code)],
      );
      expect(row?.after_account_id).toBe(newest.id);
    });
  });

  describe("registration with a linked code", () => {
    it("joins the old line, carries over blocks both ways and call restrictions, preserves old handle, and bypasses used-account limit", async () => {
      const lineId = "00000000-0000-4000-8000-000000000003";
      await seedAccount("closed.u1", "closed", { lineId, profileSet: true, closedAt: new Date("2026-12-01T00:00:00Z") });
      await seedAccount("closed.u2", "closed", { lineId, profileSet: true, closedAt: new Date("2026-12-02T00:00:00Z") });
      const latest = await seedAccount("my_old_name", "closed", { lineId, profileSet: true, closedAt: new Date("2026-12-03T00:00:00Z") });
      const blocker = await seedAccount("blocker_one", "active");
      const target = await seedAccount("target_one", "active");
      await suite.pool.query("INSERT INTO blocks (blocker, target) VALUES ($1, $2), ($2, $3)", [blocker.id, latest.id, target.id]);
      const until = new Date(Date.now() + 86_400_000);
      await suite.pool.query("INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) VALUES ($1, 'practice', $2)", [latest.id, until]);

      const invited = await makeInvitation(services, STAFF, { days: 14, after: latest.id });
      if (invited.answer !== "done") throw new Error("expected invite");

      // Block added AFTER making the code and BEFORE using it must hold too.
      const lateBlocker = await seedAccount("late_blocker", "active");
      await suite.pool.query("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [lateBlocker.id, latest.id]);

      const out = await register({
        installHash: hash("brand_new_phone"),
        handle: "my_old_name",
        clientVersion: "1.0.0",
        termsVersion: "2026-12-01",
        closeAccount: undefined,
        invitation: invited.code,
      }, controller());
      expect(out.kind).toBe("created");
      if (out.kind !== "created") return;

      const created = await one<{ line_id: string }>(suite.pool, "SELECT line_id FROM accounts WHERE id = $1", [out.response.accountId]);
      expect(created?.line_id).toBe(lineId);
      const old = await one<{ handle: string }>(suite.pool, "SELECT handle FROM accounts WHERE id = $1", [latest.id]);
      expect(old?.handle).toBe(`closed.${latest.id}`);
      const { rows: blocks } = await suite.pool.query<{ blocker: string; target: string }>(
        "SELECT blocker, target FROM blocks WHERE blocker = $1 OR target = $1",
        [out.response.accountId],
      );
      expect(blocks).toEqual(
        expect.arrayContaining([
          { blocker: blocker.id, target: out.response.accountId },
          { blocker: lateBlocker.id, target: out.response.accountId },
          { blocker: out.response.accountId, target: target.id },
        ]),
      );
      const restr = await one<{ kind: string }>(
        suite.pool,
        "SELECT kind FROM call_kind_restrictions WHERE account_id = $1",
        [out.response.accountId],
      );
      expect(restr?.kind).toBe("practice");
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hash(invited.code)])).toBeUndefined();
    });

    it("two phones with two linked codes at once: first wins, second gets 403 and its code stays", async () => {
      const closed = await seedAccount("lost_phone", "closed", { lineId: "00000000-0000-4000-8000-000000000010" });
      const first = await makeInvitation(services, STAFF, { days: 14, after: closed.id });
      const second = await makeInvitation(services, STAFF, { days: 14, after: closed.id });
      if (first.answer !== "done" || second.answer !== "done") throw new Error("expected invites");

      const results = await Promise.allSettled([
        register({ installHash: hash("phone_one"), handle: "phone_one", clientVersion: "1.0.0", termsVersion: "2026-12-01", closeAccount: undefined, invitation: first.code }, controller()),
        register({ installHash: hash("phone_two"), handle: "phone_two", clientVersion: "1.0.0", termsVersion: "2026-12-01", closeAccount: undefined, invitation: second.code }, controller()),
      ]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ status: 403, code: "invitation_required" });
      expect((await one<{ c: string }>(suite.pool, "SELECT count(*)::text AS c FROM invitations"))!.c).toBe("1");
    });

    it("does nothing with a linked code on a phone that already has a living account", async () => {
      const living = await seedAccount("already_here", "active");
      const closed = await seedAccount("old_other", "closed", { lineId: "00000000-0000-4000-8000-000000000011" });
      const invited = await makeInvitation(services, STAFF, { days: 14, after: closed.id });
      if (invited.answer !== "done") throw new Error("expected invite");

      const out = await register({
        installHash: living.installHash!,
        handle: "new_name",
        clientVersion: "1.0.0",
        termsVersion: "2026-12-01",
        closeAccount: undefined,
        invitation: invited.code,
      }, controller());
      expect(out.kind).toBe("created");
      expect(await one(suite.pool, "SELECT 1 FROM invitations WHERE code_hash = $1", [hash(invited.code)])).toBeDefined();
    });

    it("serializes linked code use against makeInvitation", async () => {
      const closed = await seedAccount("race_closed", "closed", { lineId: "00000000-0000-4000-8000-000000000012" });
      const invited = await makeInvitation(services, STAFF, { days: 14, after: closed.id });
      if (invited.answer !== "done") throw new Error("expected invite");

      const [regResult, invResult] = await Promise.all([
        register({ installHash: hash("race_phone"), handle: "race_new", clientVersion: "1.0.0", termsVersion: "2026-12-01", closeAccount: undefined, invitation: invited.code }, controller()),
        makeInvitation(services, STAFF, { days: 14, after: closed.id }),
      ]);
      expect(regResult.kind).toBe("created");
      expect(["still_living", "done"]).toContain(invResult.answer);
    });
  });

  describe("closeForPerson", () => {
    it("closes a living account, writes erasure row without sign_in_hash, staff_log line, and notifies ended requests", async () => {
      const owner = await seedAccount("closing_me", "active");
      const other = await seedAccount("other_pal", "active");
      await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [hash("sess_token"), owner.id]);
      const reqId = newOpaqueId("freq");
      await suite.pool.query(
        "INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) VALUES ($1, $2, $3, 'hi_connect', 'pending', now(), now() + interval '1 day')",
        [reqId, owner.id, other.id],
      );

      const listener = await suite.pool.connect();
      const heard: string[] = [];
      listener.on("notification", (msg) => {
        if (msg.channel === ENDED_CHANNEL && msg.payload) heard.push(msg.payload);
      });
      await listener.query(`LISTEN ${ENDED_CHANNEL}`);
      try {
        const before = await logCount();
        const result = await closeForPerson(services, STAFF, owner.id);
        expect(result).toEqual({ answer: "done" });
        const acc = await one<{ status: string; install_hash: string | null }>(suite.pool, "SELECT status, install_hash FROM accounts WHERE id = $1", [owner.id]);
        expect(acc).toEqual({ status: "closed", install_hash: null });
        const erasure = await one<{ sign_in_hash: string | null }>(suite.pool, "SELECT sign_in_hash FROM account_erasures WHERE account_id = $1", [owner.id]);
        expect(erasure).toEqual({ sign_in_hash: null });
        expect(await logCount()).toBe(before + 1);
        expect(await lastLog()).toEqual({ action: "close_account", account_id: owner.id, staff: STAFF });
        expect(await one(suite.pool, "SELECT 1 FROM sessions WHERE account_id = $1", [owner.id])).toBeUndefined();
        expect(heard.some((p) => p === `friend:${reqId}`)).toBe(true);
      } finally {
        listener.release();
      }
    });

    it("refuses barred, returns already (with successor) for closed, and not_found for unknown", async () => {
      const before = await logCount();
      const suspended = await seedAccount("s_one", "suspended");
      const banned = await seedAccount("b_one", "banned");
      const lineId = "00000000-0000-4000-8000-000000000004";
      const old = await seedAccount("closed.x", "closed", { lineId });
      const live = await seedAccount("live_succ", "active", { lineId });

      expect(await closeForPerson(services, STAFF, suspended.id)).toEqual({ answer: "barred" });
      expect(await closeForPerson(services, STAFF, banned.id)).toEqual({ answer: "barred" });
      expect(await closeForPerson(services, STAFF, old.id)).toEqual({ answer: "already", successor: live.id });
      expect(await closeForPerson(services, STAFF, newOpaqueId("acct"))).toEqual({ answer: "not_found" });
      expect(await logCount()).toBe(before);
    });
  });
});

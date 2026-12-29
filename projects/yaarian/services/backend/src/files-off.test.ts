// T-056: nothing is there while the file store is off. Later slices may add to this test and may not weaken it.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { ChatMessage, newOpaqueId, ProfileCard } from "@yaarian/shared";
import type { PoolConfig } from "pg";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// Every method for which Fastify reads a body.
const BODY_METHODS = ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "QUERY"] as const;
const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/octet-stream",
  "multipart/form-data"];
const CONSENT_V3 = "/v3/friendships/:id/call-consent";
// The routes of each app, in the order in which the apps are made.
type Seen = { routes: string[]; takingBody: { method: typeof BODY_METHODS[number]; url: string }[] };
const built: Seen[] = [];
vi.mock("fastify", async (original) => {
  const real = await original<typeof import("fastify")>();
  return { ...real, default: (options: object) => {
    const app = real.default(options);
    const { routes, takingBody }: Seen = built[built.push({ routes: [], takingBody: [] }) - 1]!;
    app.addHook("onRoute", (route) => {
      routes.push(route.url);
      for (const method of [route.method].flat()) {
        const taking = BODY_METHODS.find((known) => known === method);
        if (taking) takingBody.push({ method: taking, url: route.url });
      }
    });
    return app;
  } };
});

// Every pool that is made, by name, whoever makes it and whether it is ever used.
const opened: (string | undefined)[] = [];
vi.mock("pg", async (original) => {
  const real = await original<typeof import("pg")>();
  class Pool extends real.Pool {
    constructor(config?: PoolConfig) {
      super(config);
      opened.push(config?.application_name);
    }
  }
  return { ...real, Pool, default: { ...(real as unknown as { default: object }).default, Pool } };
});

describe.skipIf(skipDbTests)("T-056: the file store is off (requires compose)", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let usual: Seen;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    opened.length = 0;
    // Without a pool of the suite's, so that the app opens its own connections under their names.
    // Consent V3 off is written out: a setting on the computer must not change what the usual app is.
    app = buildApp({ config: { ...suite.config, CONSENT_V3_ENABLED: false }, redisPrefix: suite.redisPrefix });
    usual = built.at(-1)!;
    await app.ready();
  }, 40_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 20_000);

  async function takesNoPicture(judged: ReturnType<typeof buildApp>, { routes, takingBody }: Seen) {
    expect(routes).toContain("/v1/profiles/:accountId");
    // "profiles" holds the letters of "files", so whole parts of the path are asked for.
    expect(routes.filter((url) => /\/files?(\/|$)|upload/i.test(url))).toEqual([]);
    const sent = await judged.inject({ method: "POST", url: "/v1/accounts", headers: { "content-type": "image/jpeg" },
      payload: Buffer.from([0xff, 0xd8, 0xff]) });
    expect(sent.statusCode).toBe(415);
    // No route takes a picture, whatever it is called.
    expect(takingBody.length).toBeGreaterThan(10);
    for (const { method, url } of takingBody) {
      // The types of one route at once: the consent routes hold every answer for 2 s.
      const answers = await Promise.allSettled(PICTURE_TYPES.map(async (type) => {
        const answer = await judged.inject({ method: method as "POST", url: url.replaceAll(/:[A-Za-z]+/g, "x"),
          headers: { "content-type": type }, payload: Buffer.from([0xff, 0xd8, 0xff]) });
        return { type, status: answer.statusCode };
      }));
      // Judged when all are in, so that no request runs on after a failure.
      for (const answer of answers) {
        if (answer.status === "rejected") throw answer.reason;
        expect(answer.value.status, `${method} ${url} ${answer.value.type}`).toBe(415);
      }
    }
  }

  it("has no route for a file and takes no picture", async () => {
    // The usual app, with consent V3 off (F-T-056-551), and one with the routes that are mounted only with it on.
    expect(usual.routes).not.toContain(CONSENT_V3);
    await takesNoPicture(app, usual);
    const pools = opened.length;
    // Its pools are not the usual app's, which the test of the pools reads. Also when a request here never ends.
    onTestFinished(() => { opened.length = pools; });
    let other: ReturnType<typeof buildApp> | undefined;
    try {
      other = buildApp({ config: { ...suite.config, CONSENT_V3_ENABLED: true }, redisPrefix: suite.redisPrefix });
      const itsOwn = built.at(-1)!;
      await other.ready();
      expect(itsOwn.routes).toContain(CONSENT_V3);
      await takesNoPicture(other, itsOwn);
    } catch (error) {
      // The first failure is the one that is shown.
      await other?.close().catch(() => {});
      throw error;
    }
    await other.close();
  }, 60_000);

  it("does not start with files on", () => {
    const on = { DEPLOY_ENV: "test", FILES: "on", FILES_MAX_TOTAL_MB: "1", FILES_MAX_EVIDENCE_MB: "1" };
    expect(() => readConfig(on)).toThrow("files_not_built");
  });

  it("opens no connection for files", async () => {
    // A request that asks the database, so that there are connections to look at.
    const signUp = { installId: randomUUID(), handle: "files_off", clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true };
    expect((await app.inject({ method: "POST", url: "/v1/accounts", payload: signUp })).statusCode).toBe(201);
    const names = (await suite.pool.query<{ name: string }>(
      "SELECT application_name AS name FROM pg_stat_activity WHERE datname = current_database()")).rows.map((r) => r.name);
    expect(names.some((name) => name.startsWith("yaarian_"))).toBe(true);
    expect(names).not.toContain("yaarian_files");
    // A pool that nothing has used shows in no database, so the pools themselves are named.
    expect([...opened].sort()).toEqual(["yaarian_delivery", "yaarian_foreground", "yaarian_maintenance",
      "yaarian_pre_auth", "yaarian_ready"]);
  });

  it("has no field for a photo or a picture in the contracts", () => {
    const card = { accountId: newOpaqueId("acct"), handle: "someone", interests: [], languages: ["en"] };
    const message = { id: newOpaqueId("msg"), friendshipId: newOpaqueId("fshp"), from: card.accountId,
      text: "hello", sentAt: new Date().toISOString() };
    expect([ProfileCard.safeParse(card).success, ChatMessage.safeParse(message).success]).toEqual([true, true]);
    // The exact keys: a new field is noticed whatever its name and whatever it holds.
    expect(Object.keys(ProfileCard.shape).sort()).toEqual(["accountId", "bio", "handle", "interests", "languages"]);
    expect(Object.keys(ChatMessage.shape).sort()).toEqual(["friendshipId", "from", "id", "sentAt", "text"]);
    for (const field of ["photo", "picture"]) {
      // A text, and a reference as an object, which a catch-all for objects would let in (F-T-056-263).
      for (const value of ["x", { id: "x" }]) {
        expect(ProfileCard.safeParse({ ...card, [field]: value }).success).toBe(false);
        expect(ChatMessage.safeParse({ ...message, [field]: value }).success).toBe(false);
      }
    }
  });

  it.each([
    ["files", "files_kind", "INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ('x', 'a', $1, 'k', 'd', 1)"],
    ["file_days", "file_days_kind", "INSERT INTO file_days VALUES ('a', $1, current_date, 1)"],
    ["report_copies", "report_copies_kind", "INSERT INTO report_copies VALUES ('x', $1, 1, '\\x61')"],
  ])("lets the database refuse every kind in %s", async (table, name, insert) => {
    const rule = await suite.pool.query<{ def: string }>(
      "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2", [table, name]);
    expect(rule.rows).toEqual([{ def: "CHECK ((kind = ANY (ARRAY[]::text[])))" }]);
    for (const kind of ["photo", "chat_picture", "voice_intro", "voice_note"]) {
      await expect(suite.pool.query(insert, [kind])).rejects.toMatchObject({ code: "23514", constraint: name });
    }
  });

  it("lets the staff command of this build start on this database", async () => {
    let text = "";
    const child = execFile("script", ["-qfec", "stty cols 90 rows 50; node --import tsx src/staff/main.ts; echo EXIT=$?", "/dev/null"],
      { cwd: fileURLToPath(new URL("../", import.meta.url)),
        env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, STAFF_NAME: "s1" } });
    child.stdout!.on("data", (chunk) => { text += chunk; });
    try {
      await expect.poll(() => text, { timeout: 20_000 }).toContain("q leave");
      child.stdin!.write("q\r");
      await expect.poll(() => text, { timeout: 20_000 }).toContain("EXIT=0");
    } finally {
      child.kill("SIGKILL");
    }
  }, 60_000);
});

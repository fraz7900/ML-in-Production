// Place in projects/yaarian/services/backend/src/auth/. Run from services/backend with
// DEPLOY_ENV=test YAARIAN_DB_TESTS=1 npx vitest run --no-fsModuleCache src/auth/pr185-opus-r4.test.ts
// Raw-socket probes: which request framings reach the session, the limiter or the database on the two bodyless routes?
import { randomUUID } from "node:crypto";
import { connect } from "node:net";
import { gzipSync } from "node:zlib";

import { type RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "../app.js";
import { isolatedDatabase } from "../test-db.js";

const MARK = "zzbodymarkzz";
const json = `{"x":"${MARK}"}`;
const chunk = (body: string) => `${Buffer.byteLength(body).toString(16)}\r\n${body}\r\n0\r\n\r\n`;
const gz = (body: string) => gzipSync(Buffer.from(body));
const cl = (body: string | Buffer) => `content-length: ${Buffer.byteLength(body)}`;
const UP = ["connection: Upgrade", "upgrade: websocket", "sec-websocket-version: 13", "sec-websocket-key: dGhlIHNhbXBsZSBub25jZQ=="];

type Case = [name: string, headers: string[], body: string | Buffer, expected: "ok" | number[]];
const CASES: Case[] = [
  ["no body, no content type", [], "", "ok"],
  ["content-length 0, no content type", ["content-length: 0"], "", "ok"],
  ["content-length, no content type", [cl(MARK)], MARK, [415]],
  ["chunked, no content type", ["transfer-encoding: chunked"], chunk(MARK), [415]],
  ["empty chunked, no content type", ["transfer-encoding: chunked"], "0\r\n\r\n", [415]],
  ["chunked JSON", ["content-type: application/json", "transfer-encoding: chunked"], chunk(json), [400]],
  ["chunked JSON null", ["content-type: application/json", "transfer-encoding: chunked"], chunk("null"), [400]],
  ["JSON with charset", ["content-type: application/json; charset=utf-8", cl(json)], json, [400]],
  ["JSON false", ["content-type: application/json", cl("false")], "false", [400]],
  ["JSON 0", ["content-type: application/json", cl("0")], "0", [400]],
  ["JSON empty string", ["content-type: application/json", cl('""')], '""', [400]],
  ["JSON __proto__", ["content-type: application/json", cl('{"__proto__":{}}')], '{"__proto__":{}}', [400]],
  ["JSON content type, content-length 0", ["content-type: application/json", "content-length: 0"], "", [400]],
  ["text, content-length 0", ["content-type: text/plain", "content-length: 0"], "", [400]],
  ["text, empty chunked", ["content-type: text/plain", "transfer-encoding: chunked"], "0\r\n\r\n", [400]],
  ["octet-stream", ["content-type: application/octet-stream", cl(MARK)], MARK, [415]],
  ["form", ["content-type: application/x-www-form-urlencoded", cl(`a=${MARK}`)], `a=${MARK}`, [415]],
  ["vendor json", ["content-type: application/vnd.x+json", cl(json)], json, [415]],
  ["malformed content type", ["content-type: x", cl(MARK)], MARK, [415]],
  ["empty content type", ["content-type:", cl(MARK)], MARK, [415]],
  ["gzip JSON", ["content-type: application/json", "content-encoding: gzip", cl(gz(json))], gz(json), [400]],
  ["gzip text", ["content-type: text/plain", "content-encoding: gzip", cl(gz(MARK))], gz(MARK), [400]],
  ["gzip, no content type", ["content-encoding: gzip", cl(gz(MARK))], gz(MARK), [415]],
  ["over the body limit", ["content-type: application/json", "content-length: 2000000"], "", [413]],
  ["expect 100-continue", ["content-type: application/json", "expect: 100-continue", cl(json)], json, [400]],
  ["both framings", ["content-type: application/json", cl(json), "transfer-encoding: chunked"], chunk(json), [400]],
  ["upgrade, JSON body", [...UP, "content-type: application/json", cl(json)], json, [400]],
  ["upgrade, text body", [...UP, "content-type: text/plain", cl(MARK)], MARK, [400]],
  ["upgrade, no content type", [...UP, cl(MARK)], MARK, [415]],
];

describe("PR #185 Opus round 4: bodies on the bodyless routes", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  const logs: string[] = [];
  const seen: string[] = [];
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:r4`, log: (line) => logs.push(line) });
    port = await startServer(app, 0);
  }, 15_000);
  afterAll(async () => {
    console.info(seen.join("\n"));
    await app?.close();
    await db?.close();
  }, 15_000);

  async function user(): Promise<RegisterResponse> {
    counter += 1;
    const res = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
      installId: randomUUID(), handle: `rfour_${counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    } });
    expect(res.statusCode).toBe(201);
    return res.json() as RegisterResponse;
  }
  const row = async (accountId: string) => (await db.pool.query(
    "SELECT token_hash, expires_at::text, xmin::text FROM sessions WHERE account_id = $1", [accountId])).rows;

  /** The final status line and body of one raw request; "none" when the server says nothing for 2 s. */
  function raw(method: string, url: string, headers: string[], body: string | Buffer): Promise<{ status: number; text: string }> {
    return new Promise((resolve, reject) => {
      const socket = connect(port, "127.0.0.1");
      let text = "";
      const finish = () => {
        clearTimeout(timer);
        socket.destroy();
        const statuses = [...text.matchAll(/HTTP\/1\.1 (\d{3})/g)].map((m) => Number(m[1])).filter((s) => s !== 100);
        resolve({ status: statuses[0] ?? 0, text });
      };
      const timer = setTimeout(finish, 2_000);
      socket.on("error", reject);
      socket.on("data", (data) => {
        text += data.toString("latin1");
        const final = text.replace(/^HTTP\/1\.1 100 Continue\r\n\r\n/, "");
        const [head, rest] = final.split("\r\n\r\n");
        if (rest === undefined) return;
        const length = Number(/content-length: (\d+)/i.exec(head!)?.[1] ?? 0);
        if (rest.length >= length) finish();
      });
      socket.on("close", finish);
      socket.write(`${method} ${url} HTTP/1.1\r\nhost: x\r\n${headers.map((h) => `${h}\r\n`).join("")}\r\n`);
      if (body.length > 0) socket.write(body);
    });
  }

  describe.each([["POST", "/v1/session/renew", 200], ["DELETE", "/v1/session", 204]] as const)("%s %s", (method, url, ok) => {
    it.each(CASES)("%s", async (name, headers, body, expected) => {
      const u = await user();
      const before = await row(u.accountId);
      const query = vi.spyOn(db.pool, "query");
      const checkout = vi.spyOn(db.pool, "connect");
      const limiter = vi.spyOn(Redis.prototype, "eval");
      let res: { status: number; text: string };
      let touched: number;
      try {
        res = await raw(method, url, [`authorization: Bearer ${u.sessionToken}`, ...headers], body);
        touched = query.mock.calls.length + checkout.mock.calls.length + limiter.mock.calls.length;
      } finally {
        query.mockRestore();
        checkout.mockRestore();
        limiter.mockRestore();
      }
      const after = await row(u.accountId);
      seen.push(`${method.padEnd(6)} ${name.padEnd(38)} ${res.status} touched=${touched} ${res.text.split("\r\n\r\n").at(-1)!.slice(0, 60)}`);
      if (expected === "ok") {
        expect(res.status).toBe(ok);
        expect(touched).toBeGreaterThan(0); // the spies do see an accepted request
        expect(after).not.toEqual(before);
        return;
      }
      expect(after).toEqual(before);
      expect(touched).toBe(0);
      expect(expected).toContain(res.status);
      expect(res.text).not.toContain(MARK);
      expect(res.text).not.toContain(u.sessionToken);
    });
  });

  it("puts no body content into a log line", () => {
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.filter((line) => line.includes(MARK))).toEqual([]);
  });
});

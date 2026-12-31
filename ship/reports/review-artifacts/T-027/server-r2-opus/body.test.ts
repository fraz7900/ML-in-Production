// Reviewer O, T-027 round 2: bodies of my own on DELETE /v1/friendships/:id (F-T-027-321), in-process and over a socket.
import { connect } from "node:net";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { unfriendWorld, type UnfriendWorld } from "#src/safety/test-unfriend.js";

const say = (what: string, seen: unknown) => process.stdout.write(`PROBE ${what}: ${JSON.stringify(seen)}\n`);

describe("bodies on a removal", { timeout: 120_000 }, () => {
  let w: UnfriendWorld;
  beforeAll(async () => { w = await unfriendWorld(); }, 60_000);
  afterAll(async () => { await w?.close(); }, 30_000);

  it("in-process: none of them touches anything", async () => {
    const call = await w.call("accepted");
    const events = w.events.mock.calls.length;
    const bodies: [string, string | undefined, string][] = [
      ["json keys", "application/json", '{"friendshipId":"x","email":"a@b.c"}'], ["json array", "application/json", "[]"],
      ["json number", "application/json", "0"], ["json empty string", "application/json", '""'],
      ["json false", "application/json", "false"], ["json null", "application/json", "null"],
      ["not json", "application/json", "{not json"], ["json type, empty", "application/json", ""],
      ["text", "text/plain", "hello"], ["text type, empty", "text/plain", ""], ["form", "application/x-www-form-urlencoded", "a=1"],
      ["octets", "application/octet-stream", "abc"], ["no type", undefined, "abc"], ["odd type", "x/y; z", "abc"],
      ["json charset", "application/json; charset=utf-8", "{}"], ["proto", "application/json", '{"__proto__":{"a":1}}'],
    ];
    const seen: Record<string, unknown> = {};
    for (const [name, type, payload] of bodies) {
      const headers = { authorization: `Bearer ${call.caller.sessionToken}`, ...(type && { "content-type": type }) };
      const reply = await w.app.inject({ method: "DELETE", url: `/v1/friendships/${call.friendshipId}`, payload, headers });
      const beside = await w.app.inject({ method: "DELETE", url: "/v1/session", payload,
        headers: { ...headers, authorization: "Bearer none" } });
      seen[name] = [reply.statusCode, reply.body, beside.statusCode];
      expect(await w.stored(call.friendshipId), name).toEqual({ removed: false, consents: 2 });
      expect(await w.callState(call.id), name).toBe("accepted");
    }
    say("in-process", seen);
    expect(w.events.mock.calls.length).toBe(events);
    expect((await w.remove(call.caller, call.friendshipId)).statusCode).toBe(204);
  });

  it("over a socket: what a client may send for 'no body' still removes, and bytes do not", async () => {
    await w.app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = w.app.server.address() as AddressInfo;
    const raw = (id: string, token: string, lines: string[], body = "") => new Promise<string>((resolve, reject) => {
      const socket = connect(port, "127.0.0.1");
      let got = "";
      socket.on("data", (data) => { got += data.toString(); });
      socket.on("end", () => resolve(got.split("\r\n")[0]!));
      socket.on("error", reject);
      socket.write([`DELETE /v1/friendships/${id} HTTP/1.1`, "Host: t", "Connection: close", `Authorization: Bearer ${token}`,
        ...lines, "", body].join("\r\n"));
    });
    const seen: Record<string, unknown> = {};
    for (const [name, lines, body] of [
      ["plain", [], ""], ["length 0", ["Content-Length: 0"], ""],
      ["length 0, json type", ["Content-Length: 0", "Content-Type: application/json"], ""],
      ["chunked empty", ["Transfer-Encoding: chunked"], "0\r\n\r\n"],
      ["chunked json", ["Transfer-Encoding: chunked", "Content-Type: application/json"], "2\r\n{}\r\n0\r\n\r\n"],
      ["length 2, json", ["Content-Length: 2", "Content-Type: application/json"], "{}"],
      ["length 3, no type", ["Content-Length: 3"], "abc"],
    ] as [string, string[], string][]) {
      const { x, id } = await w.friends();
      const status = await raw(id, x.sessionToken, lines, body);
      const { removed } = await w.stored(id);
      seen[name] = [status, removed];
      expect(removed, name).toBe(status.includes("204"));
    }
    say("socket", seen);
    expect([seen.plain, seen["length 0"]]).toEqual([["HTTP/1.1 204 No Content", true], ["HTTP/1.1 204 No Content", true]]);
  });
});

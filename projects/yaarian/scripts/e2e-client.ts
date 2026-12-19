import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { ServerEvent, type SessionToken } from "@yaarian/shared";
import { z } from "zod";

import { assertPrivate } from "./e2e-privacy.js";

const timeoutMs = 5_000;
const signalingProtocol = "yaarian.v1";
const errorBody = z.strictObject({ error: z.string().regex(/^[a-z][a-z_]{0,63}$/) });
const healthBody = z.strictObject({ ok: z.literal(true) });

type Request = {
  method: "GET" | "POST" | "PUT";
  path: string;
  body?: unknown;
};

export type HttpResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string };

export function parsePrivate<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  assertPrivate(value, label);
  const parsed = schema.safeParse(value);
  assert(parsed.success, `${label}: response failed strict schema validation`);
  return parsed.data;
}

export class HttpClient {
  private readonly origin: string;

  constructor(base: URL, private readonly session?: SessionToken) {
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname);
    assert(loopback && /^https?:$/.test(base.protocol) && base.href === `${base.origin}/`,
      "expected a bare loopback HTTP origin");
    this.origin = base.origin;
  }

  async request<T>(request: Request, schema: z.ZodType<T>): Promise<HttpResult<T>> {
    const url = new URL(request.path, this.origin);
    assert(url.origin === this.origin && !url.username && !url.password, "request is outside the backend origin");
    const headers = new Headers();
    if (this.session) headers.set("Authorization", `Bearer ${this.session}`);
    if (request.body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(url, {
      method: request.method,
      headers,
      body: request.body === undefined ? null : JSON.stringify(request.body),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = await response.text();
    let body: unknown;
    if (response.status !== 204 || raw !== "") {
      try {
        body = JSON.parse(raw);
      } catch {
        throw new Error("HTTP response body is not JSON");
      }
    }
    const label = `${request.method} response (${response.status})`;
    return response.ok
      ? { ok: true, status: response.status, data: parsePrivate(schema, body, label) }
      : { ok: false, status: response.status, error: parsePrivate(errorBody, body, label).error };
  }

  async healthy(): Promise<boolean> {
    return (await this.request({ method: "GET", path: "/health" }, healthBody)).ok;
  }

  events(): EventStream {
    assert(this.session, "WebSocket requires a registered session");
    const url = new URL("/v1/events", this.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return new EventStream(new WebSocket(url, [signalingProtocol, this.session]));
  }
}

export function success<T>(result: HttpResult<T>, label: string): T {
  assert(result.ok, `${label}: expected success, received HTTP ${result.status}`);
  return result.data;
}

export function refused(result: HttpResult<unknown>, expected: string, label: string, status?: number): void {
  assert(!result.ok, `${label}: unexpectedly succeeded`);
  assert(result.status >= 400 && result.status < 500, `${label}: expected a client error`);
  if (status !== undefined) assert.equal(result.status, status, `${label}: HTTP status`);
  assert(result.error === expected, `${label}: expected ${expected}`);
}

type Frame<K extends ServerEvent["type"]> = Extract<ServerEvent, { type: K }>;

export class EventStream {
  readonly frames: ServerEvent[] = [];
  private failed: Error | undefined;

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener("error", () => { this.failed ??= new Error("signaling WebSocket error"); });
    socket.addEventListener("close", () => { this.failed ??= new Error("signaling WebSocket closed"); });
    socket.addEventListener("message", (event) => {
      try {
        assert(typeof event.data === "string", "signaling frame must be text");
        this.frames.push(parsePrivate(ServerEvent, JSON.parse(event.data), "signaling frame"));
      } catch {
        this.failed ??= new Error("signaling frame failed strict schema or privacy validation");
      }
    });
  }

  assertHealthy(): void {
    if (this.failed) throw this.failed;
    assert(this.socket.readyState === WebSocket.OPEN, "signaling WebSocket is not open");
    assert(this.socket.protocol === signalingProtocol, "unexpected signaling subprotocol");
  }

  async ready(): Promise<void> {
    const deadline = performance.now() + timeoutMs;
    while (this.socket.readyState === WebSocket.CONNECTING && !this.failed && performance.now() < deadline) {
      await delay(10);
    }
    this.assertHealthy();
  }

  async wait<K extends ServerEvent["type"]>(
    type: K,
    matches: (frame: Frame<K>) => boolean,
    from = 0,
  ): Promise<Frame<K>> {
    const deadline = performance.now() + timeoutMs;
    for (let index = from; performance.now() < deadline;) {
      this.assertHealthy();
      while (index < this.frames.length) {
        const frame = this.frames[index++]!;
        if (frame.type === type && matches(frame as Frame<K>)) return frame as Frame<K>;
      }
      await delay(10);
    }
    throw new Error(`timed out waiting for ${type}`);
  }

  close(): void {
    this.socket.close();
  }
}

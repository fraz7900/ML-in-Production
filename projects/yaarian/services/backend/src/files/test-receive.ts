// T-056 A6: what the receiver's tests share: a real server on a real port, and a phone that is a bare socket.
import { randomBytes } from "node:crypto";
import { connect } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { afterEach } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { digest } from "../auth/replace.js";
import type { Config } from "../config.js";
import type { Kind } from "./kinds.js";
import type { UploadTimes } from "./receive-parts.js";
import type { Receiver } from "./receive.js";
import { KEY, loose, suite, useStoreSuite } from "./test-store.js";

export const picture: Kind = { ...loose, name: "trial", maxBytes: 100_000, perDay: 1_000, types: ["image/jpeg"] };

const running: (() => Promise<unknown>)[] = [];
export function useReceiveSuite() {
  // The hooks of one suite run last first: the servers close, then the store's tables are cleared.
  useStoreSuite();
  afterEach(async () => { for (const stop of running.splice(0)) await stop(); });
}

export async function person({ profile = true, status = "active" } = {}) {
  const id = newOpaqueId("acct"), token = `yr1_${randomBytes(32).toString("base64url")}`;
  await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, status)
    VALUES ($1, $1, '2026-12-16', true, $2, $3)`, [id, profile, status]);
  await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [digest(token), id]);
  return { id, token };
}
export type Person = Awaited<ReturnType<typeof person>>;

export async function server({ kind = picture, times = {} as Partial<UploadTimes>, config = {} as Partial<Config>,
  filesMax = 3 } = {}) {
  const url = suite.config.DATABASE_URL;
  const [foreground, preAuth, files] = [createAppPool(url, 2), createAppPool(url, 2), createAppPool(url, filesMax)];
  const lines: string[] = [];
  let receive!: Receiver;
  const app = buildApp({ config: { ...suite.config, FILES_MAX_TOTAL_MB: 100, ...config }, redisPrefix: newOpaqueId("suite"),
    pools: { foreground, maintenance: foreground, delivery: foreground, preAuth, files },
    log: (line) => lines.push(line), fileKinds: [kind], fileTimes: times,
    fileRoutes: (made) => {
      receive = made;
      made({ kind: kind.name, method: "PUT", url: "/v1/trial/:target",
        target: (request) => (request.params as { target: string }).target, answer: (_reply, id) => ({ id }) });
    } });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as { port: number };
  running.push(async () => {
    app.server.closeAllConnections();
    await app.close();
    await Promise.all([foreground.end(), preAuth.end(), files.end()]);
  });
  return { app, port, places: receive.places, lines, foreground, preAuth, files };
}

export function phone(port: number) {
  const socket = connect(port, "127.0.0.1");
  let text = "";
  socket.setEncoding("latin1");
  socket.on("data", (data: string) => { text += data; });
  socket.on("error", () => undefined);
  const closed = new Promise<number>((resolve) => socket.once("close", () => resolve(performance.now())));
  // The next answer that is whole: its status, its head and its body.
  async function answer() {
    for (;;) {
      const head = /^HTTP\/1\.1 (\d{3})[\s\S]*?\r\n\r\n/.exec(text);
      const length = Number(/content-length: (\d+)/i.exec(head?.[0] ?? "")?.[1] ?? 0);
      if (head && text.length >= head[0].length + length) {
        const body = text.slice(head[0].length, head[0].length + length);
        text = text.slice(head[0].length + length);
        return { status: Number(head[1]), head: head[0].toLowerCase(), body: body ? JSON.parse(body) : undefined,
          at: performance.now() };
      }
      if (socket.closed) throw new Error("cut without an answer");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  return { socket, closed, answer, write: (data: Buffer | string) => { socket.write(data); },
    leave: () => { socket.destroy(); } };
}
export type Phone = ReturnType<typeof phone>;

export interface Sent { length?: number; body?: Buffer; headers?: Record<string, string | undefined>; on?: Phone }
/** Sends the head and, with it, what of the body is given. The declared length is that of the body, if not said. */
export function upload(port: number, who: Person | undefined,
  { body = Buffer.alloc(0), length = body.length || 10, headers = {}, on = phone(port) }: Sent = {}) {
  const all: Record<string, string | undefined> = { host: "127.0.0.1", "content-type": "image/jpeg",
    authorization: who && `Bearer ${who.token}`, "content-length": String(length), "yaarian-upload-key": KEY, ...headers };
  const lines = Object.entries(all).flatMap(([name, value]) => value === undefined ? [] : [`${name}: ${value}`]);
  on.write(Buffer.concat([Buffer.from(["PUT /v1/trial/x HTTP/1.1", ...lines, "", ""].join("\r\n")), body]));
  return on;
}

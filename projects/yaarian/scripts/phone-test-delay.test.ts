import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { buffer, text } from "node:stream/consumers";
import { afterEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { type DelayOptions, fromRoundTrip, startDelay } from "./phone-test-delay.js";

const HOST = "127.0.0.1";
const LIMIT = { timeout: 8000 };
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function listen(server: Server): Promise<number> {
  const open = new Set<Socket>();
  server.on("connection", (socket: Socket) => {
    open.add(socket.on("error", () => {}).on("close", () => open.delete(socket)));
  });
  await once(server.listen(0, HOST), "listening");
  cleanups.push(() => {
    for (const socket of open) socket.destroy();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}
const target = (onSocket: (socket: Socket) => void) => listen(createServer({ allowHalfOpen: true }, onSocket));
const echo = () => target((socket) => void socket.pipe(socket));

async function delay(targetPort: number, options: Partial<DelayOptions> = {}) {
  const running = await startDelay({ listenPort: 0, targetPort, ...options });
  cleanups.push(() => running.close());
  return running;
}

function client(port: number): Socket {
  const socket = connect({ port, host: HOST, allowHalfOpen: true }).on("error", () => {});
  cleanups.push(() => socket.destroy());
  return socket;
}

/** A connected pair through the program: our end and the target's end. */
async function pair(options: Partial<DelayOptions> = {}) {
  let accept!: (socket: Socket) => void;
  const accepted = new Promise<Socket>((resolve) => (accept = resolve));
  const running = await delay(await target(accept), options);
  const near = client(running.port);
  return { running, near, far: await accepted };
}

async function arrival(from: Socket, to: Socket): Promise<number> {
  const start = performance.now();
  from.write("x");
  await once(to, "data");
  return performance.now() - start;
}
const between = (value: number, low: number, high: number) =>
  assert.ok(value >= low && value < high, `${value.toFixed(0)} ms is not within ${low}..${high}`);

describe("phone-test-delay (T-039 S4.6)", () => {
  it("delays each direction by half the round trip", LIMIT, async () => {
    assert.deepEqual(fromRoundTrip(600), { delayMsPerDirection: 300 });
    const { near, far } = await pair({ ...fromRoundTrip(600), handshakeDelay: false });
    between(await arrival(near, far), 295, 550);
    between(await arrival(far, near), 295, 550);
  });

  it("makes the first bytes of a new connection wait one round trip more, unless switched off", LIMIT, async () => {
    const on = await pair(fromRoundTrip(400));
    between(await arrival(on.near, on.far), 560, 850);
    between(await arrival(on.near, on.far), 195, 450);
    const off = await pair({ ...fromRoundTrip(400), handshakeDelay: false });
    between(await arrival(off.near, off.far), 195, 450);
  });

  it("delays a WebSocket upgrade and exchange like a network would", LIMIT, async () => {
    const http = createHttpServer().on("upgrade", (request, socket) => {
      const accept = createHash("sha1")
        .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      socket.on("data", (frame: Buffer) => {
        const payload = frame.subarray(6).map((byte, i) => byte ^ frame[2 + (i % 4)]!);
        socket.write(Buffer.from([frame[0]!, payload.length, ...payload]));
        if ((frame[0]! & 0x0f) === 8) socket.end(); // the close frame: the server hangs up first
      });
    });
    const running = await delay(await listen(http), fromRoundTrip(300));
    let start = performance.now();
    const ws = new WebSocket(`ws://${HOST}:${running.port}/`);
    await once(ws, "open");
    between(performance.now() - start, 560, 1200); // TCP handshake and upgrade: two round trips
    start = performance.now();
    ws.send("ping");
    const [message] = (await once(ws, "message")) as [MessageEvent];
    between(performance.now() - start, 295, 700);
    assert.equal(message.data, "ping");
    ws.close(1000);
    await once(ws, "close");
  });

  it("keeps 5 MB in odd pieces unchanged while pausing and resuming", LIMIT, async () => {
    const running = await delay(await echo(), { delayMsPerDirection: 2, maxBufferedBytes: 64 * 1024 });
    const sent = randomBytes(5_000_000);
    const socket = client(running.port);
    const received = buffer(socket);
    const sizes = [1, 7, 1023, 4097, 65_537, 3];
    for (let at = 0, i = 0; at < sent.length; at += sizes[i++ % sizes.length]!) {
      socket.write(sent.subarray(at, at + sizes[i % sizes.length]!));
    }
    socket.end();
    assert.ok(sent.equals(await received));
  });

  it("does not take in more than its limit from a sender whose reader is slow", LIMIT, async () => {
    const { near, far } = await pair({ maxBufferedBytes: 64 * 1024 });
    near.pause();
    const size = 48 * 1024 * 1024;
    far.end(Buffer.alloc(size, 7));
    await sleep(700);
    assert.ok(far.writableLength > 0, "the program swallowed everything while nobody was reading");
    assert.equal((await buffer(near)).length, size);
  });

  it("limits the bytes per second of one direction, shared by its connections", LIMIT, async () => {
    const running = await delay(await echo());
    running.set({ bytesPerSecondPerDirection: 1_000_000 });
    const start = performance.now();
    const replies = [1, 2].map(() => {
      const socket = client(running.port);
      socket.end(Buffer.alloc(300_000));
      return buffer(socket);
    });
    for (const reply of await Promise.all(replies)) assert.equal(reply.length, 300_000);
    between(performance.now() - start, 500, 2000);
  });

  it("holds both directions once and then releases them", LIMIT, async () => {
    const { running, near, far } = await pair();
    running.hold(1);
    const times = await Promise.all([arrival(near, far), arrival(far, near)]);
    for (const time of times) between(time, 950, 1600);
    assert.throws(() => running.hold(1), /once/);
  });

  it("passes on a half close and still delivers the answer", LIMIT, async () => {
    const port = await target(async (socket) => void socket.end(`got ${await text(socket)}`));
    const socket = client((await delay(port, fromRoundTrip(100))).port);
    socket.end("hello");
    assert.equal(await text(socket), "got hello");
  });

  it("passes on a reset from either side and a target that refuses", LIMIT, async () => {
    const wasReset = (socket: Socket) => new Promise<boolean>((done) => socket.resume().once("close", done));
    for (const side of ["near", "far"] as const) {
      const ends = await pair(fromRoundTrip(100));
      const closed = wasReset(side === "near" ? ends.far : ends.near);
      ends[side].resetAndDestroy();
      assert.equal(await closed, true);
    }
    const gone = createServer();
    const port = await listen(gone);
    gone.close();
    assert.equal(await wasReset(client((await delay(port)).port)), true);
  });

  it("serves 50 connections at once", LIMIT, async () => {
    const running = await delay(await echo(), fromRoundTrip(100));
    const messages = Array.from({ length: 50 }, (_, i) => `connection ${i}`);
    const replies = messages.map((message) => {
      const socket = client(running.port);
      socket.end(message);
      return text(socket);
    });
    assert.deepEqual(await Promise.all(replies), messages);
  });

  it("refuses addresses that are not 127.0.0.1 and settings that make no sense", LIMIT, async () => {
    const base = { listenPort: 0, targetPort: 9 };
    for (const host of ["0.0.0.0", "::", "192.0.2.1", "example.com", "localhost"]) {
      await assert.rejects(startDelay({ ...base, listenHost: host }), /127\.0\.0\.1/);
      await assert.rejects(startDelay({ ...base, targetHost: host }), /127\.0\.0\.1/);
    }
    await assert.rejects(startDelay({ listenPort: 9, targetPort: 9 }), /differ/);
    await assert.rejects(startDelay({ listenPort: 0, targetPort: 70_000 }), /targetPort/);
    await assert.rejects(startDelay({ ...base, maxBufferedBytes: 0 }), /maxBufferedBytes/);
    await assert.rejects(startDelay({ ...base, delayMsPerDirection: -1 }), /delayMsPerDirection/);
    await assert.rejects(startDelay({ ...base, bytesPerSecondPerDirection: 0 }), /bytesPerSecondPerDirection/);
    const running = await delay(9);
    assert.throws(() => running.set({ delayMsPerDirection: Number.NaN }), /delayMsPerDirection/);
    assert.throws(() => running.hold(0), /seconds/);
  });

  it("leaves no connection, listener or timer behind after close", LIMIT, async () => {
    const handles = () =>
      process.getActiveResourcesInfo().filter((name) => /^(TCPSocketWrap|TCPServerWrap|Timeout)$/.test(name)).length;
    const port = await echo();
    await sleep(50);
    const before = handles();
    const running = await startDelay({ listenPort: 0, targetPort: port, delayMsPerDirection: 30_000 });
    const socket = connect({ port: running.port, host: HOST });
    await once(socket, "connect");
    socket.write("still waiting in the program");
    await sleep(50);
    const closed = once(socket.resume(), "close");
    await Promise.all([running.close(), running.close(), closed]);
    await sleep(50);
    assert.equal(handles(), before);
    await assert.rejects(once(connect({ port: running.port, host: HOST }), "connect"), /ECONNREFUSED/);
  });
});

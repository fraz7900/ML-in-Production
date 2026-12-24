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

/** One program for the given targets, listening on free ports. `port` is the first of them. */
async function delay(targets: number | number[], options: Partial<DelayOptions> = {}) {
  const ports = [targets].flat().map((targetPort) => ({ listenPort: 0, targetPort }));
  const running = await startDelay({ ports, ...options });
  cleanups.push(() => running.close());
  return { ...running, port: running.ports[0]! };
}

function client(port: number): Socket {
  const socket = connect({ port, host: HOST, allowHalfOpen: true }).on("error", () => {});
  socket.setNoDelay(true);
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

/** Resolves with the time at which the last of `count` bytes arrived. */
function received(socket: Socket, count: number): Promise<number> {
  return new Promise((done) => {
    let seen = 0;
    const take = (data: Buffer) => {
      seen += data.length;
      if (seen < count) return;
      socket.off("data", take);
      done(performance.now());
    };
    socket.on("data", take);
  });
}
async function arrival(from: Socket, to: Socket, bytes = 1): Promise<number> {
  const start = performance.now();
  const last = received(to, bytes);
  from.write(Buffer.alloc(bytes));
  return (await last) - start;
}
const between = (value: number, low: number, high: number) =>
  assert.ok(value >= low && value < high, `${value.toFixed(0)} ms is not within ${low}..${high}`);
const handles = () =>
  process.getActiveResourcesInfo().filter((name) => /^(TCPSocketWrap|TCPServerWrap|Timeout)$/.test(name)).length;

describe("phone-test-delay (T-039 S4.6)", () => {
  it("delays each direction by half the round trip", LIMIT, async () => {
    assert.deepEqual(fromRoundTrip(600), { delayMsPerDirection: 300 });
    const { near, far } = await pair({ ...fromRoundTrip(600), handshakeDelay: false });
    between(await arrival(near, far), 295, 550);
    between(await arrival(far, near), 295, 550);
  });

  it("does not add up the delays of many small pieces", LIMIT, async () => {
    const { near, far } = await pair({ delayMsPerDirection: 150, handshakeDelay: false });
    const all = received(far, 20);
    let lastSent = 0;
    for (let i = 0; i < 20; i++) {
      lastSent = performance.now();
      near.write("x");
      await sleep(10);
    }
    between((await all) - lastSent, 145, 400);
  });

  it("makes the first bytes of a new connection wait one round trip more, unless switched off", LIMIT, async () => {
    const on = await pair(fromRoundTrip(400));
    between(await arrival(on.near, on.far), 560, 850);
    between(await arrival(on.near, on.far), 195, 450);
    const off = await pair({ ...fromRoundTrip(400), handshakeDelay: false });
    between(await arrival(off.near, off.far), 195, 450);
  });

  it("does not keep back the second of two small writes, in either direction", LIMIT, async () => {
    for (const side of ["near", "far"] as const) {
      const ends = await pair();
      ends.far.setNoDelay(true);
      const [from, to] = side === "near" ? [ends.near, ends.far] : [ends.far, ends.near];
      const times: number[] = [];
      for (let i = 0; i < 15; i++) {
        const all = received(to, 20);
        from.write("header----");
        await sleep(3);
        const start = performance.now();
        from.write("body------");
        times.push((await all) - start);
        await arrival(to, from);
      }
      between(times.sort((a, b) => a - b)[7]!, 0, 20);
    }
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
    const reply = buffer(socket);
    const sizes = [1, 7, 1023, 4097, 65_537, 3];
    for (let at = 0, i = 0; at < sent.length; at += sizes[i++ % sizes.length]!) {
      socket.write(sent.subarray(at, at + sizes[i % sizes.length]!));
    }
    socket.end();
    assert.ok(sent.equals(await reply));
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

  it("never delivers a message sooner than its size allows at the rate", LIMIT, async () => {
    const { near, far } = await pair({ bytesPerSecondPerDirection: 16_000, handshakeDelay: false });
    between(await arrival(near, far, 800), 50, 350);
    between(await arrival(near, far, 1600), 100, 400);
  });

  it("has one rate limit for all its ports and connections, like one radio link", LIMIT, async () => {
    const arrivals: Array<Promise<number>> = [];
    const sink = () => target((s) => void arrivals.push(received(s, 30_000)));
    const running = await delay([await sink(), await sink()]);
    running.set({ bytesPerSecondPerDirection: 100_000 });
    const start = performance.now();
    const sockets = running.ports.flatMap((port) => [client(port), client(port)]);
    for (const socket of sockets) socket.write(Buffer.alloc(30_000));
    while (arrivals.length < sockets.length) await sleep(5);
    between(Math.max(...(await Promise.all(arrivals))) - start, 1200, 2500);
  });

  it("lets connections take turns at the rate limit", LIMIT, async () => {
    let arrived!: (time: number) => void;
    const small = new Promise<number>((resolve) => (arrived = resolve));
    const ports = [
      await target((s) => void s.resume()),
      await target((s) => void s.once("data", () => arrived(performance.now()))),
    ];
    const running = await delay(ports, { bytesPerSecondPerDirection: 16_000, handshakeDelay: false });
    client(running.ports[0]!).write(Buffer.alloc(80_000)); // five seconds of traffic
    const second = client(running.ports[1]!);
    await sleep(300);
    const start = performance.now();
    second.write(Buffer.alloc(300));
    between((await small) - start, 15, 300);
  });

  it("is a dead link during a hold: everything sets out again when it ends", LIMIT, async () => {
    const seen = new Map<string, number>();
    const running = await delay(
      await target((s) => void s.on("data", (d: Buffer) => seen.set(String(d), performance.now()))),
      fromRoundTrip(1000),
    );
    const old = client(running.port);
    await sleep(1100);
    const young = client(running.port); // still in its handshake when the hold begins
    old.write("old");
    await sleep(100);
    const start = performance.now();
    running.hold(1);
    assert.throws(() => running.hold(1), /already running/);
    await sleep(500);
    client(running.port).write("new");
    young.write("young");
    while (seen.size < 3) await sleep(10);
    between(seen.get("old")! - start, 1495, 1900);
    between(seen.get("young")! - start, 2495, 2900);
    between(seen.get("new")! - start, 2495, 2900);
    running.hold(0.1); // the last one is over
  });

  it("holds the other direction too", LIMIT, async () => {
    const { running, near, far } = await pair();
    running.hold(0.5);
    for (const time of await Promise.all([arrival(near, far), arrival(far, near)])) between(time, 495, 1100);
  });

  // F-T-039-581: a hold that is shorter than a booked piece of the rate limit must still cost its time.
  // At 16,000 bytes/s, 800 bytes are one piece that is booked for 50 ms.
  const slowLink = { bytesPerSecondPerDirection: 16_000, handshakeDelay: false };

  it("starts a booked piece again when a short hold ends", LIMIT, async () => {
    const { running, near, far } = await pair(slowLink);
    const last = received(far, 800);
    near.write(Buffer.alloc(800));
    await sleep(10);
    const end = performance.now() + 20;
    running.hold(0.02);
    between((await last) - end, 50, 250);
  });

  it("books the pieces of two connections again after a short hold, one after the other", LIMIT, async () => {
    const accepted: Socket[] = [];
    const running = await delay(await target((socket) => void accepted.push(socket)), slowLink);
    const nears = [client(running.port), client(running.port)];
    while (accepted.length < 2) await sleep(2);
    const last = accepted.map((socket) => received(socket, 800));
    for (const near of nears) near.write(Buffer.alloc(800));
    await sleep(10);
    const end = performance.now() + 20;
    running.hold(0.02);
    const [first, second] = (await Promise.all(last)).sort((a, b) => a - b);
    between(first! - end, 50, 250);
    between(second! - end, 100, 300);
  });

  it("starts a booked piece again after the delay, too", LIMIT, async () => {
    const { running, near, far } = await pair({ ...slowLink, delayMsPerDirection: 10 });
    const last = received(near, 800);
    far.write(Buffer.alloc(800)); // booked from 10 to 60 ms
    await sleep(25);
    const end = performance.now() + 20;
    running.hold(0.02);
    between((await last) - end, 60, 260);
  });

  it("forgets the booking of a connection that is gone", LIMIT, async () => {
    const accepted: Socket[] = [];
    const running = await delay(await target((socket) => void accepted.push(socket)), slowLink);
    const gone = client(running.port);
    while (accepted.length < 1) await sleep(2);
    gone.write(Buffer.alloc(800));
    await sleep(10);
    gone.resetAndDestroy();
    await sleep(10);
    const near = client(running.port);
    while (accepted.length < 2) await sleep(2);
    const end = performance.now() + 200;
    running.hold(0.2);
    const last = received(accepted[1]!, 800);
    near.write(Buffer.alloc(800));
    between((await last) - end, 50, 95);
  });

  // F-T-039-661 to 663: what a hold books again, with the settings that hold then.
  async function throughOne(count: number, options: Partial<DelayOptions>) {
    const fars: Socket[] = [];
    const running = await delay(await target((socket) => void fars.push(socket)), options);
    const nears = Array.from({ length: count }, () => client(running.port));
    while (fars.length < count) await sleep(2);
    return { running, nears, fars };
  }

  it("counts the booked pieces once around a hold", LIMIT, async () => {
    const { running, nears, fars } = await throughOne(8, slowLink);
    const all = fars.map((far) => received(far, 800));
    for (const near of nears) near.write(Buffer.alloc(800)); // booked for 400 ms in all
    await sleep(10);
    const end = performance.now() + 20;
    running.hold(0.02);
    between(Math.max(...(await Promise.all(all))) - end, 400, 650);
  });

  for (const moment of ["just before", "during"]) {
    it(`books again at a rate that was lowered ${moment} a hold, in both directions`, LIMIT, async () => {
      const { running, near, far } = await pair(slowLink);
      const both = [received(far, 800), received(near, 800)];
      near.write(Buffer.alloc(800));
      far.write(Buffer.alloc(800));
      await sleep(10);
      if (moment === "just before") running.set({ bytesPerSecondPerDirection: 1000 });
      const end = performance.now() + 200;
      running.hold(0.2);
      if (moment === "during") running.set({ bytesPerSecondPerDirection: 1000 });
      for (const time of await Promise.all(both)) between(time - end, 800, 1800);
    });
  }

  it("charges the others nothing for connections cut off during a hold", LIMIT, async () => {
    const { running, nears, fars } = await throughOne(17, slowLink);
    const all = fars.map((far) => received(far, 800));
    for (const near of nears) near.write(Buffer.alloc(800, nears.indexOf(near)));
    await sleep(10);
    const end = performance.now() + 300;
    running.hold(0.3);
    for (const near of nears.slice(0, 16)) near.resetAndDestroy();
    between((await Promise.race(all)) - end, 50, 300);
  });

  it("books again with the delay that was lowered before a hold", LIMIT, async () => {
    const { running, near, far } = await pair({ bytesPerSecondPerDirection: 2, delayMsPerDirection: 500, handshakeDelay: false });
    const last = received(far, 1);
    near.write("x"); // booked from 500 to 1,000 ms
    await sleep(700);
    running.set({ delayMsPerDirection: 0 });
    const end = performance.now() + 100;
    running.hold(0.1);
    between((await last) - end, 500, 850);
  });

  it("uses the delay that was raised during a hold, for the handshake too", LIMIT, async () => {
    let accept!: (socket: Socket) => void;
    const accepted = new Promise<Socket>((resolve) => (accept = resolve));
    const running = await delay(await target(accept), { delayMsPerDirection: 10 });
    // The connection is made during the hold: made before it, its 20 ms handshake is over on a busy machine.
    const start = performance.now();
    running.hold(1);
    const near = client(running.port);
    const last = received(await accepted, 1);
    await sleep(600); // slow on purpose: longer than the handshake would last without the hold
    near.write("x");
    running.set({ delayMsPerDirection: 200 });
    assert.ok(performance.now() < start + 1000, "the hold was over before the delay was raised");
    // The hold, then the handshake (400) and the delay (200), both raised. Either left as it was gives 1,410 at most.
    between((await last) - start, 1595, 1950);
  });

  it("opens the ports it checked, whatever the caller changes meanwhile", LIMIT, async () => {
    const ports = [{ listenPort: 0, targetPort: 9 }, { listenPort: 0, targetPort: 9 }];
    const starting = startDelay({ ports });
    ports[1]!.listenPort = -1;
    const running = await starting;
    cleanups.push(() => running.close());
    assert.equal(running.ports.length, 2);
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

  it("refuses addresses that are not 127.0.0.1 and settings of a wrong type or size", LIMIT, async () => {
    const pairOf = (listenPort: unknown, targetPort: unknown) => ({ listenPort, targetPort });
    const refused = async (options: object, message: RegExp) =>
      assert.rejects(startDelay({ ports: [pairOf(0, 9)], ...options } as DelayOptions), message);
    for (const host of ["0.0.0.0", "::", "192.0.2.1", "example.com", "localhost"]) {
      await refused({ listenHost: host }, /127\.0\.0\.1/);
      await refused({ targetHost: host }, /127\.0\.0\.1/);
    }
    for (const ports of [[], undefined]) await refused({ ports }, /ports/);
    for (const listenPort of [{ port: 0, host: "127.0.0.2" }, "8", 1.5, -1, undefined]) {
      await refused({ ports: [pairOf(listenPort, 9)] }, /listenPort/);
    }
    for (const targetPort of ["9", 0, 70_000]) await refused({ ports: [pairOf(0, targetPort)] }, /targetPort/);
    await refused({ ports: [pairOf(9, 9)] }, /differ/);
    await refused({ ports: [pairOf(9, 10), pairOf(10, 11)] }, /differ/);
    const wrong = {
      delayMsPerDirection: ["150", -1, Number.NaN],
      bytesPerSecondPerDirection: ["1000", 0, Infinity],
      maxBufferedBytes: ["5", 0, Infinity],
      handshakeDelay: ["false", 0],
    };
    for (const [name, values] of Object.entries(wrong)) {
      for (const value of values) await refused({ [name]: value }, new RegExp(name));
    }
    const running = await delay(9);
    assert.throws(() => running.set({ delayMsPerDirection: "1" as unknown as number }), /delayMsPerDirection/);
    for (const seconds of [0, "1" as unknown as number, Infinity]) assert.throws(() => running.hold(seconds), /seconds/);
  });

  it("closes the ports it had opened when a later one is taken", LIMIT, async () => {
    const taken = await echo();
    await sleep(50);
    const before = handles();
    const ports = [{ listenPort: 0, targetPort: 9 }, { listenPort: taken, targetPort: 9 }];
    await assert.rejects(startDelay({ ports }), /EADDRINUSE/);
    await sleep(50);
    assert.equal(handles(), before);
  });

  it("leaves no connection, listener or timer behind after close", LIMIT, async () => {
    const port = await echo();
    await sleep(50);
    const before = handles();
    const ports = [{ listenPort: 0, targetPort: port }, { listenPort: 0, targetPort: port }];
    const running = await startDelay({ ports, delayMsPerDirection: 30_000 });
    const socket = connect({ port: running.ports[1]!, host: HOST });
    await once(socket, "connect");
    socket.write("still waiting in the program");
    await sleep(50);
    const closed = once(socket.resume(), "close");
    await Promise.all([running.close(), running.close(), closed]);
    await sleep(50);
    assert.equal(handles(), before);
    for (const listening of running.ports) {
      await assert.rejects(once(connect({ port: listening, host: HOST }), "connect"), /ECONNREFUSED/);
    }
  });
});

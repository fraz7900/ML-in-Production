// What does `send2` say when an error or a GOAWAY comes just before, together with or just after a whole answer, and when
// the answer is cut? A peer of this computer that writes HTTP/2 frames by hand (in the clear, no container), so that the
// order and the packets are exact. Three versions of `send2`, 20 times each.
// Usage: node data/h3b-review4/peer.mjs
import { once } from "node:events";
import { connect } from "node:http2";
import { createServer } from "node:net";
import { VERSIONS, limitCheckAt, send2At } from "./send2.mjs";

const TIMES = 20;
const frame = (type, flags, stream, payload = Buffer.alloc(0)) => {
  const head = Buffer.alloc(9);
  head.writeUIntBE(payload.length, 0, 3);
  head[3] = type;
  head[4] = flags;
  head.writeUInt32BE(stream, 5);
  return Buffer.concat([head, payload]);
};
const u32 = (value) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
const SETTINGS = frame(4, 0, 0);
const ACK = frame(4, 1, 0);
// 0x88 is `:status: 200` and 0x8d `:status: 404` in the static table.
const H200 = frame(1, 4, 1, Buffer.from([0x88]));
const EMPTY404 = frame(1, 5, 1, Buffer.from([0x8d]));
const PART = frame(0, 0, 1, Buffer.from("part"));
const LAST = frame(0, 1, 1, Buffer.from("rest"));
const reset = (code) => frame(3, 0, 1, u32(code));
const goaway = (code) => frame(7, 0, 0, Buffer.concat([u32(1), u32(code)]));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const WHOLE = [H200, PART, LAST];

// [name, what the peer does, the status a strict reader gives, null where both are defensible]
const cases = [
  ["whole", async (s) => { s.write(Buffer.concat(WHOLE)); }, 200],
  ["whole in three packets", async (s) => { for (const one of WHOLE) { s.write(one); await wait(20); } }, 200],
  ["empty 404", async (s) => { s.write(EMPTY404); }, 404],
  ["GOAWAY 0, 100 ms, then whole", async (s) => { s.write(goaway(0)); await wait(100); s.write(Buffer.concat(WHOLE)); }, 200],
  ["headers, GOAWAY 0, 100 ms, rest", async (s) => { s.write(Buffer.concat([H200, goaway(0)])); await wait(100); s.write(Buffer.concat([PART, LAST])); }, 200],
  ["whole + GOAWAY 0, one packet", async (s) => { s.write(Buffer.concat([...WHOLE, goaway(0)])); }, 200],
  ["empty 404 + GOAWAY 0, one packet", async (s) => { s.write(Buffer.concat([EMPTY404, goaway(0)])); }, 404],
  ["whole + RST 0, one packet", async (s) => { s.write(Buffer.concat([...WHOLE, reset(0)])); }, 200],
  ["whole, then FIN at once", async (s) => { s.end(Buffer.concat(WHOLE)); }, 200],
  ["whole, 50 ms, TCP reset", async (s) => { s.write(Buffer.concat(WHOLE)); await wait(50); s.resetAndDestroy(); }, 200],
  ["whole, TCP reset at once", async (s) => { s.write(Buffer.concat(WHOLE), () => s.resetAndDestroy()); }, null],
  ["whole, 50 ms, GOAWAY 2", async (s) => { s.write(Buffer.concat(WHOLE)); await wait(50); s.write(goaway(2)); }, 200],
  ["whole + GOAWAY 2, one packet", async (s) => { s.write(Buffer.concat([...WHOLE, goaway(2)])); }, null],
  ["whole + RST 2, one packet", async (s) => { s.write(Buffer.concat([...WHOLE, reset(2)])); }, null],
  ["cut: headers, part, RST 2", async (s) => { s.write(H200); await wait(20); s.write(PART); await wait(20); s.write(reset(2)); }, 0],
  ["cut: headers + part + RST 2, one packet", async (s) => { s.write(Buffer.concat([H200, PART, reset(2)])); }, 0],
  ["cut: headers + RST 2, one packet", async (s) => { s.write(Buffer.concat([H200, reset(2)])); }, 0],
  ["cut: headers, part, GOAWAY 2", async (s) => { s.write(H200); await wait(20); s.write(PART); await wait(20); s.write(goaway(2)); }, 0],
  ["cut: headers + part + GOAWAY 2, one packet", async (s) => { s.write(Buffer.concat([H200, PART, goaway(2)])); }, 0],
  ["cut: headers, part, TCP reset", async (s) => { s.write(Buffer.concat([H200, PART])); await wait(50); s.resetAndDestroy(); }, 0],
  ["cut: headers, part, FIN (known, 1445)", async (s) => { s.write(Buffer.concat([H200, PART])); await wait(50); s.end(); }, 0],
  ["cut: headers, part, RST 8 (cancel)", async (s) => { s.write(Buffer.concat([H200, PART])); await wait(50); s.write(reset(8)); }, 0],
  ["cut: headers, part, RST 0", async (s) => { s.write(Buffer.concat([H200, PART])); await wait(50); s.write(reset(0)); }, 0],
  ["no answer: GOAWAY 9", async (s) => { s.write(goaway(9)); }, 0],
  ["no answer: RST 2, 100 ms, GOAWAY 9", async (s) => { s.write(reset(2)); await wait(100); s.write(goaway(9)); }, 0],
];

// Starts a peer that does `act(socket, stream number of the request on this connection)` for each request.
async function withPeer(act, use) {
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
    let bytes = Buffer.alloc(0);
    let greeted = false;
    socket.on("data", (chunk) => {
      bytes = Buffer.concat([bytes, chunk]);
      if (!greeted) {
        if (bytes.length < 24) return;
        greeted = true;
        bytes = bytes.subarray(24);
        socket.write(SETTINGS);
      }
      while (bytes.length >= 9) {
        const length = bytes.readUIntBE(0, 3);
        if (bytes.length < 9 + length) return;
        const [type, flags] = [bytes[3], bytes[4]];
        bytes = bytes.subarray(9 + length);
        if (type === 4 && !(flags & 1)) socket.write(ACK);
        // The request, whole: one HEADERS frame, or its last CONTINUATION.
        if ((type === 1 || type === 9) && flags & 4) setTimeout(() => void act(socket), 20);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await use(`http://127.0.0.1:${server.address().port}`);
  } finally {
    for (const socket of sockets) socket.destroy();
    server.close();
  }
}

let wrongAtHead = 0;
for (const [name, act, strict] of cases) {
  console.log(`${name}   (strict reader: ${strict ?? "either"})`);
  for (const [version, commit] of Object.entries(VERSIONS)) {
    const got = new Map();
    await withPeer(act, async (target) => {
      const send2 = send2At(commit, () => connect(target), undefined, "peer");
      for (let n = 0; n < TIMES; n += 1) {
        const { status, fault } = await Promise.race([send2("/v1/x"), wait(3_000).then(() => ({ status: "no end in 3 s" }))]);
        const said = `${status}${fault ? ` [${fault}]` : ""}`;
        got.set(said, (got.get(said) ?? 0) + 1);
        if (version.startsWith("head") && strict !== null && status !== strict) wrongAtHead += 1;
      }
    });
    console.log(`   ${version}  ${[...got].map(([said, count]) => `${count}x ${said}`).join("; ")}`);
  }
}

// The check of the large header with a peer that takes the first request and ends the second as named.
console.log("\ncheck `request headers over HTTP/2`");
for (const [name, second, wanted] of [
  ["GOAWAY 9", [goaway(9)], true], ["GOAWAY 90", [goaway(90)], false], ["GOAWAY 99", [goaway(99)], false], ["GOAWAY 19", [goaway(19)], false],
  ["GOAWAY 2", [goaway(2)], false], ["RST 2", [reset(2)], false], ["200", WHOLE, false],
  ["200 headers, then GOAWAY 9", [H200, goaway(9)], false],
]) {
  for (const [version, commit] of Object.entries(VERSIONS)) {
    const seen = [];
    let requests = 0;
    await withPeer(async (socket) => { requests += 1; socket.write(Buffer.concat(requests === 1 ? WHOLE : second)); }, async (target) => {
      const send2 = send2At(commit, () => connect(target), undefined, "peer");
      const counted = (path, more) => { if (path === "/v1/c") seen.push({ url: path }); return send2(path, more); };
      const [ok, said] = await limitCheckAt(commit, counted, seen);
      console.log(`   second request gets ${name}: ${version} ${ok ? "ok  " : "FAIL"} (wanted ${wanted ? "ok" : "FAIL"}): ${said}`);
    });
  }
}
console.log(`\nat head, answers unlike the strict reader's: ${wrongAtHead}`);

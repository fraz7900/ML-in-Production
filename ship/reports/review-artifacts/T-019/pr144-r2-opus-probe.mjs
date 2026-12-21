// Round-2 Opus check: probeTcp/probeUdp copied verbatim (types stripped) from webhook-stack.test.ts at 893d73f,
// run against the host's first non-internal IPv4 address. Prints fixed outcomes only, never the address.
import { createSocket } from "node:dgram";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const PROBE_TIMEOUT_MS = 2_000;
const outside = Object.values(networkInterfaces()).flat().find((e) => e?.family === "IPv4" && !e.internal)?.address;
if (outside === undefined) throw new Error("probe_no_non_loopback_address");

const probeTcp = (host, port) => new Promise((resolve) => {
  const socket = connect({ host, port });
  const timer = setTimeout(() => { socket.destroy(); resolve("timeout"); }, PROBE_TIMEOUT_MS);
  socket.on("connect", () => { clearTimeout(timer); socket.destroy(); resolve("connected"); });
  socket.on("error", (error) => { clearTimeout(timer); resolve(error.code ?? "error"); });
});

async function probeUdp(host, port) {
  const socket = createSocket("udp4");
  try {
    const outcome = new Promise((resolve) => {
      socket.on("error", (error) => resolve(error.code ?? "error"));
      setTimeout(() => resolve("silent"), PROBE_TIMEOUT_MS);
    });
    await new Promise((resolve, reject) => { socket.once("error", reject); socket.connect(port, host, resolve); }).catch(() => undefined);
    for (let attempt = 0; attempt < 3; attempt += 1) { try { socket.send(Buffer.from("probe")); } catch { break; } await delay(100); }
    return await outcome;
  } finally {
    socket.close();
  }
}

const [lk, tcp, udp] = process.argv.slice(2).map(Number);
console.log(JSON.stringify({ signalingTcp: await probeTcp(outside, lk), rtcTcp: await probeTcp(outside, tcp), rtcUdp: await probeUdp(outside, udp) }));

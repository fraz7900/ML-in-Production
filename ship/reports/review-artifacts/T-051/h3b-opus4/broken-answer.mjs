// `send2` of three commits against the shipped door (one container of my own). The stand-in begins the answer of
// /v1/broken (200) and cuts it. Then the good door is asked often: does a whole answer ever count as bad, and does the
// large header always give status 0, an open session and GOAWAY 9?
// Usage: node data/h3b-review4/broken-answer.mjs
import { connect as http2Connect } from "node:http2";
import { connect as tlsConnect } from "node:tls";
import { SHIPPED, end, httpsPort, start, tcp } from "./door.mjs";
import { VERSIONS, limitCheckAt, send2At } from "./send2.mjs";

const HOST = `door.test:${httpsPort}`;
const secure = (protocols) => tlsConnect({ socket: tcp(httpsPort), servername: "door.test", rejectUnauthorized: false, ALPNProtocols: protocols });
const count = async (times, ask) => {
  const got = new Map();
  for (let n = 0; n < times; n += 1) {
    const { status, body, open, fault } = await ask();
    const said = `${status} body ${JSON.stringify(body.slice(0, 12))} open ${open} fault "${fault}"`;
    got.set(said, (got.get(said) ?? 0) + 1);
  }
  return [...got].map(([said, times]) => `${times}x ${said}`).join("; ");
};
try {
  await start({ caddyfile: SHIPPED, tls: "tls internal", domain: "door.test" });
  for (const [version, commit] of Object.entries(VERSIONS)) {
    const send2 = send2At(commit, http2Connect, secure, HOST);
    console.log(`${version} cut answer:    ${await count(10, () => send2("/v1/broken"))}`);
    console.log(`${version} whole answer:  ${await count(100, () => send2("/v1/catalog"))}`);
    console.log(`${version} refused path:  ${await count(100, () => send2("/readyz"))}`);
    console.log(`${version} 11 000 bytes:  ${await count(50, () => send2("/v1/c", { "x-own": "a".repeat(11_000) }))}`);
    console.log(`${version} 14 000 bytes:  ${await count(50, () => send2("/v1/d", { "x-own": "a".repeat(14_000) }))}`);
  }
  // The check itself at the head, `seen` filled as the stand-in would for what the door lets through.
  const send2 = send2At(VERSIONS["head     "], http2Connect, secure, HOST);
  const results = [];
  for (let n = 0; n < 20; n += 1) {
    const seen = [];
    const counted = async (path, more) => { const got = await send2(path, more); if (got.status === 200) seen.push({ url: path }); return got; };
    results.push((await limitCheckAt(VERSIONS["head     "], counted, seen))[0]);
  }
  console.log(`check of the large header at the head: ${results.filter(Boolean).length} of ${results.length} ok`);
} finally {
  end();
}

// Is each new sentence true? `OPTIONS *`, and header limits over HTTP/2 with one large header and with many small ones.
import { connect as h2 } from "node:http2";
import { connect as tlsConnect } from "node:tls";
import { SHIPPED, arrived, end, httpsPort, start } from "./door.mjs";

const DOMAIN = "door.test";
const ask = (method, path, headers) => new Promise((resolve) => {
  const session = h2(`https://${DOMAIN}:${httpsPort}`, { createConnection: () =>
    tlsConnect({ host: "127.0.0.1", port: httpsPort, servername: DOMAIN, ALPNProtocols: ["h2"], rejectUnauthorized: false }) });
  let status = "none", sessionEnd = "session alive", limit = 0;
  const done = (word) => setTimeout(() => { session.destroy(); resolve(`${word}, status ${status}, ${sessionEnd}, limit announced ${limit}`); }, 300);
  session.on("remoteSettings", (settings) => { limit = settings.maxHeaderListSize; });
  session.on("error", (error) => { sessionEnd = `session ended: ${error.code}`; });
  session.on("goaway", (code) => { sessionEnd = `goaway ${code}`; });
  const stream = session.request({ ":method": method, ":path": path, ...headers });
  stream.on("response", (got) => { status = got[":status"]; });
  stream.on("data", () => undefined);
  stream.on("error", (error) => done(error.code));
  stream.on("end", () => done("ended"));
  stream.end();
});
const many = (count, size) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`x-own-${n}`, "a".repeat(size)]));
try {
  await start({ caddyfile: SHIPPED, tls: "tls internal", domain: DOMAIN });
  const tries = [["OPTIONS *", "OPTIONS", "*", {}], ["one of 11 000", "GET", "/v1/a", many(1, 11_000)], ["one of 12 250", "GET", "/v1/b", many(1, 12_250)],
    ["one of 12 400", "GET", "/v1/c", many(1, 12_400)], ["one of 14 000", "GET", "/v1/d", many(1, 14_000)], ["20 of 500", "GET", "/v1/e", many(20, 500)],
    ["20 of 650", "GET", "/v1/f", many(20, 650)], ["20 of 800", "GET", "/v1/g", many(20, 800)], ["40 of 800", "GET", "/v1/h", many(40, 800)]];
  for (const [name, method, path, headers] of tries) {
    const before = arrived.length;
    console.log(`${name}: ${await ask(method, path, headers)}; reached the server: ${arrived.length - before}`);
  }
} finally {
  end();
}
process.exit(0);

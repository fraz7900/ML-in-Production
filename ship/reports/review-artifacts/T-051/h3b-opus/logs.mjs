// Does the door write down who called when somebody asks for a certificate check? Certificate: Caddy's own.
import { CALLER, DOMAIN, HOST, end, httpPort, log, raw, secure, sleep, start } from "./door.mjs";

const request = (host, mark) => `GET /.well-known/acme-challenge/${mark}?q=mkquery HTTP/1.1\r\nHost: ${host}\r\n`
  + "User-Agent: mkagent\r\nAuthorization: Bearer mkauthorization\r\nConnection: close\r\n\r\n";
const first = (text) => text.split("\r\n")[0];
try {
  await start(process.argv[2] ? { REVIEW_CADDYFILE: process.argv[2] } : {});
  const before = log().split("\n").length;
  console.log("80, our name     ", first(await raw(request(DOMAIN, "mkpath1"), { plain: httpPort })));
  console.log("80, another name ", first(await raw(request("other.test", "mkpath2"), { plain: httpPort })));
  console.log("80, an address   ", first(await raw(request("127.0.0.1", "mkpath3"), { plain: httpPort })));
  console.log("443, our name    ", first(await raw(request(HOST, "mkpath4"))));
  console.log("443, another name", first(await raw(request("other.test", "mkpath5"))));
  const hello = (name) => new Promise((resolve) => {
    const socket = secure({ servername: name, ALPNProtocols: ["acme-tls/1"], rejectUnauthorized: false }, () => {
      socket.destroy(); resolve("shaken");
    });
    socket.on("error", (error) => resolve(error.code ?? error.message));
  });
  console.log("handshake acme-tls/1, our name    ", await hello(DOMAIN));
  console.log("handshake acme-tls/1, another name", await hello("mkname.test"));
  await sleep(500);
  const rows = log().split("\n");
  console.log(`--- log rows after the start (${rows.length - before}):`);
  for (const row of rows.slice(before - 1)) console.log(row);
  const bad = rows.filter((row) => row.includes(CALLER) || /mk(path|query|agent|authorization|name)/.test(row));
  console.log(`${bad.length === 0 ? "ok  " : "FAIL"} rows with the caller's address, path, query or header: ${bad.length}`);
  process.exitCode = bad.length === 0 ? 0 : 1;
} finally {
  end();
}

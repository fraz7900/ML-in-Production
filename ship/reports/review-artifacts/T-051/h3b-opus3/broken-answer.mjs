// Does the try-out's `send2` still notice an HTTP/2 answer that breaks off midway? The function is taken as text from
// both commits and run against the shipped door; the stand-in begins the answer of /v1/broken (200) and cuts it.
// Usage: node data/h3b-review3/broken-answer.mjs
import { spawnSync } from "node:child_process";
import { connect as http2Connect } from "node:http2";
import { stripTypeScriptTypes } from "node:module";
import { connect as tlsConnect } from "node:tls";
import { SHIPPED, end, httpsPort, start, tcp } from "./door.mjs";

const HOST = `door.test:${httpsPort}`;
const secure = (protocols) => tlsConnect({ socket: tcp(httpsPort), servername: "door.test", rejectUnauthorized: false, ALPNProtocols: protocols });
const send2At = (commit) => {
  const got = spawnSync("git", ["show", `${commit}:projects/yaarian/scripts/try-front-door.ts`], { encoding: "utf8" });
  if (got.status !== 0) throw new Error(got.stderr);
  const from = got.stdout.indexOf("const send2 =");
  const to = got.stdout.indexOf("// Writes `first`");
  if (from < 0 || to < from) throw new Error("send2 not found");
  const code = stripTypeScriptTypes(got.stdout.slice(from, to));
  return new Function("http2Connect", "secure", "HOST", `${code}\nreturn send2;`)(http2Connect, secure, HOST);
};
const show = ({ status, body, open, fault }) => JSON.stringify({ status, body, open, fault });
try {
  await start({ caddyfile: SHIPPED, tls: "tls internal", domain: "door.test" });
  for (const commit of ["61ede16aaebfd54c7909e9c1c617d9d6b509157d", "bbbeae36cc975ed6247e65b637e87928dedc0957"]) {
    const send2 = send2At(commit);
    console.log(`${commit.slice(0, 9)} whole answer:  ${show(await send2("/v1/catalog"))}`);
    for (let n = 0; n < 5; n += 1) console.log(`${commit.slice(0, 9)} broken answer: ${show(await send2("/v1/broken"))}`);
  }
} finally {
  end();
}

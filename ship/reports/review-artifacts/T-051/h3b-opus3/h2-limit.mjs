// F-T-051-1340 again: the check "request headers over HTTP/2" and `send2`, taken as text from both commits, against a
// peer of this computer WITHOUT any limit on headers (HTTP/2 in the clear, no container). Every case must be FAIL.
// After h3b-astra2/h2.mjs. Usage: node data/h3b-review3/h2-limit.mjs
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { connect, constants, createServer } from "node:http2";
import { stripTypeScriptTypes } from "node:module";

const cut = (text, from, to) => {
  const [start, stop] = [text.indexOf(from), text.indexOf(to)];
  if (start < 0 || stop < start) throw new Error(`not found: ${from}`);
  return text.slice(start, stop);
};
const codeAt = (commit) => {
  const got = spawnSync("git", ["show", `${commit}:projects/yaarian/scripts/try-front-door.ts`], { encoding: "utf8" });
  if (got.status !== 0) throw new Error(got.stderr);
  return stripTypeScriptTypes(cut(got.stdout, "const send2 =", "// Writes `first`"))
    + stripTypeScriptTypes(`async () => {${cut(got.stdout, 'await check("request headers over HTTP/2', 'await check("a body over')}}`)
      .replace(/^async \(\) => \{/, "").replace(/\}$/, "");
};
// What the peer does with the large request, or before it.
const cases = {
  "takes both": () => undefined,
  "is gone after the first": (peer, stream, path) => { if (path === "/v1/c") peer.close(); },
  "resets the stream of the second": (peer, stream, path) => path === "/v1/d" && stream.close(constants.NGHTTP2_INTERNAL_ERROR),
  "ends the second session with code 0": (peer, stream, path) => path === "/v1/d" && stream.session.goaway(0) !== null
    && setTimeout(() => stream.session?.destroy(), 50),
};
const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor;
for (const commit of ["61ede16aaebfd54c7909e9c1c617d9d6b509157d", "bbbeae36cc975ed6247e65b637e87928dedc0957"]) {
  for (const [name, act] of Object.entries(cases)) {
    const seen = [];
    const peer = createServer();
    peer.on("sessionError", () => undefined);
    peer.on("stream", (stream, headers) => {
      stream.on("error", () => undefined);
      seen.push({ url: headers[":path"] });
      const ended = act(peer, stream, headers[":path"]);
      if (stream.closed || stream.destroyed || (ended && headers[":path"] === "/v1/d")) return;
      stream.respond({ ":status": 200 });
      stream.end("ok");
    });
    peer.listen(0, "127.0.0.1");
    await once(peer, "listening");
    const target = `http://127.0.0.1:${peer.address().port}`;
    const check = async (_, run) => {
      const [ok, said] = await run();
      console.log(`${commit.slice(0, 9)} the peer ${name}: ${ok ? "ok   <- blind" : "FAIL"}: ${said}`);
    };
    await new AsyncFunction("HOST", "http2Connect", "secure", "seen", "check", codeAt(commit))("peer", () => connect(target), undefined, seen, check);
    if (peer.listening) peer.close();
  }
}

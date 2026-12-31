// flock -w 7000 /tmp/yaarian-tests-b.lock node data/h3b-review3/h2.mjs
// A fresh loopback peer per case. Substitute cleartext only for the TLS connection.
import assert from "node:assert/strict";
import {createServer, connect} from "node:http2";
import {once} from "node:events";
import {part,run} from "./source.mjs";

for (const mode of ["both pass","listener closed","normal rejection","different GOAWAY","under interrupted","forbidden interrupted"]) {
  for (const version of ["old","head"]) {
    const seen = [], observations = [];
    const server = createServer();
    server.on("stream",(stream,headers)=>{
      const url = headers[":path"];
      if (url === "/v1/d" && mode !== "both pass") {
        stream.session.goaway(mode === "different GOAWAY" ? 90 : 9);
        return;
      }
      if (mode === "forbidden interrupted") {
        stream.respond({":status":404});
      } else {
        seen.push({url});
        stream.respond({":status":200});
        if (mode === "listener closed") server.close();
      }
      if ((url === "/v1/c" && mode === "under interrupted") || url === "/readyz") {
        stream.on("error",()=>{});
        // Terminate the session after response headers but before END_STREAM.
        setTimeout(()=>stream.session.goaway(2),40);
      } else stream.end(mode === "forbidden interrupted" ? "" : "ok");
    });
    server.listen(27165,"127.0.0.1");
    await once(server,"listening");
    const HOST="127.0.0.1:27165";
    function http2Connect() {
      const session = connect("http://"+HOST);
      session.on("error",e=>observations.push(e.code));
      session.on("stream",()=>assert.fail());
      session.on("goaway",n=>observations.push("GOAWAY "+n));
      const request = session.request.bind(session);
      session.request = headers=>{
        const s=request(headers);
        s.on("error",e=>observations.push(headers[":path"]+" "+e.code));
        return s;
      };
      return session;
    }
    const p=(a,b)=>part(a,b,version);
    const code = p("const send2 =", "// Writes ") + (mode==="forbidden interrupted"
      ? p("const empty =", "async function startDoor") + p('await check("every forbidden','await check("the stand-in saw')
      : p('await check("request headers over HTTP/2','await check("a body over'));
    try {
      const [ok]=await run(mode+" "+version,code,{HOST,http2Connect,seen,forbidden:()=>[]});
      console.log("peer",seen.map(x=>x.url),"observed",observations);
      if(mode==="listener closed") {
        assert(observations.includes("ECONNREFUSED"));
        assert.equal(ok,version==="old");
      }
      if(mode==="normal rejection") assert.equal(ok,true);
      if(mode==="both pass") assert.equal(ok,false);
      if(mode.endsWith("interrupted")) assert(observations.includes("GOAWAY 2"));
    } finally {
      if(server.listening)server.close();
    }
  }
}

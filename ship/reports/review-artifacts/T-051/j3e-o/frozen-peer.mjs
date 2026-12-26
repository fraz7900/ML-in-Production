// Is the proxy of silent.mjs fair? A peer process frozen by SIGSTOP (as `docker pause` freezes one): does our socket, once we have
// ended it, stay open and keep us alive? No database: a small server started here, and frozen here. Own child only.
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { setTimeout as pause } from "node:timers/promises";

const child = spawn(process.execPath, ["-e", "require('net').createServer((s)=>s.on('data',()=>s.write('x'))).listen(0,'127.0.0.1',function(){console.log(this.address().port)})"],
  { stdio: ["ignore", "pipe", "ignore"] });
const port = Number(String(await new Promise((resolve) => child.stdout.once("data", resolve))));
const socket = connect(port, "127.0.0.1");
let closed = false;
socket.on("error", () => {}).on("close", () => { closed = true; });
await new Promise((resolve) => { socket.once("data", resolve); socket.write("a"); });
child.kill("SIGSTOP");
await pause(200);
socket.write("X", () => socket.end()); // what pg does at the end of an idle connection
for (const after of [1, 10, 30]) {
  await pause(after === 1 ? 1000 : after === 10 ? 9000 : 20_000);
  console.log(`frozen peer, ${after} s after our end: closed ${closed}`);
}
child.kill("SIGCONT");
await pause(300);
console.log(`peer awake again: closed ${closed}`);
child.kill("SIGKILL");

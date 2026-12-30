// From projects/yaarian: node --import tsx --import ../../data/h4a-review/probe.mjs scripts/try-server-logs.ts yaarian-backend:t051-h9a situations
// Hooks surround the real CLI only. No files or settings are rewritten.
import cp from 'node:child_process';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
const mode = process.argv.at(-1);
const spawn = cp.spawn;
const request = http.request;
const sockets = [];
let closed = false;
let held = 0;
let taken = false;
let completed = false;
let delayed = false;
if (mode === "situations") {
  globalThis.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      sockets.push(this);
      if ([2,3,4].includes(sockets.length)) this.addEventListener("open", () => this.close());
    }
  };
  http.request = (opts,callback) => {
    if (opts.path.includes("/v1/friendships?")) {
      console.log("PROBE query never sent");
      const req = request(opts,callback);
      req.destroy();
      return req;
    }
    const check = held && opts?.method === "POST" && opts.path.endsWith("/messages");
    return request(opts, response => {
      if (check) response.on('end',()=>{completed=true;});
      callback?.(response);
    });
  };
}
const stop = (signal) => {
  if (taken) return;
  taken = true;
  console.log("PROBE sending",signal,mode);
  process.kill(process.pid, signal);
};
cp.spawn = (bin,args,opts) => {
  const compose = bin === "docker" && args[0] === "compose";
  const last = args.at(-1);
  if (mode === "situations" && compose) {
    if (args.includes("stop") && ["postgres","redis"].includes(last)) {
      closed = sockets.at(-1)?.readyState !== 1;
      console.log("PROBE",last,"socket not open",closed);
    }
    if (args.includes("stop") && last === "backend") {
      console.log("PROBE backend stop AFTER response", completed);
    }
  }
  const child = spawn(bin,args,opts);
  if (!compose) return child;
  if (mode === "start" && args.includes("up")) setTimeout(()=>stop("SIGINT"),300);
  if (mode === "cleanup" && args.includes("down")) setTimeout(()=>stop("SIGTERM"),150);
  if (mode === "oneoff" && args.includes("run")) setTimeout(()=>stop("SIGINT"),350);
  if (args.includes("exec") && last?.startsWith("psql")) {
    const end = child.stdin.end.bind(child.stdin);
    child.stdin.end = (sql,...rest) => {
      if (sql?.includes("LOCK TABLE messages")) {
        held++;
        completed = false;
      }
      if (sql?.includes("SELECT pid FROM pg_stat_activity")) {
        const emit = child.emit;
        let data = "";
        child.stdout.on("data",chunk=>{data+=chunk});
        child.emit = function(event,...values) {
          if (event === "close" && /^\d+$/.test(data.trim())) {
            if (mode === "held") stop("SIGTERM");
            if (mode === "situations" && held === 4 && !delayed) {
              delayed = true;
              console.log("PROBE delay delivery of observed waiter 14s");
              setTimeout(()=>emit.call(this,event,...values),14000);
              return true;
            }
          }
          return emit.call(this,event,...values);
        };
      }
      return end(sql,...rest);
    };
  }
  return child;
};
syncBuiltinESMExports();

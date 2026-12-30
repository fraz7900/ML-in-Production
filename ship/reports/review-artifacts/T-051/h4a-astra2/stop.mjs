// Review of T-051 H4a: sends this process SIGTERM at a chosen moment, without a change in the scripts.
// STOP_AT: a pattern of a child's arguments, STOP_AFTER: how many ms after that child was started.
// STOP_MESSAGE: just before the n-th message is sent over HTTP.
import childProcess from "node:child_process";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";

const stopAt = process.env.STOP_AT ? new RegExp(process.env.STOP_AT) : undefined;
const stopAfter = Number(process.env.STOP_AFTER ?? 0);
const stopMessage = 8;
let stopped = false;
const stop = (why) => {
  if (stopped) return;
  stopped = true;
  setTimeout(() => {
    console.log(`[review] SIGTERM ${why}`);
    process.kill(process.pid, "SIGTERM");
  }, stopAfter);
};

const spawn = childProcess.spawn;
childProcess.spawn = (command, args, options) => {
  const child = spawn(command, args, options);
  if (stopAt?.test(`${command} ${args.join(" ")}`)) stop(`${stopAfter} ms after the start of a child that fits ${stopAt}`);
  return child;
};
syncBuiltinESMExports();

const request = http.request;
let messages = 0;
http.request = (options, callback) => {
  if (options?.method === "POST" && /\/messages$/.test(options.path)) {
    messages += 1;
    if (messages === stopMessage) stop(`with message ${messages} on its way`);
  }
  return request(options, callback);
};
syncBuiltinESMExports();

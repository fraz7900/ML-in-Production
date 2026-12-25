// node --import tsx --import <this> scripts/e2e-deletion-app.ts: the unchanged runner; only what it starts gets a fault.
import child from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const here = new URL(".", import.meta.url);
const spawn = child.spawn;
child.spawn = (command, args, options) => {
  const at = args.findIndex((arg) => arg.endsWith("e2e-server.ts"));
  if (at >= 0) return spawn(command, [...args.slice(0, at), "--import", new URL("e2e-server-hook.mjs", here).href, ...args.slice(at)],
    { ...options, env: { ...options.env, E2E_FAULT: process.env.E2E_FAULT ?? "none" } });
  const config = args.indexOf("--config");
  if (config >= 0) return spawn(command, args.map((arg, index) => index === config + 1 ? new URL("e2e-jest.config.cjs", here).pathname : arg), options);
  return spawn(command, args, options);
};
syncBuiltinESMExports();

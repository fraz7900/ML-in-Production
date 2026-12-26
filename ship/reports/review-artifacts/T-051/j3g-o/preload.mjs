// Changes src/index.ts in the child process only (INDEX_FAULT), without touching the tracked file.
import { appendFileSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const CLOSE = "void app.close().then(() => exit(0), () => {";
export const faults = {
  exitLeftOut: ["setTimeout(() => process.exit(code), 2_000).unref();", ""],
  exitAlwaysOne: ["process.exit(code), 2_000", "process.exit(1), 2_000"],
  exitRefd: ["2_000).unref();", "2_000);"],
  closeFails: [CLOSE, "void app.close().then(() => { throw new Error('close failed'); }).then(() => exit(0), () => {"],
  errorLate: [CLOSE, "void app.close().then(() => { setTimeout(() => { throw new Error('late'); }, 500); exit(0); }, () => {"],
};
const name = process.env.INDEX_FAULT;
if (name) registerHooks({
  load(url, context, next) {
    if (!url.split("?")[0].endsWith("/services/backend/src/index.ts")) return next(url, context);
    const source = readFileSync(fileURLToPath(url.split("?")[0]), "utf8");
    const [from, to] = faults[name];
    if (source.split(from).length !== 2) throw new Error(`FAULT_TARGET ${name}`);
    appendFileSync(new URL("./logs/loaded.txt", import.meta.url), `LOADED ${name} pid ${process.pid}\n`);
    return { format: "module-typescript", source: source.replace(from, () => to), shortCircuit: true };
  },
});

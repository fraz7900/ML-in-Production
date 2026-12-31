// faults.mjs (three at a time) and headers2.mjs side by side, under one hold of the lock. Prints as each one ends.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const run = (file) => new Promise((resolve) => {
  spawn(process.execPath, [fileURLToPath(new URL(file, import.meta.url))], { stdio: "inherit" }).on("close", resolve);
});
await Promise.all([run("./faults.mjs"), run("./headers2.mjs")]);

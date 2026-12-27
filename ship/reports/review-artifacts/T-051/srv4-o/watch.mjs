// After each case: servers, sockets and children of this worker, and folders in its own TMPDIR.
import { appendFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

afterEach(async ({ task }) => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const count = {};
  for (const name of process.getActiveResourcesInfo()) if (/Server|Socket|Process|TCP/.test(name)) count[name] = (count[name] ?? 0) + 1;
  const folders = readdirSync(tmpdir()).filter((name) => name.startsWith("yaarian-j3h-"));
  appendFileSync(process.env.O_WATCH, `${new Date().toISOString()} ${task.name} | ${Math.round(performance.now())} | ${JSON.stringify(count)} | folders ${folders.length}\n`);
});

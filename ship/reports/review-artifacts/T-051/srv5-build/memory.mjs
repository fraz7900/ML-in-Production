// Peak memory of the worker that ran one test file, and its heap at the end.
import { appendFileSync } from "node:fs";
import { afterAll, expect } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

afterAll(() => {
  const file = expect.getState().testPath.split("/").pop();
  appendFileSync(new URL("logs/memory.jsonl", import.meta.url), `${JSON.stringify({ label: process.env.SRV5_LABEL, file,
    peakMiB: Math.round(process.resourceUsage().maxRSS / 1024), heapMiB: Math.round(process.memoryUsage().heapUsed / 1048576) })}\n`);
});

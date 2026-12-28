import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { plant } from "./faults.mjs";

export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  if (!url.startsWith("file:") || !url.includes("/src/safety/erase/") || !loaded.source) return loaded;
  const code = plant(process.env.CHILD_FAULT, fileURLToPath(url.split("?")[0]), String(loaded.source));
  if (code === null) return loaded;
  appendFileSync(process.env.MARK, `LOADED ${process.env.CHILD_FAULT}\n`);
  return { ...loaded, source: code };
}

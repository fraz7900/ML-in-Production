// Loaded into a started server process (--import): plants the fault named in the query there too. The tests compare the
// child's stderr word for word, so the mark goes to child-loaded.txt instead.
import { appendFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

import { plant } from "./faults.mjs";

const id = new URL(import.meta.url).searchParams.get("fault");
registerHooks({ load(url, context, next) {
  const loaded = next(url, context);
  if (!url.startsWith("file:") || !url.includes("/services/backend/src/")) return loaded;
  const code = plant(id, url, String(loaded.source));
  if (code === undefined) return loaded;
  appendFileSync(fileURLToPath(new URL("./child-loaded.txt", import.meta.url)), `${id} loaded in a child\n`);
  return { ...loaded, source: code };
} });

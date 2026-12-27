// Tries the smallest repair of 730 while loading (no file changes): the three tests start the source through tsx instead of dist/.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (s) => fileURLToPath(new URL(s, import.meta.url));
export default {
  root: here("./clean/projects/yaarian/services/backend"), cacheDir: here("./cache/repair"),
  test: { fsModuleCache: false, maxWorkers: 3, testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "repair", enforce: "pre",
    transform(code, path) {
      if (!/\/safety\/erase\/(f6b|f6d|closings)\.test\.ts$/.test(path)) return;
      const next = code.replace(/(const CLI_PATH = .*)dist\/safety\/erase\/main\.js/, "$1src/safety/erase/main.ts")
        .replaceAll("[CLI_PATH,", '["--import", "tsx", CLI_PATH,').replaceAll("[link,", '["--import", "tsx", link,').replaceAll('join(dir, "main.js")', 'join(dir, "main.ts")');
      if (next === code || /CLI_PATH = .*dist\//.test(next)) throw Error("not replaced " + path);
      appendFileSync(here("./marks.log"), "repair " + path.split("/").pop() + " " + (next.split('"--import", "tsx"').length - 1) + "\n");
      return { code: next, map: null };
    },
  }],
};

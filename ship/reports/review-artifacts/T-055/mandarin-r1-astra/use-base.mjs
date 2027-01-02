import { readFileSync } from "node:fs";
export default {
  plugins: [{
    name: "base-catalog",
    enforce: "pre",
    load(id) {
      if (id.endsWith("/services/backend/src/catalog.ts")) return readFileSync(new URL("./base-catalog.ts", import.meta.url), "utf8");
    }
  }]
};

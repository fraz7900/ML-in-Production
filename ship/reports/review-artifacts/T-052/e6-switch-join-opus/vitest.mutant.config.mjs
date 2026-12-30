// The probe against a last step that does not count main's file tables and sessions. In memory only: no source is changed.
import base from "./vitest.config.mjs";

const from = `entry.disposition === "goes")\n  .flatMap(`;
const to = `entry.disposition === "goes" && !["files", "file_days", "sessions"].includes(table))\n  .flatMap(`;

export default {
  ...base,
  plugins: [{
    name: "mutate",
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0].endsWith("/safety/erase/last-step.ts")) return undefined;
      const next = code.replace("([, entry]) => " + from, "([table, entry]) => " + to);
      if (next === code) throw new Error("mutation did not apply");
      console.log("mutated last-step.ts");
      return next;
    },
  }],
};

// Replaces text in one script while it is loaded; the file on disk is not touched. Chosen by BREAK.
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { BREAKS } from "./break-list.mjs";
const wanted = BREAKS[process.env.BREAK];
if (wanted) {
  const [file, from, to] = wanted;
  registerHooks({
    load(url, context, next) {
      if (!url.split("?")[0].endsWith(`/projects/yaarian/scripts/${file}`)) return next(url, context);
      const text = readFileSync(fileURLToPath(url.split("?")[0]), "utf8");
      if (text.split(from).length !== 2) { console.error(`BREAK ${process.env.BREAK}: text found ${text.split(from).length - 1} times`); process.exit(9); }
      console.error("BREAK applied");
      return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(text.replace(from, () => to)) };
    },
  });
}

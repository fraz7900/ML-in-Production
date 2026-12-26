import { readFileSync } from "node:fs";

const { name, file, from, to, child, mark } = JSON.parse(process.env.J3H_FAULT);

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw new Error("Fault target missing or ambiguous: " + name);
  return source.replace(before, () => after);
}

export default {
  test: { fsModuleCache: false, testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "j3h-fault",
    enforce: "pre",
    transform(source, id) {
      if (child) {
        if (!id.endsWith("/src/index-shutdown.test.ts")) return;
        const marker = "import { readFileSync } from \"node:fs\";";
        const helper = [
          'import { readFileSync, appendFileSync } from "node:fs";',
          "function applyFault(text) {",
          "  const before = " + JSON.stringify(from) + ";",
          "  const after = " + JSON.stringify(to) + ";",
          '  if (text.split(before).length !== 2) throw new Error("Child fault target missing or ambiguous");',
          "  appendFileSync(" + JSON.stringify(mark) + ", " + JSON.stringify(name + "\n") + ");",
          "  return text.replace(before, () => after);",
          "}",
        ].join("\n");
        source = replaceOnce(source, marker, helper);
        if (file === "index.ts") {
          const read = 'const source = readFileSync(new URL(url), "utf8");';
          return replaceOnce(source, read, 'const source = applyFault(readFileSync(new URL(url), "utf8"));');
        }
        const load = "load(url, context, next) {";
        return replaceOnce(source, load, load + [
          "",
          '    if (url.endsWith("/src/app.ts")) {',
          '      const raw = applyFault(readFileSync(new URL(url), "utf8"));',
          '      return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(raw) };',
          "    }",
        ].join("\n"));
      }
      if (!id.endsWith("/src/" + file)) return;
      if (name === "old-order") {
        source = readFileSync(new URL("./base-lock-sites.ts", import.meta.url), "utf8");
      } else {
        source = replaceOnce(source, from, to);
      }
      return 'import { appendFileSync as markJ3hFault } from "node:fs";\nmarkJ3hFault(' +
        JSON.stringify(mark) + ", " + JSON.stringify(name + "\n") + ");\n" + source;
    },
  }],
};

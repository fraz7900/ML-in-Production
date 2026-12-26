const fault = JSON.parse(process.env.J3HO_FAULT ?? "{}");
export default {
  test: { fsModuleCache: false, testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "j3ho-fault",
    enforce: "pre",
    transform(source, id) {
      const edits = (fault.files ?? {})[id.split("/src/")[1]];
      if (!edits || !id.includes("/services/backend/src/")) return;
      let text = source;
      for (const [from, to] of edits) {
        if (text.split(from).length !== 2) throw new Error(`fault target missing or twice: ${fault.name}: ${from}`);
        text = text.replace(from, () => to);
      }
      return `import { appendFileSync as j3hoMark } from "node:fs";j3hoMark(${JSON.stringify(fault.mark)}, ${JSON.stringify(`${fault.name}\n`)});${text}`;
    },
  }],
};

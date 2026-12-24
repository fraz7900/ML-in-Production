// Does a forgotten fact really not compile? The sources are changed in memory only.
import { createRequire } from "node:module";

const project = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian";
const backend = `${project}/services/backend`;
const ts = createRequire(`${backend}/package.json`)("typescript");
const facts = `${backend}/src/talk/facts.ts`;
const contract = `${project}/packages/shared/dist/talk.d.ts`;
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(`${backend}/tsconfig.json`, ts.sys.readFile).config, ts.sys, backend);

const cases = {
  "nothing changed": [],
  "new server fact, no line in the table": [[facts, "  calleeInQuietHours: boolean;\n", "  calleeInQuietHours: boolean;\n  dailyShown: boolean;\n"]],
  "server fact marked as seen": [[facts, "calleeInQuietHours: { hidden: true", "calleeInQuietHours: { hidden: false"]],
  "line taken out of the table": [[facts, "  eitherInLiveCall: { hidden: true, good: false },\n", ""]],
  "new contract fact": [[contract, /(export declare const PracticeRequestFacts: z\.ZodObject<\{\n)/, "$1    brandNew: z.ZodBoolean;\n"]],
  "fact left out of toFacts": [[facts, "      calleeReceivesCalls: row.calleeReceivesCalls,\n", ""]],
};
for (const [name, edits] of Object.entries(cases)) {
  const host = ts.createCompilerHost(config.options);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (file, ...rest) => {
    const mine = edits.filter(([path]) => ts.sys.realpath(file) === path);
    if (!mine.length) return read(file, ...rest);
    let text = ts.sys.readFile(file);
    for (const [, from, to] of mine) {
      const next = text.replace(from, to);
      if (next === text) throw new Error(`${name}: text not found`);
      text = next;
    }
    return ts.createSourceFile(file, text, rest[0], true);
  };
  const program = ts.createProgram([facts], { ...config.options, noEmit: true }, host);
  const errors = ts.getPreEmitDiagnostics(program).map((d) => `TS${d.code} ${d.file?.fileName.split("/").at(-1)}: ${ts.flattenDiagnosticMessageText(d.messageText, " ").slice(0, 150)}`);
  console.log(`${name}: ${errors.length ? errors.join("\n    ") : "compiles"}`);
}

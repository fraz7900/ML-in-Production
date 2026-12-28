// In memory only. "deadline": no check of the deadline after COMMIT. "trap": report each place where a fake pool's
// empty reply to one of T3's new reads changes what the production code does.
const mode = process.env.T3_FAULT;

function swap(source, before, after) {
  if (source.split(before).length !== 2) throw Error(`source drift for ${mode}: ${before}`);
  return source.replace(before, () => after);
}

const said = (word) => `process.stderr.write("T3TRAP ${word} " + (globalThis.__vitest_worker__?.filepath ?? "?").split("/src/").pop()
  + " | " + (globalThis.__vitest_worker__?.current?.name ?? "?") + "\\n")`;

export default { plugins: [{
  name: "t3-fixture-faults",
  enforce: "pre",
  transform(source, id) {
    let mutated = source;
    if (mode === "deadline" && id.endsWith("/rooms/join-phases.ts")) {
      mutated = swap(source, "    if ((replyAt ?? clock.now()) >= bound) throw new JoinCheckError();\n", "");
    }
    if (mode === "trap" && id.endsWith("/rooms/join-check.ts")) {
      mutated = swap(mutated, "if (!found) throw new JoinCheckError();", `if (!found) { ${said("no-row")}; throw new JoinCheckError(); }`);
      mutated = swap(mutated, "if (!call.rowCount) return", `if (!call.rowCount && (${said("no-rowCount")}, true)) return`);
      mutated = swap(mutated, "if (!parties) return", `if (!parties && (${said("no-parties")}, true)) return`);
      mutated = swap(mutated, "    // A swept call may have been erased.", `    ${said("lockCall-threw")};\n    // A swept call may have been erased.`);
    }
    if (mutated !== source) {
      process.stderr.write(`LOADED ${mode}: ${id}\n`);
      return mutated;
    }
  },
}] };

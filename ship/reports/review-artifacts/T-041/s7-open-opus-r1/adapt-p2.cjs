// Round 1's practice probe, adapted to P2d: `silent`, one End after a refused Block, the take-back in the random orders.
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const changes = [
  ['["Block pressed", (t) => t.controller.blockPeer(FRIEND), ["over:true"]]', '["Block pressed", (t) => t.controller.blockPeer(FRIEND), ["over:true", "END"]],\n    ["taken back", (t) => t.controller.takeBackPractice(CALL_ID), ["END", "over:true"]]'],
  ['hangUp(t.controller.snapshot().gen, CALL_ID), ["END", "over:false"]]', 'hangUp(t.controller.snapshot().gen, CALL_ID), ["END", "over:true"]]'],
  ['t.runtime.finish(), ["END", "over:false"]]', 't.runtime.finish(), ["END", "over:true"]]'],
  ["it.each(ends.slice(1))(", 'it.each(ends.slice(1).filter(([name]) => name !== "taken back" && name !== "Block pressed"))('],
  ["const way = Math.floor(next() * 18);", "const way = Math.floor(next() * 19);"],
  ["else if (way === 17) t.audio.resolve(STARTED);", `else if (way === 17) t.audio.resolve(STARTED);
      else if (way === 18 && next() < 0.4) {
        taking += 1;
        const wasOver = t.words.some((word) => word !== "END");
        void t.controller.takeBackPractice(CALL_ID).then(() => (settledTakes += 1));
        if (wasOver && !t.words.includes("connected") && t.controller.snapshot().phase !== "idle") throw new Error("a take-back after the end made something");
      }
      if (!t.words.includes("connected") && t.controller.snapshot().phase === "ended") throw new Error(\`seed \${seed}: a screen without connected\`);`],
  ["    const steps: string[] = [];", "    const steps: string[] = [];\n    let [taking, settledTakes] = [0, 0];"],
  ["    const said = t.words.filter", "    if (settledTakes !== taking) throw new Error(`seed ${seed}: ${settledTakes} of ${taking} take-backs settled`);\n    const said = t.words.filter"],
];
let source = readFileSync(join(__dirname, "p2-old/practice.probe.test.ts"), "utf8");
for (const [from, to] of changes) {
  if (source.split(from).length !== 2) throw new Error(`does not fit once: ${from}`);
  source = source.replace(from, () => to);
}
writeFileSync(join(__dirname, "p2/practice.probe.test.ts"), source);

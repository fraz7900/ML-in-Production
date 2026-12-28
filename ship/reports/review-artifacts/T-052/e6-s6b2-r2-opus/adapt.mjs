// Writes my own copies of the earlier rounds' checks, with this worktree's paths and my database's name.
import { readFileSync, writeFileSync } from "node:fs";
const A = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052";
const mine = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/t052-s6b2r2-o";
const swaps = [["t-041-197-review-astra", "t-033-200-review-opus"], ["t-039-202-review-opus", "t-033-200-review-opus"],
  ["yaarian_t052s6b2bo_test", "yaarian_t052sw2o_test"], ["t052-s6b2b-o", "t052-s6b2r2-o"]];
for (const [dir, file, to] of [["e6-s6b2b-r1-opus", "server.check.ts", "server.check.ts"], ["e6-s6b2b-r1-opus", "close.check.ts", "close.check.ts"],
  ["e6-s6b2b-r1-opus", "settings.check.ts", "settings.check.ts"], ["e6-s6b2b-r1-opus", "readme.check.ts", "readme.check.ts"],
  ["e6-s6b2b-r1-opus", "kit.ts", "kit-switch.ts"], ["e6-s6b2a-r1-opus", "cost.check.ts", "cost.check.ts"], ["e6-s6b2a-r1-opus", "drop.mjs", "drop.mjs"]]) {
  let text = readFileSync(`${A}/${dir}/${file}`, "utf8");
  for (const [from, into] of swaps) text = text.replaceAll(from, into);
  if (file === "readme.check.ts") text = text.replace("./kit.ts", "./kit-switch.ts");
  if (file === "drop.mjs") text = text.replaceAll("yaarian_t052s6b2ao", "yaarian_t052sw2o");
  const put = (from, into) => { if (text.split(from).length !== 2) throw new Error(`${file}: ${from}`); text = text.replace(from, () => into); };
  if (file === "server.check.ts") {
    put(`import { spawn } from "node:child_process";`, `import { spawn, spawnSync } from "node:child_process";`);
    put(`it("the real server: off, chats, all"`, `function command(erasing, ...args) {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", ...args], { cwd: BACKEND, encoding: "utf8", timeout: 60_000,
    env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL, REDIS_URL: suite.config.REDIS_URL, ERASING: erasing } });
  console.log(\`$ ERASING=\${erasing} erase \${args.join(" ")} -> \${r.status}\\n\${r.stdout}\${r.stderr}\`);
}

it("the real server: off, chats, all"`);
    put(`  const all = await serve("all", 125);`, `  command("chats", "check"); command("chats", "dry-run");\n  const all = await serve("all", 125);\n  command("all", "check"); command("all", "dry-run");`);
  }
  if (file === "cost.check.ts") put(`  await sql("ANALYZE");`, `  if (process.env.NOANALYZE !== "1") await sql("ANALYZE");`);
  writeFileSync(`${mine}/${to}`, text);
}

npm query .workspace | node -e '
  const found = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const tested = found.filter((w) => w.scripts?.test).map((w) => w.name).sort().join();
  const known = "@yaarian/backend,@yaarian/mobile,@yaarian/shared";
  if (tested !== known) { console.error(`workspaces with tests: ${tested}; CI runs: ${known}`); process.exit(1); }
'

// Loaded into every node process of the run by NODE_OPTIONS. Only the jest that scripts/e2e-practice-app.ts starts is
// changed: it gets the config of my copy, so that the script itself runs as it is and no tracked file is touched.
if (process.env.P12_CONFIG && /jest[\\/]bin[\\/]jest\.js$/.test(process.argv[1] ?? "")) {
  const at = process.argv.indexOf("--config");
  if (at > 0) process.argv[at + 1] = process.env.P12_CONFIG;
}

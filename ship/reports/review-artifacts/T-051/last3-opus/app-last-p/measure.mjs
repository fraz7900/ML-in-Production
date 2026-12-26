// Opens each given page in the headless browser and prints what its own script measured; --shot also makes a picture.
import { execFileSync } from "node:child_process";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
const here = dirname(fileURLToPath(import.meta.url));
const browser = join(homedir(), ".cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell");
const args = process.argv.slice(2);
const picture = args.includes("--shot");
const size = (args.find((one) => one.startsWith("--size=")) ?? "--size=1600,3000").slice(7);
const common = ["--no-sandbox", "--disable-gpu", `--user-data-dir=${join(here, "browser")}`, `--window-size=${size}`];
for (const page of args.filter((one) => !one.startsWith("--"))) {
  const file = resolve(page);
  const dom = execFileSync(browser, [...common, "--dump-dom", `file://${file}`], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
  const out = dom.match(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/)?.[1] ?? "no #out";
  console.log(`== ${basename(page)}\n${out}`);
  if (picture) execFileSync(browser, [...common, `--screenshot=${file.replace(/\.html$/, ".png")}`, `file://${file}`], { stdio: "ignore" });
}

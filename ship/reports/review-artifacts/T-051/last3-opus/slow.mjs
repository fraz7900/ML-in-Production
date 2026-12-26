// Review only: the joined probe once more at human speed: 560 ms before each "Send report", 8 s after each return.
import { readFileSync, writeFileSync } from "node:fs";
const dir = new URL("./app-last-q/hij/", import.meta.url);
const text = readFileSync(new URL("joined-look.test.ts", dir), "utf8")
  .replaceAll('await press(s, "Send report");', '{ await new Promise((r) => setTimeout(r, 560)); await press(s, "Send report"); }')
  .replaceAll("await a.front(); await turn();", "await a.front(); await turn(); await new Promise((r) => setTimeout(r, 8_000));")
  .replaceAll("onclose?.(); await turn(); await turn();", "onclose?.(); await turn(); await turn(); await new Promise((r) => setTimeout(r, 11_000));");
writeFileSync(new URL("joined-slow.test.ts", dir), text);

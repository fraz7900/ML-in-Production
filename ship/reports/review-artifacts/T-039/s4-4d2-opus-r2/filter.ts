/** Does the screen filter leave the recorder's sentences whole, with serials like real ones? */
import { sanitizeText } from "../../projects/yaarian/scripts/phone-test-filter.js";

const serials = ["R5CT60ABCDE", "28161FDH2000XY"];
const said = [
  "Recording into data/phone-runs/2025-12-23T14-26-40-000Z.json",
  "The record of this run: data/phone-runs/2025-12-23T14-26-40-000Z.json",
  'Phone 2: the reading of its log ended (is the cable out?). It is tried again; until it says "read again", no line of the app is recorded.',
  "Phone 2: its log is read again.",
  "Phone 1: no line of the app has come 20 s after it was opened. Tap Start on it; if you have, press Ctrl-C and start again.",
  "Phone 1: its port mappings are not looked at any more because of a fault in the program.",
  "That run was recording, so an `adb logcat` that reads a phone's log may still run. It only reads; unplugging that phone ends it.",
];
const changed = said.filter((line) => sanitizeText(line, serials) !== line);
console.log(changed.length ? changed.map((line) => sanitizeText(line, serials)).join("\n") : `all ${said.length} sentences stay whole`);

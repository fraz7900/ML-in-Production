// Makes the P7c probes: round 1's layer and ask probes with this folder's imports, and p7c.cases.ts put after the first.
// Speech is now an announcement on both platforms, so "heard" is what was announced, on Android too.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const old = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/s7-p7-opus-r1";
const APP = "../../../projects/yaarian/apps/mobile";
const adapt = (text) => text.replaceAll('"../src/', `"${APP}/src/`).replaceAll('"../test-support/', `"${APP}/test-support/`);
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not once: ${from}`);
  return text.replace(from, () => to);
};
let layer = adapt(readFileSync(join(old, "layer.test.ts"), "utf8"));
layer = swap(layer, '(platform === "ios" ? said : live(reachable(t.tree())))', "(void t, said)");
layer = swap(layer, 'live: ["Sending your request…"] });', 'live: [] });\n  expect(said).toEqual(["Sending your request…"]);');
layer = swap(layer, 'mockImplementation((text) => void said.push(text));\n', 'mockImplementation((text) => void said.push(text));\n  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(text));\n');
const MIC = 'jest.mock("${APP}/src/practice/microphone", () => ({ createMicrophone: () => () => Promise.resolve(true) }));\n'.replace("${APP}", APP);
const withMic = (text) => swap(text, 'jest.mock("expo-secure-store", () => ({}));\n', 'jest.mock("expo-secure-store", () => ({}));\n' + MIC);
layer = withMic(layer);
writeFileSync(join(here, "probes/p7c-layer.probe.test.ts"), layer + readFileSync(join(here, "p7c.cases.ts"), "utf8") + readFileSync(join(here, "p7c-ring.cases.ts"), "utf8"));
writeFileSync(join(here, "probes/p7c-ask.probe.test.ts"), withMic(adapt(readFileSync(join(old, "ask.test.ts"), "utf8"))));
writeFileSync(join(here, "probes/mini.ts"), readFileSync(join(old, "mini.ts"), "utf8"));

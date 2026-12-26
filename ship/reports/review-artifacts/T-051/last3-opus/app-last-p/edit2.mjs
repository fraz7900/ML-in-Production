// Corrects my own fault list and lets the loader reach a test file. Only files of this scratch folder.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const change = (file, pairs) => {
  let text = readFileSync(join(here, file), "utf8");
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${file}: ${text.split(from).length - 1} x ${from}`);
    text = text.split(from).join(to);
  }
  writeFileSync(join(here, file), text);
};
change("look-r1/faults-b7.js", [
  ['from: "return null;", to: "return null;" }', 'from: "if (askedBy !== me && askedBy !== friendship.friend) return null;", to: "" }'],
  ['{ file: REQUESTS, from: "inbox.data !== null", to: "true" }', '{ file: REQUESTS, from: "{inbox.data === null ? null : rows.incoming.length", to: "{rows.incoming.length" }'],
  ['  formGone: { file: SETUP, from: "        <Screen title={initial === undefined ?", to: "        <Screen key={String(askingLeave)} title={initial === undefined ?" },\n', '  formGone: { file: APP, from: "key={editSession.current}", to: "key={`${editSession.current} ${pendingTab !== null}`}" },\n'],
  ['  formRebuilt: { file: SETUP, from: "      <View\\n        style={askingLeave ? styles.hidden : styles.root}", to: "      {askingLeave ? null : <View />}\\n      <View\\n        style={styles.root}" },\n', '  formShown: { file: SETUP, from: "accessibilityElementsHidden={askingLeave}\\n        importantForAccessibility={askingLeave ? \\"no-hide-descendants\\" : \\"auto\\"}", to: "" },\n'],
  ['\\"PAIRS_FILE\\"', `${JSON.stringify(JSON.stringify(join(here, "pairs.json"))).slice(1, -1)}`],
]);
change("look-r1/faulty.js", [
  ["file.endsWith(one.file === \"App.tsx\" ? \"/apps/mobile/App.tsx\" : `/src/${one.file}`)", "file.endsWith(one.file === \"App.tsx\" ? \"/apps/mobile/App.tsx\" : one.file.startsWith(\"@test:\") ? `/__tests__/${one.file.slice(6)}` : `/src/${one.file}`)"],
]);
change("look-r1/faults.js", [["require(\"./faults-l4.js\"));", "require(\"./faults-l4.js\"), require(\"./faults-b7.js\"));"]]);

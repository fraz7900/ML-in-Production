/** Puts the two proposed rules into the scratch copy alt/ (never into the reviewed files). */
const fs = require("node:fs");
const path = require("node:path");

const file = path.join(__dirname, "alt/src/session/authController.ts");
const changes = [
  ['if (this.view.state.kind !== "signedIn") await this.signOut();', 'if (this.view.state.kind === "storageError") await this.signOut();'],
  [
    "  onForeground(): void {\n    void this.maybeRenew(false);",
    '  onForeground(): void {\n    if (this.view.state.kind === "storageError") return void this.load().catch(() => undefined);\n    void this.maybeRenew(false);',
  ],
];
let text = fs.readFileSync(file, "utf8");
for (const [from, to] of changes) {
  if (text.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  text = text.replace(from, () => to);
}
fs.writeFileSync(file, text);
console.log("done");

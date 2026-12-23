/** Applies small repairs for 641, 642 and 643 to the scratch copy fixed/. */
const fs = require("node:fs");
const path = require("node:path");

const COPY = path.join(__dirname, "fixed/src");
const edits = [
  // 641: leaving a chat or a profile is not reading; the box says it once more until Close, Try again or a success.
  ["screens/ChatScreen.tsx", '        outbox?.read("chat"); // leaving by one\'s own hand: what this screen said has been had\n', ""],
  ["screens/ProfileScreen.tsx", '        outbox?.read("profile"); // leaving by one\'s own hand: what this screen said has been had\n', ""],
  ["SignedInApp.tsx", '              if (item.key !== tab) outbox?.read("profile"); // another tab leaves an open profile by one\'s own hand\n', ""],
  // 642: a new report from the same screen about the same person takes the place of the older one said there.
  [
    "viewmodel/safetyOutbox.ts",
    "    this.said = this.said.filter((item) => item.gen !== undefined || keyOf(item.request) !== key);\n",
    `    const replaces = (item: Said) =>
      keyOf(item.request) === key ||
      (request.kind === "report" && item.request.kind === "report" && personOf(item.request) === personOf(request) && item.screen === request.report.context);
    this.said = this.said.filter((item) => item.gen !== undefined || !replaces(item));
`,
  ],
  // 643: nobody acts on a late success, so whoever shows the person, and the friends list, now should.
  ["viewmodel/safetyOutbox.ts", "const late = (request: SafetyRequest) => this.sent(request);", "const late = (request: SafetyRequest) => this.sent(request, true);"],
];

for (const [file, from, to] of edits) {
  const target = path.join(COPY, file);
  const original = fs.readFileSync(target, "utf8");
  if (original.split(from).length !== 2) throw new Error(`not found once in ${file}: ${from}`);
  fs.writeFileSync(target, original.replace(from, () => to));
  console.log(`changed ${file}`);
}

/** Copies the whole-app tests of rounds 1 to 3 here. Changed: import paths, and the words of finding 645. Nothing else. */
const fs = require("node:fs");
const path = require("node:path");

const FROM = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-033";
const files = [
  ["s3e-opus-r1", "t033-s3e-opus-r1-real.test.ts"],
  ["s3e-opus-r2", "t033-s3e-opus-r2-real.test.ts"],
  ["s3e-opus-r3", "t033-s3e-opus-r3-real.test.ts"],
];
for (const [folder, name] of files) {
  const text = fs.readFileSync(path.join(FROM, folder, name), "utf8");
  const changed = text
    .replaceAll('"../src/', '"@app/src/')
    .replaceAll('"../test-support/', '"@app/test-support/')
    .replaceAll('"This person may not be blocked. Please try again."', '"We don\'t know if this person is blocked. Please try again."')
    .replaceAll('"Sam may not be blocked. Try again."', '"We don\'t know if Sam is blocked. Try again."')
    .replaceAll("/may not be blocked/", "/may not be blocked|don't know if/")
    .replaceAll("/may not|can't reach/i", "/may not|don't know if|can't reach/i");
  fs.writeFileSync(path.join(__dirname, name), changed);
  for (const line of changed.split("\n")) if (/may not/.test(line)) console.log(`${name}: ${line.trim()}`);
}

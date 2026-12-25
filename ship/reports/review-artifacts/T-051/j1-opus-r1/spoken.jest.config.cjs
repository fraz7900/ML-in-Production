// The app's own unit test config with one word changed in DeleteScreen.tsx (F-T-052-191); own cache folder.
const path = require("node:path");
const { createRequire } = require("node:module");
const mobile = path.resolve(__dirname, "../../../projects/yaarian/apps/mobile");
const need = createRequire(path.join(mobile, "package.json"));
const own = need("./package.json").jest;
const preset = need("jest-expo/jest-preset");
module.exports = {
  ...own,
  rootDir: mobile,
  cacheDirectory: path.resolve(__dirname, "../cache/jest-spoken"),
  transform: Object.fromEntries(Object.entries({ ...preset.transform, ...own.transform }).map(([pattern, value]) =>
    [pattern, Array.isArray(value) ? [path.join(__dirname, "spoken-transform.cjs"), { real: value[0], options: value[1] }] : value])),
};

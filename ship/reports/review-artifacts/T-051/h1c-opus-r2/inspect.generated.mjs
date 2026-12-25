const testFile = /(\.(test|spec)\.[cm]?[jt]sx?$)|\/(__tests__|tests?)(\/|$)/;
const testHelper = /\/(test-[^/]*|[^/]*(harness|fixtures)[^/]*|lock-sites[^/]*|seed\.js)$|(?<!\.d)\.ts$/; // the built type declarations (.d.ts) are not source

// Paths are those below /app. Test files of other people's packages are counted, not refused.
export function inspect(paths) {
  const theirs = (path) => /\/node_modules\/(?!@yaarian\/)/.test(path);
  const refused = paths.filter((path) =>
    /\/(\.env[^/]*|[^/]*\.(env|pem|npmrc)|\.git)(\/|$)/.test(path)
    || /\/node_modules\/((tsx|typescript|vitest|esbuild|@esbuild)(\/|$)|\.bin\/tsx$)/.test(path)
    || (!theirs(path) && (testFile.test(path) || testHelper.test(path))));
  return { refused, theirTestFiles: paths.filter((path) => theirs(path) && testFile.test(path)) };
}


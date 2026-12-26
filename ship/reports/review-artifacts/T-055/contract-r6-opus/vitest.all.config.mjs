// All tests of the shared package, as they are, with the module cache on disk off and every cache in this folder.
export default {
  root: new URL("../../projects/yaarian/packages/shared/", import.meta.url).pathname,
  cacheDir: new URL("./cache/all/", import.meta.url).pathname,
  test: { fsModuleCache: false, experimental: { fsModuleCache: false }, include: ["src/**/*.test.ts"], reporters: ["default"] },
};

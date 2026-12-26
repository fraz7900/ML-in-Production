// All tests of packages/shared, without faults and without the module cache on disk.
export default {
  root: new URL("../../projects/yaarian/packages/shared/", import.meta.url).pathname,
  cacheDir: new URL("./cache/all/", import.meta.url).pathname,
  test: { fsModuleCache: false, experimental: { fsModuleCache: false }, include: ["src/**/*.test.ts"], reporters: ["dot"] },
};

export default {
  root: import.meta.dirname,
  cacheDir: `${import.meta.dirname}/cache/probe`,
  test: { globals: true, include: ["*.probe.test.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
  server: { fs: { strict: false } },
};

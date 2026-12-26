// The backend's own real-terminal tests, with my fault planted in the command they start.
const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const HERE = new URL(".", import.meta.url).pathname;
const name = process.env.FAULT;
const START = "node --import tsx src/staff/main.ts";
const plant = {
  name: "k3ro-child", enforce: "pre",
  transform(code, id) {
    if (!id.split("?")[0].endsWith(".test.ts") || !code.includes(START)) return undefined;
    return { code: code.replaceAll(START, `node --import tsx --import ${HERE}child-fault.mjs?fault=${name} src/staff/main.ts`)
      .replaceAll('"node --import tsx', '"node --import tsx'), map: null };
  },
};
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant],
  test: { maxWorkers: 1, fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false },
};

const on = process.env.SPOKEN_FAULT === "1";
const plant = (file, source) => {
  if (!on || !file.endsWith("/src/screens/DeleteScreen.tsx")) return source;
  if (source.split("  useSpoken(status);\n").length !== 2) throw new Error("does not fit");
  process.stderr.write("LOADED useSpoken(status, 0)\n");
  return source.replace("  useSpoken(status);\n", "  useSpoken(status, 0);\n");
};
module.exports = {
  createTransformer({ real, options }) {
    const loaded = require(real);
    const inner = (loaded.default ?? loaded).createTransformer(options);
    return {
      ...inner,
      getCacheKey: (source, file, rest) => `spoken${on}-${inner.getCacheKey(source, file, { ...rest, transformerConfig: options })}`,
      process: (source, file, rest) => inner.process(plant(file, source), file, { ...rest, transformerConfig: options }),
    };
  },
};

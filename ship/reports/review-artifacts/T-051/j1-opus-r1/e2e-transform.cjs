const { name, plant } = require("./e2e-faults.cjs");
module.exports = {
  createTransformer({ real, options }) {
    const loaded = require(real);
    const inner = (loaded.default ?? loaded).createTransformer(options);
    return {
      ...inner,
      canInstrument: inner.canInstrument,
      getCacheKey: (source, file, rest) => `${name}-${inner.getCacheKey(source, file, { ...rest, transformerConfig: options })}`,
      process: (source, file, rest) => inner.process(plant(file, source), file, { ...rest, transformerConfig: options }),
    };
  },
};

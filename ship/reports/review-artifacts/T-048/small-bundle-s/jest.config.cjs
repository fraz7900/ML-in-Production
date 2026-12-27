const path = require('node:path');
const preset = require('../../projects/yaarian/node_modules/jest-expo/jest-preset.js');
const transform = {};
for (const [regex, value] of Object.entries(preset.transform)) {
  const [inner, options] = Array.isArray(value) ? value : [value, {}];
  transform[regex] = inner.includes('babel-jest') ? [require.resolve('./wrap.cjs'), {inner, options}] : value;
}
module.exports = {...preset, rootDir:path.resolve(__dirname,'../../projects/yaarian/apps/mobile'), transform};


const path = require('path');
const root = path.resolve(__dirname,'../../projects/yaarian');
const preset = require(root+'/node_modules/jest-expo/jest-preset.js');
const transform = { ...preset.transform };
for (const [key, rule] of Object.entries(transform)) {
  if (Array.isArray(rule) && rule[0].includes('babel-jest')) transform[key] = [__dirname+'/inject.js', {rule}];
}
module.exports = {...preset, rootDir:root+'/apps/mobile', transform,cacheDirectory:__dirname+'/cache'};

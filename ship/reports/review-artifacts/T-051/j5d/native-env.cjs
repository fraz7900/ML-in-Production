// Stands in for a Node that hands a child the real environment, also after a test replaced process.env by a plain object.
const cp = require("node:child_process");
const real = process.env;
const { spawn } = cp;
cp.spawn = (cmd, args, options = {}) => spawn(cmd, args, options.env ? options : { ...options, env: { ...real } });
require("node:module").syncBuiltinESMExports();

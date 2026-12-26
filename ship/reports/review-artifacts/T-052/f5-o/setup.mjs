// Review only: copies the saved reproductions of the A7u reviews byte for byte. Their paths are mapped by jest.config.js.
import { cpSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051";
const filter = (src) => !/\/(cache|copies|node_modules)(\/|$)/.test(src) && !/\.(log|gz)$/.test(src) && !/before\.js$/.test(src);
cpSync(`${from}/a7u-s`, path.join(here, "oldS"), { recursive: true, filter });
cpSync(`${from}/a7u-o/q`, path.join(here, "oldO/q"), { recursive: true, filter });
cpSync(`${from}/a7u-o/opus`, path.join(here, "oldO/opus"), { recursive: true, filter });

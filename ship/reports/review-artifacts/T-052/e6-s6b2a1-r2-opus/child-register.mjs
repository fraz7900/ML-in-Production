import { register } from "node:module";
if (process.argv[1]?.endsWith("/src/safety/erase/main.ts")) register("./child-hooks.mjs", import.meta.url);

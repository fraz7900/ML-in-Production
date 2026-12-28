import { createRequire } from "node:module";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const pg = require("pg");
pg.Pool = class WiringTestPool extends pg.Pool {
  constructor(config) {
    if (config?.connectionString) {
      const url = new URL(config.connectionString);
      if (url.hostname === "127.0.0.1" && url.pathname === "/yaarian") {
        url.pathname = "/yaarian_t052s3_test";
        config = { ...config, connectionString: url.href };
      }
    }
    super(config);
  }
};

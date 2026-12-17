import type { Pool } from "pg";

import type { Config } from "./config.js";
import type { Delivery } from "./delivery.js";
import type { RateLimiter } from "./limits.js";

export interface Services {
  pool: Pool;
  config: Config;
  delivery: Delivery;
  rate: RateLimiter;
  deleteRoom: (callId: string) => Promise<void>;
}

import type { Pool } from "pg";

import type { Config } from "./config.js";
import type { Delivery } from "./delivery.js";
import type { Media } from "./rooms/media.js";
import type { RateLimiter } from "./limits.js";

export interface Services {
  pool: Pool;
  config: Config;
  delivery: Delivery;
  rate: RateLimiter;
  media: Media;
  warnRoomCleanup(): void;
}

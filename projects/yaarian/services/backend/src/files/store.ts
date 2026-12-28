// T-056: the file store. Nothing uses it yet: no route imports it, and the server's list of kinds is empty.
import type { Pool } from "pg";

import type { Kind } from "./kinds.js";

declare const TAKEN: unique symbol;
export interface Held { readonly [TAKEN]: true }

export function createFileStore(_deps: { pool: Pool; kinds?: readonly Kind[] }) {
  return {
    take(_kind: string, _file: { target: string; key: string; bytes: Buffer }): Held {
      throw new Error("not built");
    },
  };
}

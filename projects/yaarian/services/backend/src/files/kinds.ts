// T-056: what a kind of file is. A kind is handed in to the store. The server's own list is empty until the first
// feature brings one, so nothing can be saved.
import type { PoolClient } from "pg";

export interface Kind {
  readonly name: string;
  /** The largest file of this kind in bytes. MAX_FILE_BYTES holds whatever this says. */
  readonly maxBytes: number;
  /** New files a day. No limit is checked yet. */
  readonly perDay: number;
  /** Whether this kind may use the last 10 % of the store. No limit is checked yet. */
  readonly lastTenth: boolean;
  /** Who else than the owner a save concerns: their keys are taken. Asked again under the keys. It refuses
   * nothing: with no such target it names nobody, and `rule` refuses, after the sign-in. It names at most one
   * person besides the owner, as there is a pair key for two only: with more the store saves nothing.
   * A kind refuses without the `commit` mark; the store drops it. */
  parties(db: PoolClient, owner: string, target: string): Promise<readonly string[]>;
  /** Whether the owner may save for this target now, read anew under the keys. It refuses with an HttpError. */
  rule(db: PoolClient, owner: string, target: string): Promise<void>;
  /** The use of a new file, in the transaction that saves it. */
  use(db: PoolClient, owner: string, target: string, fileId: string): Promise<void>;
}

export const KINDS: readonly Kind[] = [];

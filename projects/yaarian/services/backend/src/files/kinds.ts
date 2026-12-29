// T-056: what a kind of file is. A kind is handed in to the store. The server's own list is empty until the first
// feature brings one, so nothing can be saved.
import type { PoolClient } from "pg";

export interface Kind {
  readonly name: string;
  /** The largest file of this kind in bytes. MAX_FILE_BYTES holds whatever this says. */
  readonly maxBytes: number;
  /** New files a day of this kind, for the account or all of its line. */
  readonly perDay: number;
  /** Whether this kind may use the last 10 % of the store. */
  readonly lastTenth: boolean;
  /** The content types that a phone may send, as `type/subtype`. A kind without one cannot be taken in. */
  readonly types?: readonly string[];
  /** Who else than the owner a save concerns: their keys are taken. Asked again under the keys. A refusal
   * (HttpError) of the first call does not answer: no other key is taken, and the sign-in is read before the
   * second call, or `rule`, refuses. It names at most one person besides the owner, as there is a pair key for two
   * only: with more the store saves nothing. A kind refuses without the `commit` mark; the store drops it. */
  parties(db: PoolClient, owner: string, target: string): Promise<readonly string[]>;
  /** Whether the owner may save for this target now, read anew under the keys. It refuses with an HttpError. */
  rule(db: PoolClient, owner: string, target: string): Promise<void>;
  /** The use of a new file, in the transaction that saves it. */
  use(db: PoolClient, owner: string, target: string, fileId: string): Promise<void>;
}

/** A kind as the server has it: with what giving its files out needs. */
export interface ServedKind extends Kind {
  /** The type a file of this kind is given out as. */
  readonly type: string;
  /** Who may read a file, as SQL that is given the names of its viewer and of its row in `files`. It is asked in the
   * statement that reads, and holds nothing a person sent. It must itself refuse a file whose owner is suspended or
   * closed: that statement looks at the viewer alone. */
  read(viewer: string, file: string): string;
}

export const KINDS: readonly ServedKind[] = [];

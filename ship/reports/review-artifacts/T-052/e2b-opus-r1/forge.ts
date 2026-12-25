// Which ways round the proof does the compiler refuse? Every line that is NOT reported by tsc compiles.
import type { PoolClient } from "pg";
import { closeAccount, type Closing, type ClosingTransaction } from "../../projects/yaarian/services/backend/src/auth/close-account.js";
import { lockAccountForStatus, type AccountKey } from "../../projects/yaarian/services/backend/src/db.js";
import type { AccountKey as Renamed } from "../../projects/yaarian/services/backend/src/db.js";

declare const tx: ClosingTransaction;
declare const c: Closing;
declare const db: PoolClient;
declare const key: AccountKey;
declare const made: unknown;
declare const row: { rows: any[] };

export const f01_id = () => closeAccount(tx, "acct_x", c);
export const f02_literal = () => closeAccount(tx, { accountId: "acct_x", db }, c);
export const f03_forgotten_undefined = async () => closeAccount(tx, await lockAccountForStatus(db, "x"), c);
export const f04_forgotten_await = () => closeAccount(tx, lockAccountForStatus(db, "x"), c);
export const f05_spread = () => closeAccount(tx, { ...key }, c);
export const f06_unknown = () => closeAccount(tx, made, c);
export const f07_angle_cast = () => closeAccount(tx, <AccountKey>{ accountId: "x", db }, c);
export const f08_angle_cast_unknown = () => closeAccount(tx, <AccountKey>made, c);
export const f09_as_cast_line_break = () => closeAccount(tx, made as
  AccountKey, c);
export const f10_as_renamed = () => closeAccount(tx, made as Renamed, c);
export const f11_as_parameter = () => closeAccount(tx, made as Parameters<typeof closeAccount>[1], c);
export const f12_as_never = () => closeAccount(tx, made as never, c);
export const f13_any_row = () => closeAccount(tx, row.rows[0], c);
export const f14_json = () => closeAccount(tx, JSON.parse("{}"), c);
export const f15_create = () => closeAccount(tx, Object.create(key), c);
export const f16_clone = () => closeAccount(tx, structuredClone(key), c);
export const f17_assign = () => closeAccount(tx, Object.assign(key, { accountId: "y" }), c);
export const f18_as_parenthesis = () => closeAccount(tx, made as (AccountKey), c);
export const f19_as_literal_type = () => closeAccount(tx, (made as { key: AccountKey }).key, c);
export const f20_predicate = () => { const is = (_: unknown): _ is AccountKey => true; const v = made; return is(v) ? closeAccount(tx, v, c) : undefined; };
export const f21_bang = async () => closeAccount(tx, (await lockAccountForStatus(db, "x"))!, c);
export const f22_no_only_if = () => closeAccount(tx, key, { ...c, onlyIf: undefined });
export const f23_only_if_null = () => closeAccount(tx, key, { ...c, onlyIf: { activeWithProfileSet: null } });

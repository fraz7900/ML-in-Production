// T-029 S0a: static lock-site scan (docs/lock-coupling-design.md section 1 inventory, section 3 "Membership fence
// first", and the P-static rule). Test-only. `scanSource` lists explicit row locks, advisory locks, the old account-lock
// helpers and the UPDATEs that take an implicit FOR NO KEY UPDATE on a row two friends share. `s0Violations` checks the
// S0 rules; S0a only reports them, S0b enforces them. Textual: callees are followed by name, across files.
export type LockKind = "row-lock" | "advisory-session" | "advisory-xact" | "helper-call" | "implicit-update";

export interface LockSite { file: string; line: number; kind: LockKind; text: string }
export interface RuleViolation { rule: string; file: string; line: number; text: string; note?: string }
interface Segment { file: string; name: string; line: number; text: string }

const OLD_HELPERS = ["lockAccounts", "lockFriendship", "lockActiveFriendship", "activeFriendship", "lockCall"];
const PATTERNS: Array<[LockKind, RegExp]> = [
  ["row-lock", /\bFOR (?:NO KEY UPDATE|UPDATE|KEY SHARE|SHARE)\b/],
  ["advisory-session", /\bpg_(?:try_)?advisory_(?:lock|unlock)(?:_all|_shared)?\s*\(/i],
  ["advisory-xact", /\bpg_(?:try_)?advisory_xact_lock(?:_shared)?\s*\(/],
  ["helper-call", new RegExp(`\\b(?:${[...OLD_HELPERS, "lockErasePair"].join("|")})\\s*\\(`)],
  ["implicit-update", /\bUPDATE (?:friendships|accounts)\b/],
];
// Request create, request respond and block (the membership transitions of design section 3).
const MEMBERSHIP = ["POST /V1/FRIEND-REQUESTS", "POST /V1/FRIEND-REQUESTS/:ID/ACTIONS", "POST /V1/BLOCKS", "removeFriendship"];
const ACCOUNT_FU = /\bFROM accounts\b[^`;]*FOR (?:NO KEY )?UPDATE/;
// Every helper that locks account rows, in any mode, and the statements that lock them without a FOR clause (S0-9, S5c-1, S5d-2).
const DELETED_ACCOUNT_HELPERS = ["lockAccounts", "lockFriendship", "lockActiveFriendship", "activeFriendship", "shareAccountRows"];
const ACCOUNT_LOCKERS = [...DELETED_ACCOUNT_HELPERS, "lockMembership"];
const ACCOUNT_GLOBAL_WRITE = /(?:^|[\s)])DELETE\s+FROM\s+(?:ONLY\s+)?(?:\w+\.)?accounts\b|^LOCK\s+(?:TABLE\s+)?(?:ONLY\s+)?[^;]*\baccounts\b|(?:^|[\s)])INSERT\s+INTO\s+(?:\w+\.)?accounts\b.*\bON\s+CONFLICT\b.*\bDO\s+UPDATE\b/i;
const ACCOUNT_WRITE = new RegExp(`(?:^|[\\s()])UPDATE\\s+(?:ONLY\\s+)?(?:\\w+\\.)?accounts\\b|${ACCOUNT_GLOBAL_WRITE.source}`, "i");
// The reviewed functions that may take an account row FOR NO KEY UPDATE (the own-row class, design section 3
// "Own settings"): the own-settings handler. Anything else needs a new, reviewed entry here (D-203 item 3).
const OWN_ROW_FUNCTIONS = ["PUT /V1/ME/CALL-SETTINGS"];
const OWN_ROW_STATEMENT = /^SELECT \w+ FROM accounts WHERE id = \$1 FOR NO KEY UPDATE$/i;
const CLAUSE_END = /^(?:WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|FETCH|FOR|UNION|INTERSECT|EXCEPT|RETURNING|WINDOW)$/i;
const JOIN_START = /^(?:JOIN|LEFT|RIGHT|FULL|INNER|CROSS|NATURAL)$/i;
const JOIN_MODIFIER = /^(?:LEFT|RIGHT|FULL|INNER|CROSS|NATURAL|OUTER|JOIN)$/i;
const NON_ALIAS = /^(?:ON|USING|AS|WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|FETCH|FOR|UNION|INTERSECT|EXCEPT|RETURNING|WINDOW|JOIN|LEFT|RIGHT|FULL|INNER|CROSS|NATURAL|OUTER)$/i;
const LOCK_CLAUSE = /\bFOR (NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)\b(?: OF ((?:\w+\.)?\w+(?: *, *(?:\w+\.)?\w+)*))?/gi;
const bareTable = (token: string) => token.split(".").pop()!.toLowerCase();
const SCHEMA_QUALIFIER = /\b(?:\w+\.)+(?=\w)/g;
// F-T-029-2642: one table of a FROM or JOIN list, `[ONLY] name [[AS] alias]`; a keyword is never read as the alias, or the
// JOIN after an unaliased table would be swallowed. A list continues over commas.
const TABLE_ITEM = String.raw`(?:ONLY\s+)?\w+(?:\s+(?:AS\s+)?(?!(?:ON|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|FULL|CROSS|NATURAL|FOR|ORDER|GROUP|LIMIT|USING|SET|RETURNING|UNION|HAVING|WINDOW)\b)\w+)?`;
const TABLE_LIST = new RegExp(String.raw`\b(?:FROM|JOIN)\s+(${TABLE_ITEM}(?:\s*,\s*${TABLE_ITEM})*)`, "gi");
const TABLE_NAMES = /^(?:ONLY\s+)?(\w+)(?:\s+(?:AS\s+)?(\w+))?$/i;
// F-T-029-2641: the ways a function gets a second name (an import or export `f as g`, or `const g = f`).
const ALIAS = /\b(\w+)\s+as\s+(\w+)\b|\bconst (\w+) = (?:\w+\.)?(\w+);/g;
const A_SHARED = /pg_advisory_xact_lock_shared\s*\(\s*0\s*,/;
// The pair key P in each mode: the key function must hold both (shared for pair paths, exclusive for membership).
const P_SHARED = /pg_advisory_xact_lock_shared\s*\(\s*\$1/;
const P_EXCLUSIVE = /pg_advisory_xact_lock\s*\(\s*\$1/;
// The call key C: a negated second int, so it shares no key space with A or P (S0-6).
const CALL_KEY = "lockCallKey";
const CALL_KEY_CALL = /\blockCallKey\s*\(/;
const NEGATED_PAIR = /pg_advisory_xact_lock(?:_shared)?\s*\(\s*\$1(?:::int)?\s*,\s*-\s*\$2/;
const NEGATED_PAIR_ALL = new RegExp(NEGATED_PAIR.source, "g");
const ADVISORY_CALL = /pg_advisory_xact_lock(?:_shared)?\s*\(/g;
// The notice key R (S0-7): a negated FIRST int, exclusive only, so it shares no key space with A, P or C.
const NOTICE_KEY = "lockNoticeKey";
const NOTICE_KEY_CALL = /\blockNoticeKey\s*\(/;
const NEGATED_FIRST = /pg_advisory_xact_lock(?:_shared)?\s*\(\s*-\s*\$\d/;
const NEGATED_FIRST_ALL = new RegExp(NEGATED_FIRST.source, "g");
// The talk key T (S0-13, T-041 S6): a 0 second int, exclusive only, so it shares no key space with A, P, C or R.
const TALK_KEY = "lockTalkKeys";
// Any key written ($n, 0) or (lock_seq, 0), in either mode.
const ZERO_SECOND =
  /pg_(?:try_)?advisory_xact_lock(?:_shared)?\s*\(\s*(?:\$\d+|(?:\w+\.)?lock_seq)(?:::\w+)?\s*,\s*0(?:::\w+)?\s*\)/;
const ZERO_SECOND_EXCLUSIVE = /pg_advisory_xact_lock\s*\(\s*\$\d+(?:::\w+)?\s*,\s*0(?:::\w+)?\s*\)/g;
// The two people, named by two different expressions, and the people of a pair-key call: `[x, y]` or a name of two.
const PERSON = String.raw`[\w.]+(?:\[\d\])?!?`;
const TALK_CALL_ARGS = new RegExp(String.raw`^\s*\(\s*\w+\s*,\s*(${PERSON})\s*,\s*(${PERSON})\s*,?\s*\)`);
const PAIR_PEOPLE = new RegExp(String.raw`^\s*\(\s*\w+\s*,\s*(?:\[\s*(${PERSON})\s*,\s*(${PERSON})\s*,?\s*\]|([\w.]+))\s*,`);
// Keys that come before the talk keys in the order (F-T-041-1881), beside the pair keys, which lockMembership and lockCall
// reach; the call key has its own rule.
const EARLIER_KEYS = ["lockAccountForStatus", NOTICE_KEY];
// A statement that locks a row or a table, or writes one.
const ROW_TOUCH =
  /\b(?:FOR (?:NO KEY UPDATE|UPDATE|KEY SHARE|SHARE)|LOCK TABLE|MERGE INTO|INSERT INTO|DELETE FROM|UPDATE (?:ONLY )?[\w.]+(?: (?:AS )?\w+)? SET)\b/i;
// T-053 K1: a string that reads as a statement, and all the statements staff/store.ts may run (F-T-053-214).
const SQL_STATEMENT = /^(?:SELECT|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|ALTER|DROP|CREATE|LOCK|WITH|COPY|SET|DO|CALL|GRANT|REVOKE)\b/i;
const STAFF_STORE_SQL = /^(?:SELECT [^()]* FROM reports WHERE id = \$1 FOR NO KEY UPDATE|UPDATE reports SET (?:(?!\b(?:SELECT|FROM)\b).)* WHERE id = \$1|INSERT INTO staff_log \([\w, ]+\) VALUES \([$\d, ]+\))$/i;
// LOCK with `reports` anywhere in its list of tables.
const LOCKS_REPORTS = /\bLOCK\s+(?:TABLE\s+)?(?:ONLY\s+)?(?:[\w.]+\s*\*?\s*,\s*(?:ONLY\s+)?)*(?:\w+\.)?reports\b/i;
// F-T-041-1882: a string constant of a file, and a name handed to query() or one() as the statement.
const SQL_CONSTANT = /\bconst (\w+) = (["'`])((?:\\[\s\S]|(?!\2)[\s\S])*)\2/g;
const MODULE_CONSTANT = /^(?:export )?const \w+ = (["'`])(?:\\[\s\S]|(?!\1)[\s\S])*\1;?/gm;
const PASSED_SQL = /\b(?:query|one)\b[^();]*\(\s*(?:\w+\s*,\s*)?([A-Za-z_]\w*)\s*[,)]/g;
// T-048 S3a: a 0 as SQL may write it in these keys, with or without a cast.
const ZERO = String.raw`\s*0(?:\s*::\s*\w+)?\s*`;
// Every exclusive transaction key whose first int is written as 0; the capture is the second int. With 0 it is the
// replacement key, otherwise an account key A(x), which is exclusive only for a change of the account's status.
const EXCLUSIVE_ZERO = new RegExp(String.raw`pg_(?:try_)?advisory_xact_lock\s*\(${ZERO},\s*([^),:]+)`, "gi");
// The replacement key in the shared mode, which conflicts with it all the same (F-T-048-141).
const SHARED_REPLACEMENT = new RegExp(String.raw`pg_(?:try_)?advisory_xact_lock_shared\s*\(${ZERO},${ZERO}\)`, "i");
// Every other exclusive transaction key with two ints (F-T-048-124, 166): a first int not written as 0, then a comma.
// Such a key may still be (0, x), so it belongs to one of the helpers of db.ts below.
// Unseen (F-T-048-203): a first int with brackets three deep, such as f(g(h(1))), or deeper; a quoted function name; a
// name or statement put together from several pieces; a comment between the name and its bracket; a lock taken by a
// function or migration in SQL; in the shared mode a 0 passed as a value or written some other way, such as (0); and a
// session lock on the line of a function declaration, which S0-5 passes over.
const EXCLUSIVE_TWO_INTS = new RegExp(
  String.raw`pg_(?:try_)?advisory_xact_lock\s*\((?!${ZERO},)(?:[^(),]|\((?:[^()]|\([^()]*\))*\))*,`, "gi");
// A transaction key inside a `pool.query(...)` statement, which may span lines (a statement ends at its `;`).
const POOL_KEY = /\bpool\s*\.\s*query\b[^;]*?pg_(?:try_)?advisory_xact_lock/g;
const BOUNDARY = /^(?:export )?(?:async )?function (\w+)|^(?:export )?const (\w+) = (?:async )?\(|^\s+app\.(get|post|put)\("([^"]+)"/;

export function scanSource(file: string, source: string): LockSite[] {
  return source.split("\n").flatMap((text, index) => {
    if (/^\s*(?:\/\/|\*)/.test(text) || /\bfunction \w+\(/.test(text)) return [];
    return PATTERNS.filter(([, pattern]) => pattern.test(text))
      .map(([kind]) => ({ file, line: index + 1, kind, text: text.trim().slice(0, 100) }));
  });
}

// Top-level functions and route handlers, each running to the next one.
function segments(file: string, source: string): Segment[] {
  const lines = source.split("\n");
  const starts = lines.flatMap((text, index) => {
    const match = BOUNDARY.exec(text);
    return match ? [{ index, name: match[1] ?? match[2] ?? `${match[3]!.toUpperCase()} ${match[4]!.toUpperCase()}` }] : [];
  });
  return starts.map((start, k) => ({ file, name: start.name, line: start.index + 1,
    text: lines.slice(start.index, starts[k + 1]?.index ?? lines.length).join("\n") }));
}

// D-166, refined by F-T-029-461 and 462: what the membership transaction itself runs. Comments are removed first, so a
// comment never hides or starts a call. Of a deliver( or deliver.required( call only the function-literal arguments are
// dropped: they are dispatched after COMMIT, in their own transactions (change() in delivery.ts). Every other argument
// (a recipient list) is evaluated inside the transaction and stays. Brackets are counted textually, like the rest.
function inTransaction(text: string): string {
  return keepEvaluated(stripComments(text));
}

const DELIVER_CALL = /\bdeliver(?:\.required)?\s*\(/;
const QUOTES = "\"'`";

// Index just past the string literal that starts at `start`.
function stringEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && text[index] !== text[start]) index += text[index] === "\\" ? 2 : 1;
  return index + 1;
}

// stripComments, sqlStatements and writtenNames are pure functions of their input. One scan, and one planted change after
// another, reads the same texts again and again, so each result is remembered by its text. No caller changes a result (the
// arrays are read-only). The memory ends with its test file; the largest file keeps about 10 million characters of texts,
// some 25 MiB of heap, so it has no cap.
function remembered<T>(read: (text: string) => T): (text: string) => T {
  const results = new Map<string, T>();
  return (text) => {
    let result = results.get(text);
    if (result === undefined) results.set(text, result = read(text));
    return result;
  };
}

const stripComments = remembered(withoutComments);
const writtenNames = remembered((text): readonly string[] => [...text.matchAll(/\b(\w+)\s*\(/g)].map((m) => m[1]!));

function withoutComments(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (QUOTES.includes(char)) {
      const end = stringEnd(text, index);
      out += text.slice(index, end);
      index = end;
    } else if (text.startsWith("//", index)) {
      const end = text.indexOf("\n", index);
      index = end < 0 ? text.length : end;
    } else if (text.startsWith("/*", index)) {
      const end = text.indexOf("*/", index + 2);
      index = end < 0 ? text.length : end + 2;
      out += " ";
    } else {
      out += char;
      index++;
    }
  }
  return out;
}

// The top-level commas of `text` and the index where its bracket depth first drops below zero (its closing bracket).
function topLevel(text: string): { commas: number[]; close: number } {
  const commas: number[] = [];
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (QUOTES.includes(char)) index = stringEnd(text, index) - 1;
    else if ("([{".includes(char)) depth++;
    else if (")]}".includes(char) && --depth < 0) return { commas, close: index };
    else if (char === "," && depth === 0) commas.push(index);
  }
  return { commas, close: text.length };
}

function isFunctionLiteral(argument: string): boolean {
  const code = argument.trim().replace(/^async\b\s*/, "");
  if (/^function\b|^\w+\s*=>/.test(code)) return true;
  if (!code.startsWith("(")) return false;
  return /^\s*(?::[^=]*)?=>/.test(code.slice(topLevel(code.slice(1)).close + 2));
}

function keepEvaluated(code: string): string {
  const found = DELIVER_CALL.exec(code);
  if (!found) return code;
  const argsStart = found.index + found[0].length;
  const { commas, close } = topLevel(code.slice(argsStart));
  const bounds = [-1, ...commas, close];
  const kept = bounds.slice(1).map((end, k) => code.slice(argsStart + bounds[k]! + 1, argsStart + end))
    .filter((argument) => !isFunctionLiteral(argument));
  return `${code.slice(0, found.index)}${kept.map(keepEvaluated).join("\n")}\n${keepEvaluated(code.slice(argsStart + close + 1))}`;
}


interface SqlLock { mode: "UPDATE" | "NO KEY UPDATE" | "KEY SHARE" | "SHARE"; tables: string[]; statement: string; start: number; end: number }

// Every SQL string literal of `code` (comments already stripped), normalized as D-203 item 3 requires: identifier quotes stripped
// and all whitespace collapsed, so `FOR\n UPDATE`, `"id"` and `"calls"` read as `FOR UPDATE`, `id` and `calls`. Each ';'-separated
// statement of a literal is one statement; `start` and `end` are the literal's offsets in `code`. `prepare` sees each literal
// while it still has its line breaks.
type Statement = Readonly<{ text: string; start: number; end: number }>;
type Prepare = (sql: string) => string;
const asWritten: Prepare = (sql) => sql;
// One memory for each of the few fixed `prepare` functions: a function made anew at each call would remember nothing.
const statementReaders = new Map<Prepare, (code: string) => readonly Statement[]>();
function sqlStatements(code: string, prepare = asWritten): readonly Statement[] {
  let read = statementReaders.get(prepare);
  if (!read) statementReaders.set(prepare, read = remembered((text) => readStatements(text, prepare)));
  return read(code);
}

function readStatements(code: string, prepare: Prepare): readonly Statement[] {
  const out: Statement[] = [];
  for (let index = 0; index < code.length; index++) {
    if (!QUOTES.includes(code[index]!)) continue;
    const end = stringEnd(code, index);
    const normalized = prepare(code.slice(index + 1, end - 1)).replace(/\\"/g, "").replace(/"/g, "").replace(/\s+/g, " ").trim();
    for (const text of normalized.split(";")) out.push({ text: text.trim(), start: index, end });
    index = end - 1;
  }
  return out;
}

// F-T-041-621: SQL comments are removed while the lines are still apart (a line break may be written as `\n`), so `--` ends at
// its line. One pattern for both kinds: whichever starts first wins. A `--` or `/*` inside an SQL string value counts too.
// F-T-041-661: the literal is read as written in the source, so a continued line is joined and `\t` is white space first.
// F-T-041-1602, 1623: a line is continued only after an odd number of backslashes.
const stripSqlComments = (sql: string) => sql.replace(/(?<!\\)((?:\\\\)*)\\\r?\n/g, "$1").replace(/\\t/g, " ")
  // F-T-041-1722: `\\n` in the source is a backslash and a letter in the SQL, no line break.
  .replace(/(?<!\\)((?:\\\\)*)\\[nr]/g, "$1\n").replace(/\/\*[\s\S]*?\*\/|--[^\n]*/g, " ");
const unescaped = (sql: string) => sql.replace(/\\\r?\n/g, "").replace(/\\[nrtfv]/g, " ");
const unescapedCode = (sql: string) => unescaped(stripSqlComments(sql));

// F-T-041-1621, 1622: the text on which S0-12b counts brackets, as long as `sql`. Dollar-quoted text is blanked (`$${` is a
// numbered parameter, not the start of it) and an escaped quote loses its backslash. Nothing is removed from what is judged.
// An ordinary quoted value is stepped over, so that two `'$$'` do not pair up (F-T-041-1521).
const forBrackets = (sql: string) => sql
  .replace(/('(?:[^']|'')*')|\$([A-Za-z_]\w*)?\$(?!\{)[\s\S]*?\$\2\$/g,
    (quoted: string, value?: string) => value ?? " ".repeat(quoted.length))
  .replace(/\\(?=['`])/g, " ");

// F-T-029-2721: what S5d-2 refuses on a literal that names accounts, without reading any table. LOCK BOTH is never SQL.
const LOCK_WORDS = /(?:\b|\d)FOR\b.*\b(?:UPDATE|SHARE)\b|\bLOCK\b(?!\s+BOTH\b)/i;

// A name may stand for several tables (an alias reused in a subquery, F-T-029-2661 and 2682): all of them are kept.
type Aliases = Map<string, string[]>;
function addAlias(aliases: Aliases, name: string, table: string): void {
  aliases.set(name, [...(aliases.get(name) ?? []), table]);
}

// Collects every table (and its alias, if any) from FROM/JOIN/comma-join clauses in one normalized statement (handles unaliased
// JOINs for F-T-029-2465, comma joins for F-T-029-2521, schema-qualified names and ONLY). Skips commas inside ON/USING conditions.
// Its comma joins count only at depth 0, so listAliases reads the comma lists of subqueries and CTEs.
function tokenAliases(statement: string, aliases: Aliases): void {
  const tokens = statement.match(/[(),]|[^\s(),]+/g) ?? [];
  let inFrom = false;
  let expectTable = false;
  let inCondition = false;
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token === "(") { depth++; expectTable = false; continue; }
    if (token === ")") { depth = Math.max(0, depth - 1); continue; }
    if (/^FROM$/i.test(token)) { inFrom = true; expectTable = true; inCondition = false; continue; }
    if (!inFrom) continue;
    if (CLAUSE_END.test(token)) { inFrom = false; expectTable = false; inCondition = false; continue; }
    if (JOIN_START.test(token)) {
      while (i + 1 < tokens.length && JOIN_MODIFIER.test(tokens[i + 1]!)) i++;
      expectTable = true;
      inCondition = false;
      continue;
    }
    if (/^(?:ON|USING)$/i.test(token)) { inCondition = true; expectTable = false; continue; }
    if (token === "," && depth === 0 && !inCondition) { expectTable = true; continue; }
    if (!expectTable || /^ONLY$/i.test(token)) continue;
    const table = bareTable(token);
    if (!/^\w+$/.test(table)) { expectTable = false; continue; }
    addAlias(aliases, table, table);
    let next = tokens[i + 1];
    if (next && /^AS$/i.test(next)) { i++; next = tokens[i + 1]; }
    if (next && /^\w+$/.test(next) && !NON_ALIAS.test(next)) {
      addAlias(aliases, next.toLowerCase(), table);
      i++;
    }
    expectTable = false;
  }
}

// The same pairs from every FROM and JOIN comma list at any bracket depth. Schema qualifiers are dropped from its input only, so
// `public.calls` is never read as a table `public`.
function listAliases(statement: string, aliases: Aliases): void {
  const unqualified = statement.replace(SCHEMA_QUALIFIER, "");
  for (const item of [...unqualified.matchAll(TABLE_LIST)].flatMap((found) => found[1]!.split(","))) {
    const [, name, alias] = TABLE_NAMES.exec(item.trim())!;
    const table = name!.toLowerCase();
    for (const key of alias ? [table, alias.toLowerCase()] : [table]) addAlias(aliases, key, table);
  }
}

// The row locks of one normalized statement: each FOR <mode> [OF x, y] clause with the tables it locks. Without OF a clause locks
// every table of the statement's FROM and JOIN lists (aliases resolve to their table); with OF only the named ones. The tables
// are the union of both readers above: each sees forms the other misses.
function rowLocks(statement: string, start: number, end: number): SqlLock[] {
  const aliases: Aliases = new Map();
  tokenAliases(statement, aliases);
  listAliases(statement, aliases);
  return [...statement.matchAll(LOCK_CLAUSE)].map((found) => {
    const named = found[2]?.split(",").map((name) => bareTable(name.trim()));
    const tables = [...new Set(named ? named.flatMap((name) => aliases.get(name) ?? [name]) : [...aliases.values()].flat())];
    return { mode: found[1]!.toUpperCase() as SqlLock["mode"], tables, statement, start, end };
  });
}

function segmentLocks(segment: Segment): { code: string; locks: SqlLock[] } {
  const code = stripComments(segment.text);
  return { code, locks: sqlStatements(code).flatMap(({ text, start, end }) => rowLocks(text, start, end)) };
}

// Whether `code` (comments stripped) takes an account row lock of any mode: a FOR clause on accounts, an UPDATE or a table LOCK.
function locksAccountRows(code: string): boolean {
  return sqlStatements(code).some(({ text, start, end }) =>
    ACCOUNT_WRITE.test(text) || rowLocks(text, start, end).some((lock) => lock.tables.includes("accounts")));
}

// T-052 E2b (F-T-052-61, 82): the proof of an account key comes from db.ts alone. The ordinary ways to write a cast to it, or
// to give it another name, are refused in any file given here, tests included; a comment line may name them. This is the
// second line only: what gets past it (`as never`, a type built from another) keyHolds refuses when the server runs.
const KEY_CAST = new RegExp([
  String.raw`\bas\s+(?:import\([^)]*\)\s*\.\s*)?AccountKey\b`, // as, also across a line break
  String.raw`(?<![\w\]])<\s*AccountKey\s*>`, // the angle form; a name before the bracket makes it a generic
  String.raw`\bAccountKey\s+as\s+\w`, // a renamed import or export
  String.raw`\btype\s+\w+\s*=\s*AccountKey\s*(?:;|$)`, // another name for it
].join("|"), "gm");
export function keyCastViolations(sources: ReadonlyMap<string, string>): RuleViolation[] {
  return [...sources].flatMap(([file, source]) => {
    if (file === "db.ts") return [];
    const code = source.replace(/^[ \t]*(?:\/\/|\*).*$/gm, "");
    return [...code.matchAll(KEY_CAST)].map((found) => ({ rule: "T-052 a cast to AccountKey outside db.ts", file,
      line: code.slice(0, found.index).split("\n").length, text: found[0].replace(/\s+/g, " ") }));
  });
}

export function s0Violations(sources: ReadonlyMap<string, string>): RuleViolation[] {
  const all = [...sources].flatMap(([file, source]) => segments(file, source));
  const byName = new Map(all.map((segment) => [segment.name, segment]));
  const aliasesOf = (names: readonly string[]) => [...sources.values()]
    .flatMap((source) => [...source.matchAll(/\b(\w+) as (\w+)\b|\bconst (\w+) = (\w+);/g)]
      .flatMap((m) => (names.includes(m[1] ?? m[4] ?? "") ? [m[2] ?? m[3]!] : [])));
  const forbidden = new Set([...OLD_HELPERS, ...aliasesOf(OLD_HELPERS)]);
  // F-T-029-2641: every name a call site may stand for, alias chains included, across files like the rest of the walk. The
  // written name is kept, so resolving only adds matches.
  const targets = new Map<string, string[]>();
  for (const m of [...sources.values()].flatMap((source) => [...stripComments(source).matchAll(ALIAS)])) {
    const alias = (m[2] ?? m[3])!;
    targets.set(alias, [...(targets.get(alias) ?? []), (m[1] ?? m[4])!]);
  }
  const meanings = (name: string): string[] => {
    const found = new Set([name]);
    for (const known of found) for (const target of targets.get(known) ?? []) found.add(target);
    return [...found];
  };
  // F-T-029-2662 and 2681: which names a rule reads. A rule that FORBIDS a lock follows aliases (calledNames): S0-2's account
  // locks, S0-7's notice job, S0-9's account locks and read or terminal paths, S0-10's account locks, S0-11's other keys and
  // helpers, S5b-1, S5c-1, S5d-1 and the backend-wide S5d-2. A rule that REQUIRES a key reads only the written names
  // (writtenNames, or a match on the text), so an alias in another file cannot satisfy it: S0-1's shared keys and its own-row
  // exemption (isOwnRow), S0-2's exclusive pair key, S0-6's pair keys, S0-9's lockCall, S0-10's prelock and probe, S0-11's key
  // call (and its no-read-before-the-key check). S0-5 and S0-8 use no call names (they forbid, from the text). This scan has no
  // S0-3 or S0-4.
  const calledNames: (text: string) => readonly string[] = (text) => writtenNames(text).flatMap(meanings);
  // `code` is what of a segment counts: by default what its transaction runs, without the deliver() callbacks dispatched later.
  const callees = (segment: Segment, code = inTransaction, names = calledNames) =>
    names(code(segment.text)).filter((n) => n !== segment.name);
  const reaches = (segment: Segment, direct: (s: Segment) => boolean, code = inTransaction, names = calledNames,
    seen = new Set<string>()): boolean => {
    if (seen.has(segment.name)) return false;
    seen.add(segment.name);
    return direct(segment) || callees(segment, code, names).some((name) => {
      const callee = byName.get(name);
      return callee !== undefined && reaches(callee, direct, code, names, seen);
    });
  };
  const violation = (rule: string, segment: Segment | undefined, text: string): RuleViolation =>
    ({ rule, file: segment?.file ?? "db.ts", line: segment?.line ?? 0, text });
  const out: RuleViolation[] = [];

  // S0-1: shared account keys come before any account FOR UPDATE, and A comes before P inside the key function.
  const keyFn = all.find((segment) => A_SHARED.test(segment.text));
  if (!keyFn) out.push(violation("S0-1 no function takes the shared account key A(x) = (0, lock_seq)", undefined, "missing"));
  else if (!P_SHARED.test(keyFn.text) || !P_EXCLUSIVE.test(keyFn.text)
    || keyFn.text.search(A_SHARED) > Math.min(keyFn.text.search(P_SHARED), keyFn.text.search(P_EXCLUSIVE))) {
    out.push(violation("S0-1 the key function must take A shared, then the pair key P in both modes", keyFn, keyFn.name));
  }
  // Pre-S5d-2 fixture sets (db.ts without lockCallKey: the frozen 91eed5e fixture and lock-sites.test.ts fenced()) keep lockAccounts.
  const legacyFixture = sources.has("db.ts") && !byName.has("lockCallKey");
  const isOwnRow = (segment: Segment, code: string, lock: SqlLock) => {
    const requester = /\bconst (\w+) = await viewer\(/.exec(code)?.[1];
    return OWN_ROW_FUNCTIONS.includes(segment.name) && requester !== undefined && lock.mode === "NO KEY UPDATE"
      && lock.tables.length === 1 && OWN_ROW_STATEMENT.test(lock.statement)
      && new RegExp(`^["'\`]\\s*,\\s*\\[${requester}\\]`).test(code.slice(lock.end - 1))
      && new RegExp(`lockPairKeys\\(db, \\[${requester}\\], "shared"\\)`).test(code.slice(0, lock.start));
  };
  const isRequestEraseRow = (segment: Segment, lock: SqlLock) =>
    segment.file === "safety/erase/request-step.ts" && segment.name === "eraseRequestStep" &&
    /^SELECT id FROM accounts WHERE id = ANY\(\$1\) ORDER BY id FOR NO KEY UPDATE NOWAIT$/i.test(lock.statement);
  for (const segment of all) {
    // EVERY statement that locks accounts, in either FOR UPDATE mode, is judged (F-T-029-1001, 1002, 1202): normalized SQL, joins
    // and aliases included. After S5d-2 only the reviewed own-row functions may take FOR NO KEY UPDATE on ONE account row (their own,
    // after A(own) shared).
    const { code, locks } = segmentLocks(segment);
    for (const lock of locks.filter((candidate) => candidate.tables.includes("accounts") && candidate.mode.endsWith("UPDATE"))) {
      const before = code.slice(0, lock.start);
      const keyed = A_SHARED.test(before) || (keyFn !== undefined && new RegExp(`\\b${keyFn.name}\\(`).test(before));
      if (!isRequestEraseRow(segment, lock) &&
        (!keyed || !((legacyFixture && segment.name === "lockAccounts") || isOwnRow(segment, code, lock)))) {
        out.push(violation("S0-1 account FOR UPDATE outside the reviewed own-row class, or not after the shared keys", segment, segment.name));
        break;
      }
    }
  }
  // S0-2: membership takes P exclusive and no account FOR UPDATE or old helper, through any alias or callee.
  for (const segment of all.filter((candidate) => MEMBERSHIP.includes(candidate.name))) {
    if (reaches(segment, (s) => ACCOUNT_FU.test(inTransaction(s.text)) || callees(s).some((name) => forbidden.has(name)))) {
      out.push(violation("S0-2 membership route reaches an account FOR UPDATE or the old helper", segment, segment.name));
    }
    // The mode is judged at the call site: the key function's own exclusive branch does not count for its callers.
    if (!reaches(segment, (s) => s !== keyFn && (/pg_advisory_xact_lock\s*\(/.test(s.text) || /\(\s*[^)]*"exclusive"\s*\)/.test(s.text)),
      inTransaction, writtenNames)) {
      out.push(violation("S0-2 membership route takes no exclusive pair key", segment, segment.name));
    }
  }
  // S0-6 (D-182): the call key C(x, y) = (lo, -hi) is taken only by lockCallKey, which takes no A key and negates the object,
  // and every caller takes the pair keys (A, then P) first. Absent from a source set that has no lockCallKey.
  for (const segment of all.filter((candidate) => candidate.name !== CALL_KEY && NEGATED_PAIR.test(stripComments(candidate.text)))) {
    out.push(violation("S0-6 the call key (lo, -hi) outside lockCallKey", segment, segment.name));
  }
  // Every advisory call in lockCallKey, in each lock mode, must negate the object (F-T-030-1204): one correct mode must not hide
  // another that collides with P.
  const callKey = byName.get(CALL_KEY);
  const callKeyText = callKey ? stripComments(callKey.text) : "";
  const advisoryCalls = (callKeyText.match(ADVISORY_CALL) ?? []).length;
  if (callKey && (advisoryCalls === 0 || advisoryCalls !== (callKeyText.match(NEGATED_PAIR_ALL) ?? []).length || A_SHARED.test(callKeyText))) {
    out.push(violation("S0-6 lockCallKey must negate the object in every lock mode and take no A key", callKey, callKey.name));
  }
  for (const segment of all.filter((candidate) => candidate.name !== CALL_KEY)) {
    const text = stripComments(segment.text);
    const call = text.search(CALL_KEY_CALL);
    if (call < 0) continue;
    const before = { ...segment, text: text.slice(0, call) };
    if (!keyFn || !reaches(before, (s) => s.name === keyFn.name, inTransaction, writtenNames)) {
      out.push(violation("S0-6 lockCallKey taken before the pair keys A and P", segment, segment.name));
    }
  }
  // S0-7 (S2b): the notice key R(x, y) = (-lo, hi) is taken only by lockNoticeKey, exclusive, with a negated first int (any
  // placeholder) and no A key; lockNoticeKey and every function that calls it take no pair key, call key or old account helper
  // themselves (textual, direct): the job takes R and the pair_notice row only, and a key taken inside the helper would be taken
  // before R by every job (F-T-029-1441). Absent from a source set that has no lockNoticeKey.
  for (const segment of all.filter((candidate) => candidate.name !== NOTICE_KEY && NEGATED_FIRST.test(stripComments(candidate.text)))) {
    out.push(violation("S0-7 the notice key (-lo, hi) outside lockNoticeKey", segment, segment.name));
  }
  const noticeKey = byName.get(NOTICE_KEY);
  const noticeText = noticeKey ? stripComments(noticeKey.text) : "";
  if (noticeKey && ((noticeText.match(ADVISORY_CALL) ?? []).length === 0
    || (noticeText.match(ADVISORY_CALL) ?? []).length !== (noticeText.match(NEGATED_FIRST_ALL) ?? []).length
    || /pg_advisory_xact_lock_shared/.test(noticeText) || A_SHARED.test(noticeText))) {
    out.push(violation("S0-7 lockNoticeKey must be exclusive, negate the first int in every call and take no A key", noticeKey, noticeKey.name));
  }
  for (const segment of all) {
    if (segment.name !== NOTICE_KEY && !NOTICE_KEY_CALL.test(stripComments(segment.text))) continue;
    const taken = calledNames(inTransaction(segment.text))
      .filter((name) => name === keyFn?.name || name === CALL_KEY || name === TALK_KEY || forbidden.has(name));
    if (taken.length > 0) out.push(violation("S0-7 a notice job takes only R and the pair_notice row", segment, segment.name));
  }
  // S0-8 (T-029 S2a0, D-200): row-lock modes on calls. A grant takes FOR UPDATE; the consent OFF's live-call lock takes FOR KEY SHARE
  // (conflicts with every grant, never with cleanRoom); cleanRoom's lockCleanup takes FOR NO KEY UPDATE. FOR SHARE would conflict
  // with that NKU again, so it is rejected everywhere; NKU and KEY SHARE are reserved to the one function each.
  for (const segment of all) {
    for (const lock of segmentLocks(segment).locks.filter((candidate) => candidate.tables.includes("calls") && candidate.mode !== "UPDATE")) {
      const allowed = lock.mode === "NO KEY UPDATE" ? segment.name === "lockCleanup"
        : lock.mode === "KEY SHARE" && segment.name === "lockLiveCalls" && segment.file === "consent/off.ts";
      if (!allowed) out.push(violation(`S0-8 calls row lock FOR ${lock.mode} outside its function (grants FOR UPDATE, lockCleanup NKU, lockLiveCalls KEY SHARE, consent/off.ts)`, segment, segment.name));
    }
  }
  // S0-9 (T-029 S3a, S5c): the call classes of design section 3. lockCall takes the pair keys shared through the key function and
  // then the call row FOR UPDATE; lockCall and POST /v1/calls take no account row lock of any mode and no account-lock helper, directly
  // or through any callee (S5c: the pair keys and the call row carry all exclusion). The read segments (GET call and its projection)
  // take no key, helper or row lock; the terminal path takes no key or helper and locks only calls. Absent from a source set without
  // these functions.
  const keyTakers = new Set([...(keyFn ? [keyFn.name] : []), CALL_KEY, NOTICE_KEY, TALK_KEY, "lockMembership"]);
  const direct = (segment: Segment) => calledNames(inTransaction(segment.text));
  const lockers = new Set([...ACCOUNT_LOCKERS, ...aliasesOf(ACCOUNT_LOCKERS)]);
  // Callees are followed through what the transaction itself runs. A deliver() callback's callees are not: POST's callbacks reach the
  // room cleanup and, through it, the join check's own later transaction, which are not POST's locks (rule S5d-1 covers rooms/**).
  const accountLocked = (segment: Segment) => direct(segment).some((name) => lockers.has(name)) || locksAccountRows(stripComments(segment.text));
  const lockCall = byName.get("lockCall");
  if (lockCall && (!keyFn || !writtenNames(inTransaction(lockCall.text)).includes(keyFn.name))) {
    out.push(violation("S0-9 lockCall takes the pair keys through the key function", lockCall, lockCall.name));
  } else if (lockCall && keyFn) {
    // F-T-029-1662: in text order the keys shared (an exclusive P would couple every pair path to a mint's RPC), then the call row
    // FOR UPDATE. F-T-029-1701, 1722 and 1786: the call-row lock is an UPDATE lock on the calls table itself (a friendship or account
    // FOR UPDATE cannot stand in for it, and an absent one never passes), judged on the normalized statements, so whatever whitespace
    // or quoting splits FOR UPDATE still counts.
    const keyCall = new RegExp(`\\b${keyFn.name}\\s*\\(([^)]*)\\)`).exec(inTransaction(lockCall.text));
    const { code, locks } = segmentLocks(lockCall);
    const keyInCode = new RegExp(`\\b${keyFn.name}\\s*\\(`).exec(code);
    const callRow = locks.find((lock) => lock.mode === "UPDATE" && lock.tables.length === 1 && lock.tables[0] === "calls");
    if (!keyCall || !/"shared"/.test(keyCall[1]!) || !keyInCode || !callRow || callRow.start < keyInCode.index) {
      out.push(violation("S0-9 lockCall takes the pair keys shared, then the call row FOR UPDATE", lockCall, lockCall.name));
    }
  }
  const callPost = all.find((segment) => segment.file === "calls/routes.ts" && segment.name === "POST /V1/CALLS");
  for (const segment of [lockCall, callPost]) {
    if (segment && reaches(segment, accountLocked)) {
      out.push(violation("S0-9 lockCall and POST /v1/calls take no account row lock and no account-lock helper", segment, segment.name));
    }
  }
  // S5c-1 and S5d-1 (T-029, P-static): no account row lock anywhere under calls/** or rooms/**: not in any statement of a file
  // (module-level SQL included), not by naming an account-lock helper (an aliased import included), and not through any callee.
  const P_STATIC = [["calls/", "S5c-1 calls/** takes no account row lock"], ["rooms/", "S5d-1 rooms/** takes no account row lock"]];
  for (const [file, source] of sources) {
    const rule = P_STATIC.find(([directory]) => file.startsWith(directory!))?.[1];
    if (rule === undefined) continue;
    const code = stripComments(source);
    const named = [...code.matchAll(/\b\w+\b/g)].some((word) => lockers.has(word[0]));
    if (named || locksAccountRows(code) || all.some((segment) => segment.file === file && reaches(segment, accountLocked))) {
      out.push({ rule, file, line: 0, text: file });
    }
  }
  const terminalPath = ["lockTerminalCall", "terminalAction"];
  const judged = ["readCall", "GET /V1/CALLS/:CALLID", ...terminalPath].map((name) => byName.get(name))
    .filter((segment): segment is Segment => segment !== undefined);
  for (const segment of judged) {
    const terminal = terminalPath.includes(segment.name);
    const takesLock = direct(segment).some((name) => forbidden.has(name) || keyTakers.has(name) || (!terminal && name === "lockTerminalCall"))
      || segmentLocks(segment).locks.some((lock) => !terminal || lock.tables.some((table) => table !== "calls"));
    if (takesLock) {
      out.push(violation("S0-9 a call read or terminal path takes no key, account helper or foreign row lock", segment, segment.name));
    }
  }
  // S0-10 (T-029 S4, S5d-1): the join check's prelock takes lockCall's locks in lockCall's order and modes (pair keys shared, then the
  // call row FOR UPDATE), and no account row lock of any mode and no account-lock helper, directly or through any callee; the mint's room probe (an RPC) is taken
  // textually before its lockCall, so no key or row lock is held across it. Absent from a source set without these functions.
  const joinAttempt = all.find((segment) => segment.file === "rooms/join-check.ts" && segment.name === "attempt");
  if (joinAttempt && keyFn) {
    const text = inTransaction(joinAttempt.text);
    const keyCall = new RegExp(`\\b${keyFn.name}\\s*\\(([^)]*)\\)`).exec(text);
    const rowLock = /FROM calls\b[^`;]*FOR UPDATE/.exec(text);
    const ordered = keyCall && /"shared"/.test(keyCall[1]!) && rowLock && rowLock.index > keyCall.index;
    if (!ordered || ACCOUNT_FU.test(text) || reaches(joinAttempt, accountLocked)) {
      out.push(violation("S0-10 the join check prelock takes the pair keys shared, then the call row FOR UPDATE, and no account row lock or account-lock helper",
        joinAttempt, joinAttempt.name));
    }
  }
  const tokenRoute = all.find((segment) => segment.file === "rooms/routes.ts" && segment.name === "POST /V1/CALLS/:CALLID/TOKEN");
  if (tokenRoute) {
    const text = stripComments(tokenRoute.text);
    const probes = [...text.matchAll(/\bmedia\.probe\s*\(/g)].map((found) => found.index!);
    const lock = text.search(/\blockCall\s*\(/);
    // Every probe site, not only the first (F-T-029-1823): a second probe in the locked callback is an RPC under the locks.
    if (probes.length === 0 || lock === -1 || probes.some((probe) => probe > lock)) {
      out.push(violation("S0-10 the mint's room probe (an RPC) is taken before lockCall, never under the call locks", tokenRoute, tokenRoute.name));
    }
  }
  // S5b-1 (T-029 S5b, D-200): nothing under consent/** locks an account row or table, directly or through any callee: the account-lock
  // helpers, shareAccountRows and their aliases, a FOR UPDATE, SHARE or KEY SHARE statement on accounts, or LOCK TABLE accounts.
  // deliver() callbacks count too (F-T-029-2403, 2446): they run in the dispatcher's transaction. The legacy consent routes take the
  // pair keys and the rows of their own class instead; the own-row FOR NO KEY UPDATE of the settings PUT stays S0-1's business.
  // Textual limits (D-207): a statement split over two literals and a callee name declared twice are not seen.
  const accountRowHelpers = new Set([...forbidden, "shareAccountRows", ...aliasesOf(["shareAccountRows"])]);
  accountRowHelpers.delete("lockCall"); // judged by what it calls
  const accountLock = (segment: Segment) => {
    const { code, locks } = segmentLocks(segment);
    return callees(segment, stripComments).some((name) => accountRowHelpers.has(name))
      || locks.some((lock) => lock.mode !== "NO KEY UPDATE" && lock.tables.includes("accounts"))
      || sqlStatements(code).some(({ text }) => /^LOCK\s/i.test(text) && /\baccounts\b/i.test(text));
  };
  for (const segment of all.filter((candidate) => candidate.file.startsWith("consent/"))) {
    if (reaches(segment, accountLock, stripComments)) {
      out.push(violation("S5b-1 consent/** reaches an account row lock or an account-lock helper", segment, segment.name));
    }
  }
  // S0-11 (T-029 S5a, S5d-2): the report route is a pair request (design section 3): the pair keys shared through the key function
  // for both ids, then its plain reads; no shareAccountRows, no account-lock helper, no account row lock, no calls row lock, no
  // table-level LOCK and no account write. Absent from pre-S5d-2 fixture sets (the frozen 91eed5e fixture).
  const reportRoute = all.find((segment) => segment.file === "safety/routes.ts" && segment.name === "POST /V1/REPORTS");
  if (reportRoute && keyFn && !legacyFixture) {
    const text = inTransaction(reportRoute.text);
    const keyCalls = [...text.matchAll(new RegExp(`\\b${keyFn.name}\\s*\\(([^)]*)\\)`, "g"))];
    const keyCall = keyCalls[0];
    const code = stripComments(reportRoute.text);
    const requester = /\bconst (\w+) = await viewer\(/.exec(code)?.[1];
    const targetBinding = /\bconst (\w+) = \w+\.targetAccountId\b/.exec(code)?.[1];
    const BOTH = /^\s*\w+\s*,\s*\[\s*(\w+)\s*,\s*(\w+)\s*\]/;
    const bothIds = (args: string) => {
      const m = BOTH.exec(args);
      return m !== null && requester !== undefined && targetBinding !== undefined && requester !== targetBinding
        && new Set([m[1], m[2]]).size === 2 && [m[1], m[2]].every((name) => name === requester || name === targetBinding);
    };
    const ordered = keyCall && keyCalls.length === 1 && /"shared"/.test(keyCall[1]!) && bothIds(keyCall[1]!)
      && !/\b(?:readAccounts|one|snapshot)\s*\(|\bdb\s*\.\s*query\b/.test(text.slice(0, keyCall.index));
    const otherKeys = direct(reportRoute).some((name) => keyTakers.has(name) && name !== keyFn.name) || /pg_advisory_xact_lock/.test(text);
    const locks = segmentLocks(reportRoute).locks;
    const tableLock = sqlStatements(code).some(({ text: statement }) => /^LOCK\s/i.test(statement));
    const accountWrite = sqlStatements(code).some(({ text: statement }) => ACCOUNT_WRITE.test(statement));
    if (!ordered || tableLock || accountWrite || otherKeys || direct(reportRoute).some((name) => lockers.has(name))
      || locks.some((lock) => lock.tables.includes("accounts") || lock.tables.includes("calls"))) {
      out.push(violation("S0-11 the report route takes the pair keys shared for both ids before its reads, and no shareAccountRows, other key, account-lock helper, account row lock, calls row lock or table-level LOCK",
        reportRoute, reportRoute.name));
    }
  }
  // S5d-2 (T-029, P-static): backend-wide rule. No production file takes an explicit account row lock (except S0-1's reviewed
  // own-row FOR NO KEY UPDATE sites), a table LOCK touching accounts, DELETE FROM accounts, INSERT INTO accounts ... ON CONFLICT
  // DO UPDATE, or any deleted account-lock helper (or alias), directly or through any callee including deliver() callbacks.
  // For a row-lock clause or LOCK on accounts, S5d-2 reads no tables: one literal with both is refused. Unseen (D-207): SQL split
  // over several literals (a template with a nested template counts as several) or built at run time, a name spelled with
  // character escapes, a lock through a view or SQL function that does not name accounts, and a literal after a regex literal
  // that contains a quote in the same function. DELETE, upsert, MERGE and TRUNCATE keep the limits below.
  // Textual limits of the other rules and of DELETE and upsert (D-207): statements split across literals, dynamic SQL, MERGE,
  // TRUNCATE accounts, duplicate callee names, `(DELETE FROM accounts` and `(INSERT INTO accounts ... ON CONFLICT ... DO UPDATE` in a CTE, a comma join that follows a
  // bracketed FROM item inside a CTE or subquery (commas after one count only at depth 0), commas after `JOIN ... ON`,
  // `FROM (accounts a JOIN ...)`, and SQL comments inside `FOR UPDATE` are not parsed.
  // Also not parsed (F-T-029-2621), here and in the other rules that look for a table LOCK (S0-9, S0-11, S5b-1, S5c-1, S5d-1): a LOCK
  // that does not start its statement (after a leading SQL comment, inside a DO block, or after a ${...} at the start of a
  // template), and what follows a starred table (the alias in `FROM accounts* a ... FOR UPDATE OF a`, or later list items).
  if (!legacyFixture) {
    const deletedHelpers = new Set([...DELETED_ACCOUNT_HELPERS, ...aliasesOf(DELETED_ACCOUNT_HELPERS)]);
    // The whole literal is judged, so no ';' can part the lock from the name; only the own-row statement itself is exempt.
    const locksAccounts = (code: string, segment?: Segment) => sqlStatements(code).some(({ text, start, end }) => {
      const raw = code.slice(start + 1, end - 1).replace(/\\[nrtfv]|[\\"\s]/g, " ");
      return LOCK_WORDS.test(raw) && /\baccounts\b/i.test(raw)
        && !(segment && rowLocks(text, start, end).some((lock) => isOwnRow(segment, code, lock) || isRequestEraseRow(segment, lock)));
    });
    const violatesGlobal = (segment: Segment) => {
      const code = stripComments(segment.text);
      return callees(segment, stripComments).some((name) => deletedHelpers.has(name))
        || sqlStatements(code).some(({ text }) => ACCOUNT_GLOBAL_WRITE.test(text))
        || locksAccounts(code, segment);
    };
    for (const [file, source] of sources) {
      const code = stripComments(source);
      const named = [...code.matchAll(/\b\w+\b/g)].some((word) => deletedHelpers.has(word[0]));
      const globalSql = sqlStatements(code).some(({ text }) => ACCOUNT_GLOBAL_WRITE.test(text));
      const fileSegments = all.filter((segment) => segment.file === file);
      const prefix = fileSegments.length === 0 ? code : stripComments(source.split("\n").slice(0, fileSegments[0]!.line - 1).join("\n"));
      if (named || globalSql || locksAccounts(prefix) ||fileSegments.some((segment) => reaches(segment, violatesGlobal, stripComments))) {
        out.push({ rule: "S5d-2 backend code takes no explicit account row lock (except S0-1 own-row NKU), DELETE, LOCK, upsert or deleted helper", file, line: 0, text: file });
      }
    }
  }
  // T-048 S3a: the replacement key only in auth/replace.ts, an exclusive account key only in db.ts lockAccountForStatus.
  const zeroKeys = (text: string) => [...stripComments(text).matchAll(EXCLUSIVE_ZERO)].map((found) => found[1]!.trim());
  const statusHelper = all.find((segment) => segment.file === "db.ts" && segment.name === "lockAccountForStatus");
  for (const [file, source] of sources) {
    const taken = zeroKeys(source);
    const inHelper = file === "db.ts" && statusHelper ? zeroKeys(statusHelper.text).filter((key) => key !== "0").length : 0;
    if (taken.filter((key) => key !== "0").length > inHelper) {
      out.push({ rule: "T-048 exclusive account key outside lockAccountForStatus", file, line: 0, text: file });
    }
    if ((taken.includes("0") || SHARED_REPLACEMENT.test(stripComments(source))) && file !== "auth/replace.ts") {
      out.push({ rule: "T-048 replacement key (0, 0) outside auth/replace.ts", file, line: 0, text: file });
    }
  }
  out.push(...keyCastViolations(sources));
  // F-T-052-226: who says that a transaction is running decides what an account key proves.
  for (const [file, source] of sources) {
    if (file !== "db.ts" && file !== "budget.ts" && !file.endsWith(".test.ts") && /\bwhileRunning\b/.test(stripComments(source))) {
      out.push({ rule: "T-052 the mark of a running transaction outside db.ts and budget.ts", file, line: 0, text: file });
    }
  }
  // Shared table-text scanner for T-051 invitations and T-052 account_erasures (F-T-051-83, 227, 522).
  // The scan can read comment words as SQL, so put notes in a // comment outside the SQL.
  const mentionsTable = (code: string, table: string, prepare: (sql: string) => string) =>
    sqlStatements(code, prepare)
      .filter(({ text }) => new RegExp(`\\b${table}\\b`, "i").test(text) && !/^\.{1,2}\/[\w./-]+$/.test(text));
  const ERASURE_READ_INSERT_FILES = new Set([
    "auth/delete-account.ts", "staff/codes.ts", "staff/read.ts", "staff/decide.ts",
    "safety/erase/ended.ts", "safety/erase/main.ts",
  ]);
  const ERASURE_WRITE_SQL = /\b(?:UPDATE|DELETE|TRUNCATE|MERGE)\b|\bON\s+CONFLICT\b[\s\S]*\bDO\s+UPDATE\b/i;
  const ERASURE_READ_ONLY = new Set(["safety/erase/ended.ts", "safety/erase/main.ts", "staff/read.ts"]);
  // The staff bio update reads the tombstone through this exact predicate.
  const ERASURE_EXISTS_READ = /\bEXISTS\s*\(\s*SELECT\s+1\s+FROM\s+account_erasures\s+WHERE\s+account_id\s*=\s*\$\d+\s*\)/gi;

  // T-051 H10: a code's row is taken only by claimInvitation, in a registration and before the insert of its account.
  for (const [file, source] of sources) {
    const code = stripComments(source);
    const tableHit = (table: string, rule: string, matches: (text: string) => boolean = () => true) => {
      const hits = (prepare: (sql: string) => string) => mentionsTable(code, table, prepare).some(({ text }) => matches(text));
      const stripped = hits(unescapedCode);
      // SQL comment markers in quoted values can hide statements from the stripped reading.
      if (stripped || hits(unescaped)) out.push({ rule, file, line: 0, text: file, ...(!stripped && {
        note: "Only the reading that keeps SQL comments found this hit: if it is a note, put it in a // comment outside the SQL.",
      }) });
    };
    if (file !== "auth/invitations.ts") {
      const rule = "T-051 the invitations table outside auth/invitations.ts and the registration";
      if (file !== "auth/replace.ts" && /\bclaimInvitation\b/.test(code)) out.push({ rule, file, line: 0, text: file });
      else tableHit("invitations", rule);
    }
    if (file === "auth/small-clean.ts") {
      tableHit("account_erasures", "T-052 account_erasures update without FOR UPDATE SKIP LOCKED",
        (text) => ERASURE_WRITE_SQL.test(text) && !/FOR\s+UPDATE\s+SKIP\s+LOCKED/i.test(text));
    } else if (!ERASURE_READ_INSERT_FILES.has(file)) {
      tableHit("account_erasures", "T-052 account_erasures outside allowed files");
    } else {
      tableHit("account_erasures", "T-052 account_erasures mutated outside auth/small-clean.ts", (text) => {
        const remaining = text.replace(ERASURE_EXISTS_READ, "");
        return /\baccount_erasures\b/i.test(remaining) &&
          (ERASURE_WRITE_SQL.test(remaining) || (ERASURE_READ_ONLY.has(file) && /\bINSERT\b/i.test(remaining)));
      });
    }
  }
  const registration = all.find((segment) => segment.file === "auth/replace.ts" && segment.name === "attempt");
  if (registration) {
    const text = stripComments(registration.text);
    const [claim, insert] = [text.search(/\bclaimInvitation\s*\(/), text.search(/\binsertAccount\s*\(/)];
    if (claim >= 0 && insert >= 0 && claim > insert) {
      out.push(violation("T-051 the code's row is taken before the account's insert", registration, registration.name));
    }
  }
  // T-053 K2, T-052 E4: a staff decision and a deletion take the account key through lockAccountForStatus, and themselves no
  // other key, lock helper or row lock (what they end is locked where it is ended).
  for (const [file, rule] of [["staff/decide.ts", "T-053"], ["staff/codes.ts", "T-053"], ["auth/delete-account.ts", "T-052"]] as const) {
    const source = sources.get(file);
    if (source === undefined) continue;
    const code = stripComments(source);
    if (/\bpg_(?:try_)?advisory|\block(?!AccountForStatus\b|Living\b)[A-Z]\w*\s*\(/.test(code)
      || sqlStatements(code).some(({ text, start, end }) => /^LOCK\b/i.test(text) || rowLocks(text, start, end).length > 0)) {
      out.push({ rule: `${rule} ${file} takes a lock besides the account key`, file, line: 0, text: file });
    }
  }
  // T-053 K1: a report's row is locked in staff/store.ts only, and that file takes nothing else: it runs the statements of
  // STAFF_STORE_SQL and its savepoint, and calls no other lock helper and not preserveReport.
  for (const [file, source] of sources) {
    const code = stripComments(source);
    const statements = sqlStatements(code);
    const onReports = statements.some(({ text, start, end }) => LOCKS_REPORTS.test(text)
      || rowLocks(text, start, end).some((lock) => lock.tables.includes("reports")));
    if (file !== "staff/store.ts") {
      if (onReports) out.push({ rule: "T-053 a report's row locked outside staff/store.ts", file, line: 0, text: file });
    } else if (statements.some(({ text }) => {
      // Without its SQL comments, or a comment in front hides what a statement is (F-T-053-226).
      const sql = stripSqlComments(text).trim();
      return SQL_STATEMENT.test(sql) && !STAFF_STORE_SQL.test(sql);
    }) || /\bpg_(?:try_)?advisory|\bpreserveReport\b|\block(?!Report\b)[A-Z]\w*\s*\(/.test(code)) {
      out.push({ rule: "T-053 staff/store.ts takes something besides a report's row and its log line", file, line: 0, text: file });
    }
  }
  const twoInts = (text: string) => [...stripComments(text).matchAll(EXCLUSIVE_TWO_INTS)].length;
  // lockAccountForStatus is not one of them: its only right key is written (0, lock_seq), which the rule above judges.
  const keyHelpers = ["lockPairKeys", "lockErasePair", CALL_KEY, NOTICE_KEY, TALK_KEY];
  const helpers = all.filter((segment) => segment.file === "db.ts" && keyHelpers.includes(segment.name));
  for (const [file, source] of sources) {
    const inHelpers = file === "db.ts" ? helpers.reduce((sum, segment) => sum + twoInts(segment.text), 0) : 0;
    if (twoInts(source) > inHelpers) {
      out.push({ rule: "T-048 exclusive two-int key outside the lock helpers of db.ts", file, line: 0, text: file });
    }
  }
  // T-052 S6c (F-T-052-1361): the key of the erasing call step. Only db.ts and that step name it, and it is the pair's key
  // itself, exclusive and in the one order: shared, or turned round, it would not keep the step and the pair apart.
  for (const [file, source] of sources) {
    if (file !== "db.ts" && file !== "safety/erase/call-step.ts" && /\blockErasePair\b/.test(stripComments(source))) {
      out.push({ rule: "T-052 lockErasePair outside db.ts and the call step", file, line: 0, text: file });
    }
  }
  const eraseKey = helpers.find((segment) => segment.name === "lockErasePair");
  const orderedKey = "pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))";
  // F-T-052-1604: a helper written another way is no segment, and its key must then not go unread. Asked of every scan
  // that has the step; a made-up set of files without it needs no helper.
  if (sources.has("safety/erase/call-step.ts") && !eraseKey) {
    out.push({ rule: "T-052 lockErasePair not found as a helper in db.ts", file: "db.ts", line: 0, text: "db.ts" });
  }
  if (eraseKey && !stripComments(eraseKey.text).includes(orderedKey)) {
    out.push(violation("T-052 lockErasePair takes something other than the pair's exclusive key", eraseKey, eraseKey.name));
  }
  // S0-13 (T-041 S6, design section 9): the talk keys. (x, 0) only in lockTalkKeys, exclusive, in ascending lock_seq. Every
  // function that reaches it takes them once, with no row lock or write before them, no key of another kind behind them and
  // never beside the call key; the one that calls it is in talk/, names two different people and has taken the pair keys of
  // the same two first. Text order, like the rest.
  // Not seen: a loop around the call; a deliver() callback; an arrow function without brackets around its parameter; SQL that
  // reaches query() otherwise than as a literal or as a constant of the same file. Reported although it may be right: a function that writes, or takes the talk keys, in an
  // earlier transaction of its own; put that into the caller.
  const talkKey = byName.get(TALK_KEY);
  for (const [file, source] of sources) {
    const rest = file === "db.ts" && talkKey ? source.replace(talkKey.text, "") : source;
    if (ZERO_SECOND.test(stripComments(rest))) {
      out.push({ rule: "S0-13 a talk key (x, 0) outside lockTalkKeys", file, line: 0, text: file });
    }
  }
  const talkText = talkKey ? stripComments(talkKey.text) : "";
  const talkCalls = (talkText.match(ADVISORY_CALL) ?? []).length;
  if (talkKey && (talkCalls === 0 || talkCalls !== (talkText.match(ZERO_SECOND_EXCLUSIVE) ?? []).length
    || !/ORDER BY lock_seq\b(?!\s+DESC)/i.test(talkText) || /\b(?:reverse|toReversed|sort|toSorted|slice)\s*\(/.test(talkText))) {
    out.push(violation("S0-13 lockTalkKeys takes (lock_seq, 0) exclusive in ascending order", talkKey, talkKey.name));
  }
  const takesTalk = (segment: Segment) => reaches(segment, (s) => calledNames(inTransaction(s.text)).includes(TALK_KEY));
  const constants = new Map([...sources].map(([file, source]) =>
    [file, new Map([...stripComments(source).matchAll(SQL_CONSTANT)].map((found) => [found[1]!, `\`${found[3]!}\``]))]));
  // The text of a function with the constants of its file that it passes as statements. F-T-041-1923: a constant that
  // stands behind a function is no statement of it; it counts where it is passed.
  const statementsOf = (segment: Segment) => {
    const code = inTransaction(segment.text).replace(MODULE_CONSTANT, "");
    const passed = [...code.matchAll(PASSED_SQL)].map((found) => constants.get(segment.file)?.get(found[1]!) ?? "");
    return [code, ...passed].join("\n");
  };
  const touchesRows = (segment: Segment) =>
    sqlStatements(statementsOf(segment), stripSqlComments).some(({ text }) => ROW_TOUCH.test(text));
  const earlierKeys = new Set([...(keyFn ? [keyFn.name] : []), ...EARLIER_KEYS]);
  // Whether some pair-key call in `code` names exactly these two.
  const pairKeysOf = (code: string, one: string, two: string) => [...code.matchAll(new RegExp(`\\b${keyFn?.name}\\b`, "g"))]
    .some((call) => {
      const [, x, y, both] = PAIR_PEOPLE.exec(code.slice(call.index + call[0].length)) ?? [];
      const named = both ? [`${both}[0]`, `${both}[1]`] : [x, y];
      return [one, two].every((person) => named.some((name) => name?.replace("!", "") === person.replace("!", "")));
    });
  for (const segment of all.filter((candidate) => candidate.name !== TALK_KEY && takesTalk(candidate))) {
    const code = inTransaction(segment.text);
    const takes = [...code.matchAll(/\b(\w+)\s*(?=\()/g)].filter((found) => found[1] !== segment.name
      && meanings(found[1]!).some((name) => name === TALK_KEY || (byName.has(name) && takesTalk(byName.get(name)!))));
    const first = takes[0];
    if (!first) continue;
    const fail = (why: string) => out.push(violation(`S0-13 ${why}`, segment, segment.name));
    const before = { ...segment, text: code.slice(0, first.index) };
    if (takes.length > 1) fail("the talk keys are taken twice");
    if (reaches(before, touchesRows)) fail("the talk keys after a row lock or a write");
    if (reaches(segment, (s) => calledNames(inTransaction(s.text)).includes(CALL_KEY))) fail("the talk keys beside the call key");
    const after = { ...segment, text: code.slice(first.index + first[0].length) };
    // By the helper's name, or as SQL written out or kept in a constant of the file (F-T-041-1922, 1985).
    if (reaches(after, (s) => calledNames(inTransaction(s.text)).some((name) => earlierKeys.has(name))
      || (s.name !== TALK_KEY && s.name !== CALL_KEY && /pg_(?:try_)?advisory_xact_lock/.test(statementsOf(s))))) {
      fail("another kind of key behind the talk keys");
    }
    if (!meanings(first[1]!).includes(TALK_KEY)) continue;
    const people = TALK_CALL_ARGS.exec(after.text);
    const two = people && people[1]!.replace("!", "") !== people[2]!.replace("!", "");
    if (!segment.file.startsWith("talk/")) fail("the talk keys are taken in talk/ only");
    if (!two) fail("the talk keys for two different people");
    if (!keyFn || !writtenNames(before.text).includes(keyFn.name)) fail("the talk keys after the pair keys");
    else if (two && !pairKeysOf(before.text, people[1]!, people[2]!)) fail("the talk keys for the people of the pair keys");
  }
  // S0-5 (P-static): no session-level advisory lock except the one send fence (one lock, one unlock) in media.ts;
  // transaction-scoped keys go on the transaction's own client, never the pool.
  const sites = [...sources].flatMap(([file, source]) => scanSource(file, source));
  const fence = { lock: 0, unlock: 0 };
  for (const site of sites.filter((candidate) => candidate.kind === "advisory-session")) {
    const unlock = /unlock/i.test(site.text);
    const used = unlock ? ++fence.unlock : ++fence.lock;
    if (site.file !== "rooms/media.ts" || used > 1 || /_all|_shared|try_/i.test(site.text)) {
      out.push({ rule: "S0-5 session-level advisory lock beyond the one media send fence", ...site });
    }
  }
  for (const [file, source] of sources) {
    const code = source.split("\n").map((text) => (/^\s*(?:\/\/|\*)/.test(text) ? "" : text)).join("\n");
    for (const found of code.matchAll(POOL_KEY)) {
      const line = code.slice(0, found.index).split("\n").length;
      out.push({ rule: "S0-5 transaction key taken on the pool, not the transaction's own client", file, line, text: found[0].replace(/\s+/g, " ").slice(0, 100) });
    }
  }
  // S0-12 (T-041 S3a/S3b, D-292, S6c1): over calls/, rooms/, safety/, consent/, talk/:
  // (a) INSERT INTO calls only in calls/routes.ts POST /V1/CALLS and, for an accepted request, in calls/practice-start.ts
  // startPracticeCall; always with ON CONFLICT DO NOTHING.
  // (b) UPDATE calls [AS alias] SET state only in calls/, with a WHERE clause that names state (and not `state <> 'ringing' OR ...`).
  // Every such UPDATE of a statement is judged by what follows it, up to the next one or the bracket that closes the CTE around
  // it, whichever comes first.
  // Known text-scan limits (D-207, F-T-041-405): SET (state, ...) =, MERGE INTO calls, state of another table, tautologies (state = state, OR true),
  // a WHERE inside a subquery of the SET part before `state =`, a comment mark inside an SQL string value, white space written
  // as another escape (`\x09`, `\u0009`), the words `UPDATE calls SET` inside an SQL value, which end the statement there, and
  // an E-string with an escaped apostrophe (`E'it\\'s)'`), whose bracket counts as SQL (F-T-041-1721).
  if (!legacyFixture) {
    const scope = all.filter((segment) => /^(?:calls|rooms|safety|consent|talk)\//.test(segment.file));
    const mayInsert = new Set(["calls/routes.ts POST /V1/CALLS", "calls/practice-start.ts startPracticeCall"]);
    const hasStatePredicate = (text: string) => {
      const where = text.split(/\bRETURNING\b/i)[0]!.split(/\bWHERE\b/i).slice(1).join(" WHERE ");
      return where.length > 0 && /\bstate\b/i.test(where) && !/\bstate\s*<>\s*'ringing'\s+OR\b/i.test(where);
    };
    const UPDATE_CALLS_SET = /\bUPDATE\s+(?:ONLY\s+)?(?:\w+\.)?calls(?:\s+(?:AS\s+)?(?!SET\b)\w+)?\s+SET\b/gi;
    for (const segment of scope) {
      for (const { text: norm } of sqlStatements(stripComments(segment.text), stripSqlComments)) {
        if (/\bINSERT\s+INTO\s+(?:\w+\.)?calls\b/i.test(norm)) {
          if (!mayInsert.has(`${segment.file} ${segment.name}`)) {
            out.push(violation("S0-12a INSERT INTO calls outside POST /V1/CALLS", segment, norm.slice(0, 100)));
          } else if (!/\bON\s+CONFLICT\s+DO\s+NOTHING\b/i.test(norm)) {
            out.push(violation("S0-12a INSERT INTO calls without ON CONFLICT DO NOTHING", segment, norm.slice(0, 100)));
          }
        }
        const updates = [...norm.matchAll(UPDATE_CALLS_SET)];
        for (const [position, { index }] of updates.entries()) {
          const rest = norm.slice(index, updates[position + 1]?.index); // F-T-041-1601
          const update = rest.slice(0, topLevel(forBrackets(rest)).close); // F-T-041-643
          const setPart = update.split(/\bWHERE\b/i)[0]!.split(/\bRETURNING\b/i)[0]!;
          // F-T-041-602: a state change assigns to `state` (after SET or a comma); a comparison of it does not.
          if (!/(?:\bSET|,)\s*state\s*=/i.test(setPart)) continue;
          if (!segment.file.startsWith("calls/")) {
            out.push(violation("S0-12b UPDATE calls SET state outside calls/", segment, update.slice(0, 100)));
          } else if (!hasStatePredicate(update)) {
            out.push(violation("S0-12b UPDATE calls SET state without state predicate in WHERE", segment, update.slice(0, 100)));
          }
        }
      }
    }
  }
  return out;
}
